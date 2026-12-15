import { describe, expect, it } from 'vitest';
import { normalizeParty, otherPlaces, PARTY_SPEC } from '../src/party';
import { rekeyIssueUpdates } from '../src/issueUpdates';
import type { Env } from '../src/env';

/** 2026-12-13 使用者說公民雷達的遮陽傘是同一個問題、合成一個點（以後同一個問題都合成一點，點放在最主要的地點） */
describe('公民雷達同一件事好幾個地點合成一點', () => {
  it('tells the model to merge one matter across places and keep separate problems apart', () => {
    expect(PARTY_SPEC.system).toContain('同一件事分布在好幾個地點');
    expect(PARTY_SPEC.system).toContain('各自要處理的不同問題');
    expect(JSON.stringify(PARTY_SPEC.schema)).toContain('other_places');
  });

  it('keeps the other places of the merged issue on the card, without the main one or repeats', () => {
    const r = normalizeParty({
      is_event: true,
      reason: null,
      tags: ['遮陽傘'],
      events: [
        {
          name: '人行道遮陽設施工程（5 處）',
          type: 'road',
          place_text: '遠雄金融中心南側',
          place_query: '台北市信義區 松高路 1 號',
          other_places: ['遠雄金融中心 南側', '基隆路地下道上方公園', '市政大樓東北角', ' 市政大樓東北角 ', '台北101西南角', 3, 'x'],
          confidence: 0.9,
        },
        { name: '民生東路三段人行道坑洞', type: 'road', place_text: '民生東路三段', place_query: null, other_places: [], confidence: 0.9 },
      ],
    });
    expect(r?.events).toHaveLength(2);
    expect(r?.events[0].extra).toMatchObject({ type: 'road', more_places: ['基隆路地下道上方公園', '市政大樓東北角', '台北101西南角'] });
    expect(r?.events[1].extra).not.toHaveProperty('more_places');
  });

  it('caps the list', () => {
    expect(otherPlaces(Array.from({ length: 15 }, (_, i) => `第 ${i} 處路口`), null)).toHaveLength(10);
    expect(otherPlaces('not a list', null)).toEqual([]);
  });

  it('moves follow-up updates of a place that was merged onto the merged card', async () => {
    const writes: Array<{ q: string; args: unknown[] }> = [];
    const cards = [{ id: 2700, place_text: '台北市信義區 遠雄金融中心南側', extra: JSON.stringify({ more_places: ['台北101西南角（信義路五段 7 號）', '市政大樓東北角'] }) }];
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      bind: (...a: unknown[]) => stmt(q, a),
      all: async () => ({ results: q.includes('FROM events') ? cards : [{ place_key: '台北市信義區台北101西南角（信義路五段7號）' }, { place_key: '台北市信義區遠雄金融中心南側' }] }),
      run: async () => (writes.push({ q, args }), { meta: { changes: 3 } }),
    });
    const env = { DB: { prepare: (q: string) => stmt(q) } } as unknown as Env;
    expect(await rekeyIssueUpdates(env, 'link-DcYejd6kr8D')).toBe(3);
    // 只搬對不到的那組（101 西南角），搬到合成的那一點
    expect(writes).toHaveLength(1);
    expect(writes[0].args).toEqual(['台北市信義區遠雄金融中心南側', 2700, 'link-DcYejd6kr8D', '台北市信義區台北101西南角（信義路五段7號）']);
  });

  it('leaves updates alone when there are several cards and none lists the old place', async () => {
    const writes: unknown[] = [];
    const cards = [
      { id: 1, place_text: '民生東路三段', extra: '{}' },
      { id: 2, place_text: '青年公園', extra: '{}' },
    ];
    const stmt = (q: string): Record<string, unknown> => ({
      bind: () => stmt(q),
      all: async () => ({ results: q.includes('FROM events') ? cards : [{ place_key: '承德路二段' }] }),
      run: async () => (writes.push(q), { meta: { changes: 1 } }),
    });
    expect(await rekeyIssueUpdates({ DB: { prepare: (q: string) => stmt(q) } } as unknown as Env, 'link-A')).toBe(0);
    expect(writes).toEqual([]);
  });
});

