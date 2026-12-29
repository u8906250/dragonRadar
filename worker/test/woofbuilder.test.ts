import Anthropic from '@anthropic-ai/sdk';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import a from '../../web/public/woof3d/c/-1_-1.json';
import b from '../../web/public/woof3d/c/-1_0.json';
import c from '../../web/public/woof3d/c/0_-1.json';
import d from '../../web/public/woof3d/c/0_0.json';
import W from '../../web/public/woof3d/index.json';
import items from '../migrations/0046_report_rewards.sql?raw';
import wishes from '../migrations/0048_wishes.sql?raw';
import builds from '../migrations/0073_woof_builds.sql?raw';
import builder from '../migrations/0075_woof_builder.sql?raw';
import coins from '../migrations/0076_woof_builder_coins.sql?raw';
import civic from '../migrations/0079_civic_proposals.sql?raw';
import type { Env } from '../src/env';
import { addPhotos, askBuilder, type Ask, type BuilderState, builderState, type Check, costOf, CRAFT_EXAMPLE, CREATURE_EXAMPLE, MONTH_CAP, monthOf, PHOTO_WAIT, replyOf, stepBuilder, stopBuilder } from '../src/woofBuilder';
import { listBuilds, ownBuildAct, restoreBuild, setBuildPublic, updateBuild } from '../src/woofbuilds';

