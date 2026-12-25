import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { mergeStores } from '../src/events';

/** 台派雷達重複的店家合成一家（2026-12-25 使用者說的） */
const place = '臺南市中西區南美里府前路一段342巷2號';
const shop = (id: number, post: string, title: string, tags: string[], o: object = {}) => ({ id, post_id: post, kind: 'store', title, place_text: place, extra: JSON.stringify({ type: 'cafe', hours: `h${id}`, tags }), module: 'taipai', permalink: `https://www.threads.com/@x/post/${post}`, username: 'x', posted_at: id, text: '台派咖啡', ...o });
const early = shop(2656, 'link-A', '杏源咖啡', ['咖啡', '台南', '台派', '宮廟走讀']);
const late = shop(2669, 'link-B', '杏源珈琲Sing yuan coffee', ['咖啡', '府城']);
const supports = [
  { id: 5, post_id: 'link-A', support_id: 'link-C' },
  { id: 25, post_id: 'link-A', support_id: 'link-D' },
  { id: 37, post_id: 'link-B', support_id: 'link-D' },
];
function fake(rows: object[] = [early, late], sup = supports) {
  const writes: Array<{ q: string; args: unknown[] }> = [];
  const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
    bind: (...a: unknown[]) => stmt(q, a),
    all: async () => {
      if (q.includes('FROM events e JOIN posts p')) return { results: rows.filter((r) => args.includes((r as { id: number }).id)) };
      if (q.includes('FROM taipai_supports')) return { results: args[1] === place ? sup.filter((s) => s.post_id === args[0]) : [] };
      return { results: [] };
    },
    first: async () => (q.startsWith('SELECT post_id, place_text, kind') ? late : null),
    run: async () => (writes.push({ q, args }), { meta: { changes: 1 } }),
  });
  const env = { DB: { prepare: (q: string) => stmt(q), batch: async (l: Array<{ run: () => Promise<unknown> }>) => Promise.all(l.map((x) => x.run())) } } as unknown as Env;
  return { env, writes };
}

describe('合併台派雷達重複的店家', () => {
  it('keeps the later store and its hours, counts every post once, and takes the other down', async () => {
    const { env, writes } = fake();
    const r = await mergeStores(env, 2669, [2656], false, 1000);
    // 兩則原本的貼文＋link-C＋link-D（兩邊都有，只算一次）
    expect(r).toEqual({ kept: 2669, title: '杏源珈琲Sing yuan coffee', merged: [2656], posts: ['link-A'], movedSupports: [5], tagsAdded: ['台南', '宮廟走讀'], score: 4, dry: false });
    expect(writes.find((w) => w.q.startsWith('UPDATE taipai_supports'))?.args).toEqual(['link-B', place, 2669, '杏源珈琲Sing yuan coffee', 5]);
    expect(writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'))?.args.slice(0, 7)).toEqual(['link-B', place, 2669, '杏源珈琲Sing yuan coffee', 'link-A', 'https://www.threads.com/@x/post/link-A', 'x']);
    const down = writes.filter((w) => w.q.includes("ended_reason = 'merged'"));
    expect(down.map((w) => w.args)).toEqual([[JSON.stringify({ id: 2669, supports: [5] }), 1000, 2656]]);
    // 留下那家只補標籤，營業時間、店名不動
    expect(writes.find((w) => w.q.includes("'$.tags'"))?.args[0]).toBe(JSON.stringify(['咖啡', '府城', '台南', '宮廟走讀']));
    expect(writes.some((w) => /\$\.hours|SET title/.test(w.q))).toBe(false);
  });
  it('dry run writes nothing', async () => {
    const { env, writes } = fake();
    expect(await mergeStores(env, 2669, [2656], true, 1000)).toMatchObject({ merged: [2656], score: 4, dry: true });
    expect(writes).toEqual([]);
  });
  it('does not count the kept post again when it was already added to the other store', async () => {
    const { env } = fake([early, late], [{ id: 9, post_id: 'link-A', support_id: 'link-B' }]);
    expect(await mergeStores(env, 2669, [2656], true, 1000)).toMatchObject({ movedSupports: [], posts: ['link-A'], score: 2 });
  });
  it('only merges live stores on the taipai radar', async () => {
    await expect(mergeStores(fake().env, 2669, [1], false, 1)).rejects.toThrow('找不到');
    await expect(mergeStores(fake().env, 2669, [2669], false, 1)).rejects.toThrow('找不到');
    await expect(mergeStores(fake([{ ...early, module: 'books' }, late]).env, 2669, [2656], false, 1)).rejects.toThrow('只能合併台派雷達');
    await expect(mergeStores(fake([{ ...early, extra: '{"plan":{"title":"一日遊","n":1}}' }, late]).env, 2669, [2656], false, 1)).rejects.toThrow('只能合併台派雷達');
  });
});