describe('管理者把已經分成好幾點的市政問題合成一點', () => {
  const rows = [
    { id: 2514, post_id: 'link-DcYejd6kr8D', kind: 'store', place_text: '台北市信義區 遠雄金融中心南側', extra: '{"type":"road","tags":["遮陽傘"]}', module: 'party' },
    { id: 2516, post_id: 'link-DcYejd6kr8D', kind: 'store', place_text: '台北市信義區 市政大樓東北角', extra: '{"type":"road"}', module: 'party' },
    { id: 2518, post_id: 'link-DcYejd6kr8D', kind: 'store', place_text: '台北市信義區 台北101西南角（信義路五段 7 號）', extra: '{"type":"road"}', module: 'party' },
  ];
  const fake = (list = rows) => {
    const writes: Array<{ q: string; args: unknown[] }> = [];
    let extraNow = list[0].extra;
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      bind: (...a: unknown[]) => stmt(q, a),
      all: async () => {
        if (q.includes('FROM events e JOIN posts p')) return { results: list.filter((r) => args.includes(r.id)) };
        if (q.startsWith('SELECT id, place_text, extra FROM events')) return { results: [{ id: 2514, place_text: list[0].place_text, extra: extraNow }] };
        if (q.startsWith('SELECT DISTINCT place_key FROM issue_updates')) return { results: [{ place_key: '台北市信義區台北101西南角（信義路五段7號）' }] };
        return { results: [] };
      },
      first: async () => (q.startsWith('SELECT post_id, place_text FROM events') ? { post_id: list[0].post_id, place_text: list[0].place_text } : null),
      run: async () => {
        writes.push({ q, args });
        if (q.startsWith('UPDATE events SET extra')) extraNow = args[0] as string;
        return { meta: { changes: 3 } };
      },
    });
    const env = { DB: { prepare: (q: string) => stmt(q), batch: async (l: Array<{ run: () => Promise<unknown> }>) => Promise.all(l.map((x) => x.run())) } } as unknown as Env;
    return { env, writes };
  };

  it('keeps one point, lists the others, takes them down, retitles and moves follow-ups', async () => {
    const { mergeIssues } = await import('../src/events');
    const { env, writes } = fake();
    const r = await mergeIssues(env, 2514, [2516, 2518], '信義區行人遮陽傘（5 處 8 座）', 1797000000);
    expect(r).toEqual({ kept: 2514, merged: 2, morePlaces: ['台北市信義區 市政大樓東北角', '台北市信義區 台北101西南角（信義路五段 7 號）'], movedUpdates: 3 });
    expect(JSON.parse(writes.find((w) => w.q.startsWith('UPDATE events SET extra'))!.args[0] as string)).toMatchObject({ type: 'road', tags: ['遮陽傘'], more_places: r.morePlaces });
    expect(writes.find((w) => w.q.includes("ended_reason = 'merged'"))?.args).toEqual([1797000000, 2516, 2518]);
    expect(writes.some((w) => w.q.startsWith('UPDATE events SET title') && w.args[0] === '信義區行人遮陽傘（5 處 8 座）')).toBe(true);
    expect(writes.find((w) => w.q.startsWith('UPDATE issue_updates'))?.args.slice(0, 2)).toEqual(['台北市信義區遠雄金融中心南側', 2514]);
  });

  it('only merges live civic issues', async () => {
    const { mergeIssues } = await import('../src/events');
    await expect(mergeIssues(fake().env, 2514, [9999], null, 1)).rejects.toThrow('找不到');
    await expect(mergeIssues(fake([rows[0], { ...rows[1], module: 'taipai' }]).env, 2514, [2516], null, 1)).rejects.toThrow('只能合併公民雷達');
  });

  // 2026-12-14 使用者說營養午餐那兩則（兩則貼文）也合成一個點
  it('turns a point from another post into a follow-up of the kept point and moves its follow-ups', async () => {
    const { mergeIssues } = await import('../src/events');
    const lunch = [
      { id: 2623, post_id: 'link-Dgw7Oa0mFwN', kind: 'store', title: '北市大附小營養午餐食安問題', place_text: '臺北市立大學附設實驗國民小學（臺北市中正區公園路29號）', extra: '{"type":"u_mz1fb"}', module: 'party', permalink: 'https://www.threads.com/@a/post/Dgw7Oa0mFwN', username: 'a', posted_at: 100 },
      { id: 2641, post_id: 'link-DgwxgDvE7H4', kind: 'store', title: '仁愛國小營養午餐食安疑慮', place_text: '臺北市大安區敦安里安和路一段60號', extra: '{"type":"u_mz1fb"}', module: 'party', permalink: 'https://www.threads.com/@b/post/DgwxgDvE7H4', username: 'b', posted_at: 90 },
    ];
    const { env, writes } = fake(lunch as never);
    const r = await mergeIssues(env, 2623, [2641], '北市大附小、仁愛國小營養午餐食安問題', 1797000000);
    expect(r.morePlaces).toEqual(['臺北市大安區敦安里安和路一段60號']);
    const ins = writes.find((w) => w.q.startsWith('INSERT INTO issue_updates'));
    // 留下那一點的貼文、地點、編號、問題標題、那則貼文的代碼、原文、帳號、發文時間、標題
    expect(ins?.args).toEqual(['link-Dgw7Oa0mFwN', '臺北市立大學附設實驗國民小學（臺北市中正區公園路29號）', 2623, '北市大附小、仁愛國小營養午餐食安問題', 'DgwxgDvE7H4', 'https://www.threads.com/@b/post/DgwxgDvE7H4', 'b', 90, '仁愛國小營養午餐食安疑慮', 1797000000, 1797000000]);
    const move = writes.find((w) => w.q.startsWith('UPDATE issue_updates SET post_id'));
    expect(move?.args).toEqual(['link-Dgw7Oa0mFwN', '臺北市立大學附設實驗國民小學（臺北市中正區公園路29號）', 2623, '北市大附小、仁愛國小營養午餐食安問題', 'link-DgwxgDvE7H4']);
  });
});

