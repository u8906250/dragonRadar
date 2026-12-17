import { describe, expect, it } from 'vitest';
import { addSupport, adminDecideSupport, supportOffers, taipaiScore } from '../src/taipaiSupports';
import type { Env } from '../src/env';

interface Store {
  id: number;
  post_id: string;
  kind: string;
  title: string;
  place_text: string;
  module: string | null;
}

/** 假的 D1：照 SQL 的樣子回答，記下寫入的 */
function fakeEnv(
  opts: { store?: Store | null; had?: string | null; count?: number; rows?: Array<{ post_id: string; place_key: string; status: string }>; decide?: { post_id: string; status: string; place_key?: string; tags?: string | null; device?: string | null } | null } = {},
) {
  const writes: Array<{ q: string; args: unknown[] }> = [];
  const store = opts.store === undefined ? { id: 2218, post_id: 'prof-wumeowcafe.taipai', kind: 'store', title: '武喵咖啡', place_text: '台北市大同區 迪化街一段14巷37號', module: 'taipai' } : opts.store;
  const stmt = (q: string, args: unknown[] = []): D1PreparedStatement =>
    ({
      bind: (...a: unknown[]) => stmt(q, a),
      async first() {
        if (q.includes('FROM events e JOIN posts p')) return store;
        if (q.includes('COUNT(*)')) return { n: opts.count ?? 0 };
        if (q.startsWith('SELECT status FROM taipai_supports')) return opts.had ? { status: opts.had } : null;
        if (q.startsWith('SELECT post_id, place_key, status, tags, support_id, device FROM taipai_supports')) return opts.decide ? { place_key: 'k', tags: null, support_id: SUPPORT.id, device: 'dev', ...opts.decide } : null;
        throw new Error(`unexpected first: ${q}`);
      },
      async all() {
        if (q.startsWith('SELECT post_id, place_key, status FROM taipai_supports')) return { results: opts.rows ?? [] };
        throw new Error(`unexpected all: ${q}`);
      },
      async run() {
        writes.push({ q, args });
        return { meta: { changes: 1 } };
      },
    }) as unknown as D1PreparedStatement;
  const env = { DB: { prepare: (q: string) => stmt(q.trim()) } } as unknown as Env;
  return { env, writes };
}

const NOW = 1797000000;
const SUPPORT = { id: 'link-DgpAbCdEfGh.taipai', permalink: 'https://www.threads.com/@someone/post/DgpAbCdEfGh', username: 'someone', posted_at: NOW - 3600, text: '武喵咖啡老闆超挺台灣，店裡有飄帶可以拿' };