const FILES: Record<string, unknown> = { 'index.json': W, 'c/-1_-1.json': a, 'c/-1_0.json': b, 'c/0_-1.json': c, 'c/0_0.json': d };
const get = async (path: string): Promise<unknown> => FILES[path] ?? Promise.reject(new Error(`no ${path}`));
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const sql of [items, wishes, builds, builder, coins, civic, 'CREATE TABLE admin_push_subscriptions (endpoint TEXT, p256dh TEXT, auth TEXT)']) for (const s of sql.replace(/^--.*$/gm, '').split(';')) if (s.trim()) await DB.prepare(s.trim()).run();
  env = { DB } as Env;
}, 30_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  for (const t of ['woof_builds', 'woof_build_versions', 'woof_jobs', 'woof_photos', 'woof_spend', 'item_grants', 'sqlite_sequence']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const T0 = Date.UTC(2026, 11, 16, 4) / 1000;
/** 國館北邊的一塊空地 */
const HERE = { lat: 25.040892, lng: 121.558529, heading: 0 };
const JPEG = `/9j/${'A'.repeat(40)}`;
const usage = (output: number, more = {}): Anthropic.Usage => ({ input_tokens: 1000, output_tokens: output, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...more }) as Anthropic.Usage;
const use = (name: string, input: unknown, id = 'tu1'): unknown => ({ type: 'tool_use', id, name, input });
const says = (text: string): unknown => ({ type: 'text', text, citations: null });
type Reply = { content: unknown[]; stop_reason?: string; usage?: Anthropic.Usage } | Error;
/** 照順序回答的假 Claude，記下每次收到什麼 */
function fake(...replies: Reply[]): { ask: Ask; got: Anthropic.MessageParam[][] } {
  const got: Anthropic.MessageParam[][] = [];
  return {
    got,
    ask: async (_, messages) => {
      got.push(JSON.parse(JSON.stringify(messages)));
      const r = replies.shift();
      if (!r) throw new Error('asked too many times');
      if (r instanceof Error) throw r;
      return { stop_reason: r.content.some((b) => (b as { type: string }).type === 'tool_use') ? 'tool_use' : 'end_turn', usage: usage(2000), ...r } as Awaited<ReturnType<Ask>>;
    },
  };
}
const box = (size: number[], at = [0, 0, 0]): object => ({ s: 'box', at, size });
const hut = { name: '小屋', note: '試試看', at: [0, 4], heading: 180, sections: { base: [box([3, 3, 1])], top: [box([2, 2, 1], [0, 0, 1])] } };
const request = (more = {}): Promise<unknown> => askBuilder(env, { text: '蓋一個小屋', ...HERE, ...more }, T0, null, get);
/** 用順幣請他蓋的人 */
const ask10 = (who: string, more = {}, at = T0, check: Check = async () => null): Promise<BuilderState> => askBuilder(env, { text: '蓋一個小屋', ...HERE, ...more }, at, who, get, check);
const give = async (who: string, n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await env.DB.prepare("INSERT INTO item_grants (device_id, item, reason, created_at) VALUES (?, 'coin', ?, 0)").bind(who, `t:${i}`).run();
};
const step = (ask: Ask, at = T0): Promise<number | null> => stepBuilder(env, () => at, ask, get);
const spentMicro = async (): Promise<number> => (await env.DB.prepare('SELECT micro FROM woof_spend').first<{ micro: number }>())?.micro ?? 0;

describe('建造小幫手', () => {
  it('蓋一個草稿、看照片、改一段、回一句話；花的照實際算', async () => {
    const c = fake(
      { content: [{ type: 'thinking', thinking: '', signature: 'sig' }, use('put_build', hut)] },
      { content: [use('put_build', { id: 1, sections: { top: [box([1, 1, 1], [0, 0, 1])] } }, 'tu2')] },
      { content: [says('小屋蓋在你前面 4 公尺。')] },
    );
    await request({ photo: JPEG });
    expect(await step(c.ask)).toBe(PHOTO_WAIT);
    let s = await builderState(env, T0);
    expect(s.job).toMatchObject({ status: 'photos', build: 1, version: 1 });
    const [b] = await listBuilds(env, true);
    expect(b).toMatchObject({ name: '小屋', public: false, mine: true });
    expect((b.lat - HERE.lat) * 110_574).toBeCloseTo(4, 1);
    expect(await listBuilds(env, false)).toEqual([]);

    await addPhotos(env, { job: s.job!.id, photos: [{ name: 'front, day', data: `data:image/jpeg;base64,${JPEG}` }] }, T0 + 9);
    expect(await step(c.ask, T0 + 10)).toBe(PHOTO_WAIT);
    // 沒有人開著 3D：等夠久就自己做完
    expect(await step(c.ask, T0 + 20)).toBe(PHOTO_WAIT - 10);
    expect(await step(c.ask, T0 + 10 + PHOTO_WAIT)).toBeNull();
    s = await builderState(env, T0 + 100);
    expect(s.job).toMatchObject({ status: 'done', reply: '小屋蓋在你前面 4 公尺。', build: 1, version: 2 });
    expect((await listBuilds(env, true))[0].parts.map((p) => p.size)).toEqual([[3, 3, 1], [1, 1, 1]]);

    // 前面的對話一個字都不能變（想的內容綁著前面的對話）
    expect(c.got[2].slice(0, c.got[1].length)).toEqual(c.got[1]);
    expect(c.got[1][1].content).toContainEqual({ type: 'thinking', thinking: '', signature: 'sig' });
    const last = c.got[1][2].content as Anthropic.ContentBlockParam[];
    expect(last.map((x) => x.type)).toEqual(['tool_result', 'text', 'image']);
    expect(JSON.stringify(c.got[0][0])).toContain('蓋一個小屋');
    expect((c.got[0][0].content as unknown[])[1]).toMatchObject({ type: 'image' });

    expect(await spentMicro()).toBe(3 * costOf(usage(2000)));
    expect(s.job!.usd).toBe(Math.round((3 * costOf(usage(2000))) / 10_000) / 100);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM woof_photos').first()).toEqual({ n: 0 });
  });

  it('一次只做一件；還在蓋的時候再叫不收', async () => {
    await request();
    await expect(request()).rejects.toThrow('還在蓋上一個');
  });

  it('國館裡面不蓋：說哪裡不行，沒有存', async () => {
    const c = fake({ content: [use('put_build', { ...hut, at: [100, -200] })] }, { content: [says('國館裡面不能蓋。')] });
    await request();
    expect(await step(c.ask)).toBe(0);
    expect(await step(c.ask)).toBeNull();
    const r = (c.got[1][2].content as Anthropic.ToolResultBlockParam[])[0];
    expect(r.is_error).toBe(true);
    expect(r.content).toContain('只能蓋在國館外面');
    expect(await listBuilds(env, true)).toEqual([]);
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'done', build: null, reply: '國館裡面不能蓋。' });
  });

  it('零件寫錯：說是配方的哪一段', async () => {
    const c = fake({ content: [use('put_build', { ...hut, sections: { roof: [{ s: 'box', at: [0, 0, 0] }] } })] }, { content: [says('好')] });
    await request();
    await step(c.ask);
    await step(c.ask);
    expect((c.got[1][2].content as Anthropic.ToolResultBlockParam[])[0].content).toContain('roof[0]: size is required');
  });

  it('會動的生物：存得起來；走不動、東西沒貼著身體的跟他說；一個作品最多 10 隻', async () => {
    const fox = { ...CREATURE_EXAMPLE, life: { ...CREATURE_EXAMPLE.life, roam: 1 } };
    const fence = { s: 'box', at: [0, 0, -0.2], size: [6, 6, 1.4] };
    const far = { ...fox, life: { ...fox.life, on: [{ to: 'head', s: 'box', at: [0, 0.5, 1.8], size: [0.1, 0.1, 0.1] }] } };
    const c = fake(
      { content: [use('put_build', { ...hut, sections: { fox: Array.from({ length: 11 }, () => CREATURE_EXAMPLE) } })] },
      { content: [use('put_build', { ...hut, sections: { fox: [far], fence: [fence] } }, 'tu2')] },
      { content: [says('好')] },
    );
    await request();
    await step(c.ask);
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    const result = (i: number): string => String((c.got[i][2 * i].content as Anthropic.ToolResultBlockParam[])[0].content);
    expect(result(1)).toContain('at most 10 creatures');
    expect(result(2)).toContain('creature: life.on[0] (box)');
    expect(result(2)).toContain('creature: it found no way to walk');
    expect((await listBuilds(env, true))[0].parts[0]).toMatchObject({ s: 'creature', life: { roam: 1 } });
  });

  it('可以駕駛的：存得起來、跟他說多大；座位前面擋住的跟他說是哪一段', async () => {
    await request({ text: '蓋一台可以駕駛的飛船' });
    const ship = { name: '小飛船', at: [0, 14], sections: CRAFT_EXAMPLE };
    const f = fake({ content: [use('put_build', ship)] }, { content: [use('put_build', { id: 1, sections: { wall: [box([2, 0.1, 2], [0, 1.6, 0.62])] } })] }, { content: [says('小飛船停在你前面')] });
    await stepBuilder(env, () => T0 + 1, f.ask, get);
    const sent = (k: number): string => JSON.stringify(f.got[k]);
    await addPhotos(env, { job: 1, photos: [] }, T0 + 2);
    await stepBuilder(env, () => T0 + 3, f.ask, get);
    expect(sent(1)).toContain('People can fly this: what flies is 3.2 × 8');
    expect(sent(1)).not.toContain('cannot see ahead');
    await addPhotos(env, { job: 1, photos: [] }, T0 + 4);
    await stepBuilder(env, () => T0 + 5, f.ask, get);
    expect(sent(2)).toContain('The pilot cannot see ahead: wall[0] is');
    const [b] = await listBuilds(env, true);
    expect(b.parts.filter((p) => p.pilot).length).toBe(1);
    expect(b.parts.filter((p) => p.stay).length).toBe(1);
  });
  it('這個月快用完：先擋下來，不會問', async () => {
    const c = fake({ content: [says('x')] });
    await request();
    await env.DB.prepare('INSERT OR REPLACE INTO woof_spend (month, micro) VALUES (?, ?)').bind(monthOf(T0), MONTH_CAP - 600_000).run();
    expect(await step(c.ask)).toBeNull();
    expect(c.got).toHaveLength(0);
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'failed', reply: '這個月的 US$10 用完了' });
    expect(await spentMicro()).toBe(MONTH_CAP - 600_000);
    await expect(request()).rejects.toThrow('用完了');
    // 下個月又可以了
    await expect(askBuilder(env, { text: '蓋', ...HERE }, T0 + 20 * 86_400, null, get)).resolves.toMatchObject({ spent: 0 });
  });

  it('一直改個不停：一次請他蓋有上限', async () => {
    const c = fake(...Array.from({ length: 20 }, () => ({ content: [use('look_at_land', { at: [0, 0], r: 20 })], usage: usage(25_000) })));
    await request();
    let n = 0;
    while ((await step(c.ask)) !== null) n++;
    expect(n).toBeLessThan(6);
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'failed' });
    expect(await spentMicro()).toBeLessThanOrEqual(2_500_000);
  });

  it('連不上 Claude：說一聲、沒花錢；連線中斷的照最多的算', async () => {
    await request();
    await step(fake(new Anthropic.APIError(529, undefined, 'overloaded', undefined)).ask);
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'failed', usd: 0 });
    expect(await spentMicro()).toBe(0);
    await request();
    await step(fake(new Anthropic.APIError(400, undefined, 'Your credit balance is too low to access the Anthropic API.', undefined)).ask);
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'failed', usd: 0, reply: 'Claude 的額度用完了，要等管理者儲值' });
    await request();
    await step(fake(new Error('network lost')).ask);
    expect(await spentMicro()).toBeGreaterThan(640_000);
  });

  it('寫太長被切斷：不用那一段，請他寫短一點', async () => {
    const c = fake({ content: [use('put_build', { name: 'x' })], stop_reason: 'max_tokens' }, { content: [says('好了')] });
    await request();
    expect(await step(c.ask)).toBe(0);
    expect(await step(c.ask)).toBeNull();
    expect(c.got[1]).toHaveLength(1);
    expect(JSON.stringify(c.got[1])).toContain('cut off');
  });

  it('叫他停：他想完也不會再蓋', async () => {
    await request();
    const ask: Ask = async (...a) => {
      await stopBuilder(env, T0);
      return fake({ content: [use('put_build', hut)] }).ask(...a);
    };
    expect(await step(ask)).toBeNull();
    expect(await listBuilds(env, true)).toEqual([]);
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'failed', reply: '停下來了' });
  });

  it('伺服器中斷很久的當作沒做完，可以再請他蓋', async () => {
    await request();
    expect((await builderState(env, T0 + 1300)).job).toMatchObject({ status: 'failed' });
    await expect(askBuilder(env, { text: '再蓋', ...HERE }, T0 + 1300, null, get)).resolves.toMatchObject({ job: { status: 'think' } });
  });

  it('改看著的那一個：公開的、不是他蓋的不行；還原後配方也跟著回去', async () => {
    await request();
    const c = fake({ content: [use('put_build', hut)] }, { content: [says('好')] });
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    await setBuildPublic(env, 1, true, T0);
    await expect(request({ build: 1 })).rejects.toThrow('收回來');
    await setBuildPublic(env, 1, false, T0);
    await request({ build: 1, text: '高一點' });
    const d = fake({ content: [use('put_build', { id: 1, sections: { top: [box([2, 2, 5], [0, 0, 1])] } })] }, { content: [says('加高了')] });
    await step(d.ask);
    expect(JSON.stringify(d.got[0])).toContain('Recipe:');
    expect(JSON.stringify(d.got[0])).toContain('蓋一個小屋');
    await step(d.ask, T0 + PHOTO_WAIT);
    const recipe = async (): Promise<string> => (await env.DB.prepare('SELECT recipe FROM woof_builds WHERE id = 1').first<{ recipe: string }>())!.recipe;
    expect(await recipe()).toContain('[2,2,5]');
    await restoreBuild(env, 1, 1, T0, get);
    expect(await recipe()).toContain('[2,2,1]');
    // 別的辦法換掉零件：配方對不上了，他就不會改
    await updateBuild(env, 1, { parts: [box([1, 1, 1])] }, T0, get);
    await expect(request({ build: 1 })).rejects.toThrow('不是他蓋的');
  });

  it('最後一句：只拿第一段，太長的在句子結束的地方停', () => {
    const t = (...x: string[]): string => replyOf(x.map((text) => ({ type: 'text', text, citations: null })) as Anthropic.ContentBlock[]);
    expect(t('小橋蓋好了。', '多的')).toBe('小橋蓋好了。');
    expect(t()).toBe('');
    const long = t(`我在你前面 28 公尺的草地上蓋了一座木橋，${'旁邊種了很多花，'.repeat(12)}晚上會亮。`);
    expect(long.endsWith('旁邊種了很多花。')).toBe(true);
    expect([...long].length).toBeLessThanOrEqual(80);
  });

  it('看得到別的作品佔多大：地圖上標 B、說佔到幾公尺', async () => {
    await request();
    const c = fake({ content: [use('put_build', { ...hut, at: [0, 20], sections: { a: [box([12, 12, 1])] } })] }, { content: [says('好')] }, { content: [says('好')] });
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    await request({ text: '再蓋一個' });
    await step(c.ask);
    const first = JSON.stringify(c.got[2][0]);
    expect(first).toContain('BBBBB');
    expect(first).toMatch(/\\"r\\":9/);
  });

  it('公開了的他不能改、不能拆', async () => {
    await request();
    const c = fake({ content: [use('put_build', hut)] }, { content: [says('好')] });
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    await setBuildPublic(env, 1, true, T0);
    await request({ text: '拆掉那個小屋' });
    const d = fake({ content: [use('remove_build', { id: 1 }), use('put_build', { id: 1, name: '改名' }, 'tu2')] }, { content: [says('要先收回來')] });
    await step(d.ask);
    await step(d.ask);
    const r = d.got[1][2].content as Anthropic.ToolResultBlockParam[];
    expect(r.map((x) => x.is_error)).toEqual([true, true]);
    expect((await listBuilds(env, false))[0].name).toBe('小屋');
  });
});