// 2026-12-15 使用者說把合併的市政問題還原
describe('還原合併的市政問題', () => {
  const rat = { id: 2673, post_id: 'link-Rat', kind: 'store', title: '老鼠問題', place_text: '民權東路三段60巷', extra: '{"type":"clean","more_places":["大安區 成功市場","遠雄金融中心南側","台北101西南角","原本就有的地點"]}', status: 'active', ended_reason: null, end_at: 9000, module: 'party' };
  const market = { id: 2513, post_id: 'link-Market', kind: 'store', title: '成功市場電梯', place_text: '大安區 成功市場', extra: '{"type":"safety","closed_at":5}', status: 'ended', ended_reason: 'merged', end_at: 9000, module: 'party' };
  const shade = { id: 2514, post_id: 'link-Shade', kind: 'store', title: '遮陽傘', place_text: '遠雄金融中心南側', extra: '{"type":"road","more_places":["台北101西南角"]}', status: 'ended', ended_reason: 'merged', end_at: 9000, module: 'party' };
  const fake = (list: Array<Record<string, unknown>> = [rat, market, shade]) => {
    const writes: Array<{ q: string; args: unknown[] }> = [];
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      bind: (...a: unknown[]) => stmt(q, a),
      // 留下的那一點上有 1、2、3 號後續進度
      all: async () => ({ results: q.includes('FROM events e JOIN posts p') ? list.filter((r) => args.includes(r.id)) : args.slice(2).filter((u) => [1, 2, 3].includes(u as number)).map((id) => ({ id })) }),
      run: async () => (writes.push({ q, args }), { meta: { changes: 1 } }),
    });
    const env = { DB: { prepare: (q: string) => stmt(q), batch: async (l: Array<{ run: () => Promise<unknown> }>) => Promise.all(l.map((x) => x.run())) } } as unknown as Env;
    return { env, writes };
  };

  it('puts the points back, returns their follow-ups and cleans up the kept point', async () => {
    const { unmergeIssues } = await import('../src/events');
    const { env, writes } = fake();
    const r = await unmergeIssues(env, 2673, [2513, 2514], { 2513: [1], 2514: [2, 3] }, 1000);
    expect(r).toEqual({ kept: 2673, restored: [2513, 2514], morePlaces: ['原本就有的地點'], movedUpdates: 3, removedUpdates: 2 });
    expect(JSON.parse(writes[0].args[0] as string)).toEqual({ type: 'clean', more_places: ['原本就有的地點'] });
    expect(writes.find((w) => w.q.includes('ended_reason = NULL'))?.args).toEqual([1000, 1000, 2513, 2514]);
    expect(writes.filter((w) => w.q.startsWith('UPDATE issue_updates')).map((w) => w.args)).toEqual([
      ['link-Market', '大安區成功市場', 2513, '成功市場電梯', 1],
      ['link-Shade', '遠雄金融中心南側', 2514, '遮陽傘', 2],
      ['link-Shade', '遠雄金融中心南側', 2514, '遮陽傘', 3],
    ]);
    // 合併時自動加的那兩則拿掉
    expect(writes.filter((w) => w.q.startsWith('DELETE FROM issue_updates')).map((w) => w.args)).toEqual([
      ['link-Rat', '民權東路三段60巷', 'Market'],
      ['link-Rat', '民權東路三段60巷', 'Shade'],
    ]);
  });

  it('writes nothing when anything does not match', async () => {
    const { unmergeIssues } = await import('../src/events');
    const bad = async (list: Array<Record<string, unknown>> | undefined, ids: number[], updates: Record<number, number[]>, msg: string): Promise<void> => {
      const { env, writes } = fake(list);
      await expect(unmergeIssues(env, 2673, ids, updates, 1000)).rejects.toThrow(msg);
      expect(writes).toEqual([]);
    };
    await bad(undefined, [2673], {}, '沒有要還原的點');
    await bad(undefined, [2513, 9999], {}, '不是合併下架的');
    await bad([rat, { ...market, ended_reason: 'feedback' }], [2513], {}, '不是合併下架的');
    await bad([{ ...rat, status: 'ended' }, market], [2513], {}, '找不到留下的那一點');
    await bad([rat, { ...market, module: 'taipai' }], [2513], {}, '只能還原公民雷達');
    await bad(undefined, [2513], { 2514: [2] }, '只能還給這次還原的點');
    await bad(undefined, [2513, 2514], { 2513: [1], 2514: [1] }, '不能還給兩個點');
    await bad(undefined, [2513], { 2513: [99] }, '不在留下的那一點上');
  });
});