describe('台派雷達的補充貼文（2026-12-13）', () => {
  it('the score is 1 for the original post plus every approved supplement', () => {
    expect(taipaiScore(undefined)).toBe(1);
    expect(taipaiScore([{}, {}])).toBe(3);
  });

  it('admins add straight into the score and the card cache is refreshed', async () => {
    const { env, writes } = fakeEnv();
    const r = await addSupport(env, 2218, SUPPORT, '飄帶', true, null, 'ip', NOW);
    expect(r).toEqual({ ok: true, status: 'approved', eventId: 2218, storeTitle: '武喵咖啡', tagsAdded: [] });
    const ins = writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'));
    // post_id、place_key（去掉空白）、event_id、店名、補充的那則 … word、posted_at、status … reviewed_at
    expect(ins?.args.slice(0, 5)).toEqual(['prof-wumeowcafe.taipai', '台北市大同區迪化街一段14巷37號', 2218, '武喵咖啡', 'link-DgpAbCdEfGh.taipai']);
    expect(ins?.args[8]).toBe('飄帶');
    expect(ins?.args[10]).toBe('approved');
    expect(ins?.args[14]).toBe(NOW);
    expect(writes.some((w) => w.q.startsWith('UPDATE events SET updated_at'))).toBe(true);
  });

  it('others wait for review and nothing on the card changes yet', async () => {
    const { env, writes } = fakeEnv();
    const r = await addSupport(env, 2218, SUPPORT, '台派', false, 'dev', 'ip', NOW);
    expect(r.status).toBe('pending');
    const ins = writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'));
    expect(ins?.args[10]).toBe('pending');
    expect(ins?.args.slice(11, 13)).toEqual(['dev', 'ip']);
    expect(ins?.args[14]).toBeNull();
    expect(writes.some((w) => w.q.startsWith('UPDATE events'))).toBe(false);
  });

  it('takes the same post only once per store, and a refused one cannot be sent again', async () => {
    await expect(addSupport(fakeEnv({ had: 'pending' }).env, 2218, SUPPORT, null, false, 'dev', 'ip', NOW)).rejects.toThrow('等管理者審核');
    await expect(addSupport(fakeEnv({ had: 'approved' }).env, 2218, SUPPORT, null, true, null, 'ip', NOW)).rejects.toThrow('已經補充到這家店');
    await expect(addSupport(fakeEnv({ had: 'rejected' }).env, 2218, SUPPORT, null, false, 'dev', 'ip', NOW)).rejects.toThrow('沒有通過');
    // 管理者可以重新加
    expect((await addSupport(fakeEnv({ had: 'rejected' }).env, 2218, SUPPORT, null, true, null, 'ip', NOW)).status).toBe('approved');
  });

  it('only taipai stores, not the store own post, and limits how often', async () => {
    await expect(addSupport(fakeEnv({ store: null }).env, 1, SUPPORT, null, false, 'dev', 'ip', NOW)).rejects.toThrow('找不到這家店');
    await expect(addSupport(fakeEnv({ store: { id: 5, post_id: 'link-X.books', kind: 'store', title: '書店', place_text: 'x', module: 'books' } }).env, 5, SUPPORT, null, false, 'dev', 'ip', NOW)).rejects.toThrow('只有台派雷達');
    await expect(addSupport(fakeEnv({ store: { id: 6, post_id: SUPPORT.id, kind: 'store', title: '武喵咖啡', place_text: 'x', module: 'taipai' } }).env, 6, SUPPORT, null, true, null, 'ip', NOW)).rejects.toThrow('原本的貼文');
    await expect(addSupport(fakeEnv({ count: 100 }).env, 2218, SUPPORT, null, false, 'dev', 'ip', NOW)).rejects.toThrow('太頻繁');
  });

  it('lists what this report can still add to each store already on the radar', async () => {
    const { env } = fakeEnv({ rows: [{ post_id: 'link-A.taipai', place_key: '台北市大安區復興南路一段100號', status: 'pending' }] });
    const targets = [
      { id: 1, post: { id: 'link-A.taipai' }, placeText: '台北市大安區 復興南路一段 100 號' },
      { id: 2, post: { id: 'link-B.taipai' }, placeText: '台中市西區公益路 1 號' },
    ];
    expect(await supportOffers(env, SUPPORT.id, targets)).toEqual([
      { eventId: 1, status: 'pending' },
      { eventId: 2, status: 'new' },
    ]);
  });

  it('admin decisions refresh the card only when the score changes', async () => {
    const a = fakeEnv({ decide: { post_id: 'prof-wumeowcafe.taipai', status: 'pending' } });
    expect(await adminDecideSupport(a.env, 3, { action: 'approve' }, NOW)).toEqual({ ok: true, id: 3, status: 'approved', tagsAdded: [] });
    expect(a.writes.some((w) => w.q.startsWith('UPDATE events SET updated_at'))).toBe(true);
    const r = fakeEnv({ decide: { post_id: 'prof-wumeowcafe.taipai', status: 'pending' } });
    await adminDecideSupport(r.env, 3, { action: 'reject' }, NOW);
    expect(r.writes.some((w) => w.q.startsWith('UPDATE events'))).toBe(false);
    const d = fakeEnv({ decide: { post_id: 'prof-wumeowcafe.taipai', status: 'approved' } });
    expect((await adminDecideSupport(d.env, 3, { action: 'delete' }, NOW)).status).toBeNull();
    expect(d.writes.some((w) => w.q.startsWith('UPDATE events SET updated_at'))).toBe(true);
    await expect(adminDecideSupport(fakeEnv().env, 3, { action: 'approve' }, NOW)).rejects.toThrow('找不到');
    await expect(adminDecideSupport(fakeEnv({ decide: { post_id: 'x', status: 'pending' } }).env, 3, { action: 'nope' }, NOW)).rejects.toThrow('action');
  });

  /** 2026-12-17 使用者說「補充的貼文也可以拿到順幣」 */
  it('pays the person who sent it once it is approved, not before and not twice', async () => {
    const paid: Array<[string, string]> = [];
    const credit = async (device: string, postId: string) => void paid.push([device, postId]);
    const decide = (status: string, action: string, device: string | null = 'dev') =>
      adminDecideSupport(fakeEnv({ decide: { post_id: 'prof-wumeowcafe.taipai', status, device } }).env, 3, { action }, NOW, undefined, undefined, credit);
    await decide('pending', 'reject');
    await decide('approved', 'approve');
    await decide('approved', 'delete');
    await decide('pending', 'approve', null);
    expect(paid).toEqual([]);
    await decide('pending', 'approve');
    expect(paid).toEqual([['dev', SUPPORT.id]]);
    // 給順幣失敗照樣通過
    const r = await adminDecideSupport(fakeEnv({ decide: { post_id: 'x', status: 'pending' } }).env, 3, { action: 'approve' }, NOW, undefined, undefined, async () => Promise.reject(new Error('db')));
    expect(r.status).toBe('approved');
  });

  /** 2026-12-14 使用者說「補充台派 如果有新的標籤也幫我補進去」 */
  it('records the tags the post read and adds them to the store once it counts', async () => {
    const calls: Array<[string, string, string[]]> = [];
    const merge = async (postId: string, placeKey: string, tags: string[]) => (calls.push([postId, placeKey, tags]), tags.slice(0, 1));
    // 一般人：記下標籤，等通過才補
    const p = fakeEnv();
    const pending = await addSupport(p.env, 2218, { ...SUPPORT, tags: ['精品咖啡', '貓咪'] }, '飄帶', false, 'dev', 'ip', NOW, merge);
    expect(pending.tagsAdded).toBeUndefined();
    expect(p.writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'))?.args[15]).toBe('["精品咖啡","貓咪"]');
    expect(calls).toEqual([]);
    // 管理者：直接補
    const a = fakeEnv();
    expect((await addSupport(a.env, 2218, { ...SUPPORT, tags: ['精品咖啡'] }, '飄帶', true, null, 'ip', NOW, merge)).tagsAdded).toEqual(['精品咖啡']);
    expect(calls[0]).toEqual(['prof-wumeowcafe.taipai', '台北市大同區迪化街一段14巷37號', ['精品咖啡']]);
    // 管理頁按通過：補；已經通過的刪掉、不通過不補
    const ok = fakeEnv({ decide: { post_id: 'prof-wumeowcafe.taipai', place_key: 'k', status: 'pending', tags: '["貓咪","老宅"]' } });
    expect((await adminDecideSupport(ok.env, 3, { action: 'approve' }, NOW, merge)).tagsAdded).toEqual(['貓咪']);
    expect(calls[1]).toEqual(['prof-wumeowcafe.taipai', 'k', ['貓咪', '老宅']]);
    // 管理者通過時勾掉不適合的：記下留下的、只補留下的
    const pick = fakeEnv({ decide: { post_id: 'prof-wumeowcafe.taipai', place_key: 'k', status: 'pending', tags: '["貓咪","老宅"]' } });
    const choose = (tags: string[], chosen: unknown) => tags.filter((t) => (chosen as string[]).includes(t));
    await adminDecideSupport(pick.env, 4, { action: 'approve', tags: ['老宅'] }, NOW, merge, choose);
    expect(pick.writes.find((w) => w.q.startsWith('UPDATE taipai_supports SET tags'))?.args).toEqual(['["老宅"]', 4]);
    expect(calls.at(-1)).toEqual(['prof-wumeowcafe.taipai', 'k', ['老宅']]);
    calls.pop();
    const no = fakeEnv({ decide: { post_id: 'x', status: 'pending', tags: '["貓咪"]' } });
    expect((await adminDecideSupport(no.env, 3, { action: 'reject' }, NOW, merge)).tagsAdded).toEqual([]);
    const again = fakeEnv({ decide: { post_id: 'x', status: 'approved', tags: '["貓咪"]' } });
    expect((await adminDecideSupport(again.env, 3, { action: 'approve' }, NOW, merge)).tagsAdded).toEqual([]);
    expect(calls).toHaveLength(2);
  });
});

describe('補充貼文的新標籤補到店家上（mergeStoreTags）', () => {
  const storeEnv = (extra: Record<string, unknown>, words: string[] = ['飄帶', '洋流好店']) => {
    const batches: Array<{ q: string; args: unknown[] }[]> = [];
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      q,
      args,
      bind: (...a: unknown[]) => stmt(q, a),
      first: async () => (/FROM events WHERE id/.test(q) ? { post_id: 'link-A.taipai', place_text: '台北市 大安區 敦化南路二段331巷8號', kind: 'store' } : null),
      all: async () =>
        /FROM events WHERE post_id/.test(q)
          ? { results: [{ id: 2456, title: 'hytta kaffe', place_text: '台北市 大安區 敦化南路二段331巷8號', extra: JSON.stringify(extra) }] }
          : /taipai_words/.test(q)
            ? { results: words.map((w) => ({ word: w, status: 'adopted' })) }
            : { results: [] },
    });
    const env = { DB: { prepare: (q: string) => stmt(q.trim()), batch: async (l: Array<{ q: string; args: unknown[] }>) => (batches.push(l), l.map(() => ({ meta: { changes: 1 } }))) } } as never;
    return { env, batches };
  };
  it('appends only new feature tags, up to 8, and remembers them for re-judging', async () => {
    const { mergeStoreTags } = await import('../src/events');
    const { env, batches } = storeEnv({ type: 'cafe', tags: ['手沖咖啡', '單品咖啡', '義式咖啡', '冰滴咖啡', '英式點心'] });
    const added = await mergeStoreTags(env, 'link-A.taipai', '台北市大安區敦化南路二段331巷8號', ['#手沖咖啡', '精品咖啡', '選舉', 'Hytta Kaffe', '舒適空間', '老闆親切', '貓咪'], NOW);
    expect(added).toEqual(['精品咖啡', '舒適空間', '老闆親切']);
    const sql = batches[0].map((s) => s.q).join('\n');
    expect(sql).toContain('UPDATE events SET extra');
    expect(sql).toContain('INSERT INTO manual_fixes');
    expect(batches[0][0].args[0]).toBe(JSON.stringify(['手沖咖啡', '單品咖啡', '義式咖啡', '冰滴咖啡', '英式點心', '精品咖啡', '舒適空間', '老闆親切']));
  });
  it('skips parts of the store name except common words', async () => {
    const { mergeStoreTags } = await import('../src/events');
    const { env } = storeEnv({ tags: ['布丁'] });
    // 店名 hytta kaffe：「Kaffe」是店名的一部分不收；「咖啡」是常見詞照收
    expect(await mergeStoreTags(env, 'link-A.taipai', '台北市大安區敦化南路二段331巷8號', ['Kaffe', 'hytta', '咖啡', '雜貨'], NOW)).toEqual(['咖啡', '雜貨']);
  });
  it('changes nothing when every tag is already there, the store is full, or it is gone', async () => {
    const { mergeStoreTags } = await import('../src/events');
    const same = storeEnv({ tags: ['咖啡', '甜點'] });
    expect(await mergeStoreTags(same.env, 'link-A.taipai', '台北市大安區敦化南路二段331巷8號', ['咖啡'], NOW)).toEqual([]);
    const full = storeEnv({ tags: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'] });
    expect(await mergeStoreTags(full.env, 'link-A.taipai', '台北市大安區敦化南路二段331巷8號', ['貓咪'], NOW)).toEqual([]);
    expect(await mergeStoreTags(same.env, 'link-A.taipai', '別的地點', ['貓咪'], NOW)).toEqual([]);
    expect([...same.batches, ...full.batches]).toEqual([]);
  });
});

/** 回報的人按「補充到這家店」：判成台派、讀出來的店家就是雷達上的這一家才收 */
describe('補充到這家店（/api/reports/support）', () => {
  const postId = 'link-DgpAbCdEfGh.taipai';
  const permalink = 'https://www.threads.com/@someone/post/DgpAbCdEfGh';
  const item = { group: 0, reason: 'planned', plan: { kind: 'store', title: '武喵咖啡 Wumeow', item: null, start_at: 0, end_at: 1, place_text: '台北市大同區迪化街一段14巷37號', place_query: null, lat: 25.06, lng: 121.51, confidence: 0.9, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, weekdays: null, extra: '{"type":"cafe","tags":["貓咪","老宅"]}' } };
  const setup = (plan: Record<string, unknown>, module = 'taipai') => {
    const post = { id: postId, module, confirm_state: 'pending', confirm_plan: JSON.stringify({ items: [item], v: 'x', ...plan }), permalink, username: 'someone', posted_at: NOW - 60, source: 'link', text: '武喵咖啡超挺台灣' };
    const writes: Array<{ q: string; args: unknown[] }> = [];
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      bind: (...a: unknown[]) => stmt(q, a),
      first: async () =>
        /FROM settings/.test(q)
          ? { value: 'salt' }
          : /^SELECT e\.id, e\.post_id, e\.kind/.test(q)
            ? { id: 2218, post_id: 'prof-wumeowcafe.taipai', kind: 'store', title: '武喵咖啡', place_text: '台北市大同區迪化街一段14巷37號', module: 'taipai' }
            : /FROM posts WHERE id/.test(q)
              ? post
              : null,
      all: async () => (/FROM events e JOIN posts p/.test(q) && q.includes("e.kind = 'store'") ? { results: [{ id: 2218, title: '武喵咖啡', lat: 25.06, lng: 121.51, username: 'wumeowcafe' }] } : { results: [] }),
      run: async () => (writes.push({ q, args }), { meta: { changes: 1 } }),
    });
    const env = { DB: { prepare: (q: string) => stmt(q.trim()), batch: async (l: unknown[]) => l.map(() => ({ meta: { changes: 1 } })) }, REPORTS_ENABLED: 'current,taipai,books' } as never;
    return { env, writes };
  };

  it('adds a post judged taipai to the store it duplicates', async () => {
    const { supportStore } = await import('../src/reports');
    const { sha1Hex } = await import('../src/sources/text');
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    const { env, writes } = setup({ early: null, taipaiWord: '飄帶' });
    const r = await supportStore(env, { postId, token, eventId: 2218 }, 'ip', NOW, 'dev', false);
    expect(r).toMatchObject({ ok: true, status: 'pending', eventId: 2218, storeTitle: '武喵咖啡' });
    const ins = writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'));
    expect(ins?.args.slice(4, 9)).toEqual([postId, permalink, 'someone', '武喵咖啡超挺台灣', '飄帶']);
    // 這則讀到的這家店的標籤記下來，通過時補到店家上
    expect(ins?.args[15]).toBe('["貓咪","老宅"]');
  });

  /** 2026-12-14 使用者說補上去前讓 user 有機會拿掉不適合的 */
  it('keeps only the tags the reporter left, and cannot add others', async () => {
    const { supportStore, keepChosenTags } = await import('../src/reports');
    const { sha1Hex } = await import('../src/sources/text');
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    const { env, writes } = setup({ early: null, taipaiWord: '飄帶' });
    await supportStore(env, { postId, token, eventId: 2218, tags: ['#老宅', '亂加的'] }, 'ip', NOW, 'dev', false);
    expect(writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'))?.args[15]).toBe('["老宅"]');
    expect(keepChosenTags(['貓咪', '老宅'], [])).toEqual([]);
    expect(keepChosenTags(['貓咪', '老宅'], undefined)).toEqual(['貓咪', '老宅']);
    expect(keepChosenTags(['貓咪', '老宅'], 'x')).toEqual(['貓咪', '老宅']);
  });

  /** 2026-12-16 使用者說如果有店家重複判斷出來，也是提供加入台派分數 */
  it('also takes posts the AI was unsure about, with its reason for the admin', async () => {
    const { supportStore } = await import('../src/reports');
    const { sha1Hex } = await import('../src/sources/text');
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    const a = setup({ early: 'not_taipai', note: '只介紹餐點' });
    expect(await supportStore(a.env, { postId, token, eventId: 2218 }, 'ip', NOW, 'dev', false)).toMatchObject({ status: 'pending', storeTitle: '武喵咖啡' });
    const ins = a.writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'));
    expect([ins?.args[8], ins?.args[10], ins?.args[16]]).toEqual([null, 'pending', '只介紹餐點']);
    // 判成台派的是 null
    const b = setup({ early: null, taipaiWord: '飄帶' });
    await supportStore(b.env, { postId, token, eventId: 2218 }, 'ip', NOW, 'dev', true);
    expect(b.writes.find((w) => w.q.startsWith('INSERT INTO taipai_supports'))?.args[16]).toBeNull();
    // 讀不出店家的（不是店家、判讀失敗）不收
    await expect(supportStore(setup({ early: 'not_event' }).env, { postId, token, eventId: 2218 }, 'ip', NOW, 'dev', false)).rejects.toThrow('讀不出店家');
  });

  it('refuses other stores, other radars and wrong tokens', async () => {
    const { supportStore } = await import('../src/reports');
    const { sha1Hex } = await import('../src/sources/text');
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    await expect(supportStore(setup({ early: null }).env, { postId, token, eventId: 99 }, 'ip', NOW, 'dev', false)).rejects.toThrow('不是這一家');
    await expect(supportStore(setup({ early: null }, 'books').env, { postId, token, eventId: 2218 }, 'ip', NOW, 'dev', false)).rejects.toThrow('只有台派雷達');
    await expect(supportStore(setup({ early: null }).env, { postId, token: 'nope', eventId: 2218 }, 'ip', NOW, 'dev', false)).rejects.toThrow('確認代碼不對');
  });
});