describe('用順幣請他蓋', () => {
  it('一次 10 枚：蓋好就用掉，只有自己和管理者看得到，公開了才大家看得到', async () => {
    await give('amy', 12);
    expect(await builderState(env, T0, 'amy')).toEqual({ job: null, others: false, full: false, cost: 10, coins: 12 });
    expect(await ask10('amy')).toMatchObject({ coins: 2, job: { status: 'think' }, others: false });
    const c = fake({ content: [use('put_build', hut)] }, { content: [says('小屋蓋好了。')] });
    await step(c.ask);
    await addPhotos(env, { job: 1, version: 1, photos: [{ name: 'x', data: JPEG }] }, T0, 'bob');
    expect((await builderState(env, T0)).job).toMatchObject({ status: 'photos', asked: true });
    await addPhotos(env, { job: 1, version: 1, photos: [{ name: 'x', data: JPEG }] }, T0, 'amy');
    await step(c.ask);
    const s = await builderState(env, T0, 'amy');
    expect(s).toMatchObject({ coins: 2, job: { status: 'done', reply: '小屋蓋好了。', build: 1 } });
    // 花了多少錢只有管理者看得到
    expect(JSON.stringify(s)).not.toMatch(/usd|spent|cap/);

    expect((await listBuilds(env, true))[0]).toMatchObject({ asked: true, mine: true });
    expect(JSON.stringify(await listBuilds(env, true))).not.toContain('amy');
    expect((await listBuilds(env, false, 'amy'))[0]).toMatchObject({ id: 1, public: false, mine: true });
    expect(await listBuilds(env, false, 'bob')).toEqual([]);
    expect(await listBuilds(env, false)).toEqual([]);
    await setBuildPublic(env, 1, true, T0);
    expect((await listBuilds(env, false, 'bob'))[0].mine).toBeUndefined();
  });

  it('順幣不夠、別人在蓋、審核不過都不扣', async () => {
    await give('amy', 9);
    await expect(ask10('amy')).rejects.toThrow('你現在有 9 枚');
    await give('bob', 10);
    await expect(ask10('bob', {}, T0, async () => '仇恨')).rejects.toThrow('這個他不能蓋：仇恨');
    await request({ text: '管理者的秘密' });
    await expect(ask10('bob')).rejects.toThrow('在幫別人蓋');
    const s = await builderState(env, T0, 'bob');
    expect(s).toMatchObject({ job: null, others: true, coins: 10 });
    expect(JSON.stringify(s)).not.toContain('秘密');
  });

  it('同時按兩次只扣一次', async () => {
    await give('amy', 20);
    const r = await Promise.allSettled([ask10('amy'), ask10('amy')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect((await builderState(env, T0, 'amy')).coins).toBe(10);
  });

  it('沒蓋成全部退回；一天退 3 次後隔天再來', async () => {
    await give('amy', 10);
    for (let i = 0; i < 3; i++) {
      await ask10('amy');
      expect((await builderState(env, T0, 'amy')).coins).toBe(0);
      await step(fake({ content: [says('這裡不能蓋。')] }).ask);
      expect(await builderState(env, T0, 'amy')).toMatchObject({ coins: 10, job: { reply: '這裡不能蓋。', build: null } });
    }
    await expect(ask10('amy')).rejects.toThrow('明天');
    await expect(ask10('amy', {}, T0 + 86_401)).resolves.toMatchObject({ coins: 0 });
  });

  it('蓋了又拆掉的也當作沒蓋成', async () => {
    await give('amy', 10);
    await ask10('amy');
    const c = fake({ content: [use('put_build', hut)] }, { content: [use('remove_build', { id: 1 })] }, { content: [says('這裡蓋不好，拆掉了。')] });
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    expect(await step(c.ask, T0 + PHOTO_WAIT)).toBeNull();
    expect(await builderState(env, T0 + PHOTO_WAIT, 'amy')).toMatchObject({ coins: 10, job: { build: null, version: null } });
  });

  it('額度用完就不收，順幣留著', async () => {
    await give('amy', 10);
    await env.DB.prepare('INSERT INTO woof_spend (month, micro) VALUES (?, ?)').bind(monthOf(T0), MONTH_CAP - 600_000).run();
    expect(await builderState(env, T0, 'amy')).toMatchObject({ full: true, coins: 10 });
    await expect(ask10('amy')).rejects.toThrow('下個月');
  });

  it('看不到、改不到別人的草稿和說過的話', async () => {
    await give('amy', 10);
    await give('bob', 20);
    await ask10('amy', { text: '艾咪的小屋' });
    const c = fake({ content: [use('put_build', { ...hut, name: '艾咪屋' })] }, { content: [says('好')] });
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    await expect(ask10('bob', { build: 1 })).rejects.toThrow('找不到');
    await ask10('bob');
    const d = fake({ content: [use('put_build', { id: 1, name: '壞' }), use('remove_build', { id: 1 }, 'b'), use('read_build', { id: 1 }, 'c'), use('put_build', { ...hut, at: [0, 5] }, 'd')] }, { content: [says('不行')] });
    await step(d.ask);
    await step(d.ask);
    expect(JSON.stringify(d.got)).not.toContain('艾咪');
    expect(JSON.stringify(d.got[0])).toContain('別人還沒公開的作品');
    expect(JSON.stringify(d.got[1][2])).toContain('There is no build #1');
    expect(await listBuilds(env, true)).toHaveLength(1);
    // 自己的可以還原、拆掉；公開了就不行
    expect(await ownBuildAct(env, 1, 'remove', 'bob', T0, get)).toBe('找不到這個作品');
    expect(await ownBuildAct(env, 1, 'undo', 'amy', T0, get)).toBe('沒有上一版');
    await updateBuild(env, 1, { name: '改名' }, T0, get);
    expect(await ownBuildAct(env, 1, 'undo', 'amy', T0, get)).toBeNull();
    expect((await listBuilds(env, false, 'amy'))[0].name).toBe('艾咪屋');
    await setBuildPublic(env, 1, true, T0);
    expect(await ownBuildAct(env, 1, 'remove', 'amy', T0, get)).toContain('已經公開');
    await setBuildPublic(env, 1, false, T0);
    expect(await ownBuildAct(env, 1, 'remove', 'amy', T0, get)).toBeNull();
    expect(await listBuilds(env, true)).toEqual([]);
  });
});