describe('管理頁「合併市政問題」的清單（2026-12-14）', () => {
  it('lists live civic issues with their other places and closed state', async () => {
    const { adminListIssues } = await import('../src/issueUpdates');
    let sql = '';
    const env = {
      DB: {
        prepare: (q: string) => ({
          all: async () => (
            (sql = q),
            {
              results: [
                { id: 2514, title: '遮陽傘', place_text: '遠雄金融中心南側', post_id: 'link-C', extra: '{"more_places":["市政大樓東北角"],"closed_at":5}', username: 'c', permalink: 'https://x', posted_at: 9 },
                { id: 2623, title: '午餐', place_text: '公園路29號', post_id: 'link-A', extra: 'bad json', username: null, permalink: null, posted_at: 8 },
              ],
            }
          ),
        }),
      },
    } as unknown as Env;
    expect(await adminListIssues(env)).toEqual([
      { id: 2514, title: '遮陽傘', placeText: '遠雄金融中心南側', postId: 'link-C', username: 'c', permalink: 'https://x', postedAt: 9, morePlaces: ['市政大樓東北角'], closed: true },
      { id: 2623, title: '午餐', placeText: '公園路29號', postId: 'link-A', username: null, permalink: null, postedAt: 8, morePlaces: [], closed: false },
    ]);
    expect(sql).toContain("p.module = 'party'");
    expect(sql).toContain("e.status IN ('upcoming', 'active')");
  });
});
