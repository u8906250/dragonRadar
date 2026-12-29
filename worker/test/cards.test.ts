import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import cardsSql from '../migrations/0043_card_claims.sql?raw';
import rewardsSql from '../migrations/0046_report_rewards.sql?raw';
import wishesSql from '../migrations/0048_wishes.sql?raw';
import sticksSql from '../migrations/0077_jerky_sticks.sql?raw';
import walksSql from '../migrations/0089_dog_walks.sql?raw';
import { buyItem, cleanCode, coinsForNew, creditReport, uncreditReport, feedDog, CREDITS_PER_DAY, makeCode, myCards, parseBuy, parseClaim, parsePick, parseTeleport, REPORTS_PER_JERKY, SHOP, spendTaxi, spendTeleport, taipeiDayStart, TELEPORT_COST, walkDog, WALKS_FOR_LEASH } from '../src/cards';
import type { Env } from '../src/env';

describe('parseClaim', () => {
  it('takes a known card and one of its places', () => {
    expect(parseClaim({ card: 'xiaofa', place: '碑林' })).toEqual({ card: 'xiaofa', place: '碑林' });
    // 不認得的地點寫「中山公園」
    expect(parseClaim({ card: 'xiaofa', place: '我家' })).toEqual({ card: 'xiaofa', place: '中山公園' });
    expect(parseClaim({ card: 'xiaofa' })).toEqual({ card: 'xiaofa', place: '中山公園' });
  });
  it('refuses unknown cards', () => {
    expect(parseClaim({ card: 'toString' })).toBe('沒有這張卡');
    expect(parseClaim({ card: 'lucky' })).toBe('沒有這張卡');
    // 肉乾卡要回報累計才拿得到，不能直接拿
    expect(parseClaim({ card: 'jerky', place: '回報' })).toBe('這張卡要照規則拿，不能直接拿');
    // 你的市長：瀏覽器判斷看完、點完才領，地點只有洋流總部
    expect(parseClaim({ card: 'mayor', place: '洋流總部' })).toEqual({ card: 'mayor', place: '洋流總部' });
    expect(parseClaim({ card: 'mayor' })).toEqual({ card: 'mayor', place: '洋流總部' });
    // 登上 101 頂端也是瀏覽器判斷的；滅鼠行動過關由伺服器給，不能直接拿
    expect(parseClaim({ card: 'tower101' })).toEqual({ card: 'tower101', place: '台北 101 頂端' });
    expect(parseClaim({ card: 'rat' })).toBe('這張卡要照規則拿，不能直接拿');
    // 牽繩卡要帶小法出門 5 次
    expect(parseClaim({ card: 'leash' })).toBe('這張卡要照規則拿，不能直接拿');
    expect(parseClaim(null)).toBe('沒有這張卡');
  });
});

describe('transfer codes', () => {
  it('makes 8 easy-to-read characters, split in two', () => {
    const code = makeCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(makeCode(() => new Uint8Array([0, 1, 2, 3, 31, 32, 255, 8]))).toBe('ABCD-9A9J');
    expect(new Set(Array.from({ length: 50 }, () => makeCode())).size).toBe(50);
  });
  it('cleans what people type', () => {
    expect(cleanCode('kx7p-4m2q')).toBe('KX7P4M2Q');
    expect(cleanCode(' KX7P 4M2Q ')).toBe('KX7P4M2Q');
    expect(cleanCode('KX7P4M2Q')).toBe('KX7P4M2Q');
    // 0、O、1、I 不會出現在引繼碼裡；太短、太長、不是字串的不要
    expect(cleanCode('KX7P-4M2O')).toBeNull();
    expect(cleanCode('KX7P-4M21')).toBeNull();
    expect(cleanCode('KX7P-4M2')).toBeNull();
    expect(cleanCode('KX7P-4M2QQ')).toBeNull();
    expect(cleanCode(12345678)).toBeNull();
  });
});

describe('回報累計（古錐媽的肉乾）', () => {
  it('gives the card and a 順幣 every 5 reports, at most 20 a day', () => {
    expect(REPORTS_PER_JERKY).toBe(5);
    expect(CREDITS_PER_DAY).toBe(20);
  });
  it('counts a day in Taiwan time (00:00 +08:00)', () => {
    // 2026-11-03 23:59:59 和 2026-11-04 00:00:00（台灣時間）
    const late = Date.UTC(2026, 10, 3, 15, 59, 59) / 1000;
    const next = late + 1;
    expect(taipeiDayStart(late)).toBe(Date.UTC(2026, 10, 2, 16) / 1000);
    expect(taipeiDayStart(next)).toBe(next);
    expect(taipeiDayStart(next + 3600)).toBe(next);
  });
});

describe('選獎勵（肉乾或順幣）', () => {
  it('takes jerky or a 順幣 only', () => {
    expect(parsePick({ item: 'jerky' })).toBe('jerky');
    expect(parsePick({ item: 'coin' })).toBe('coin');
    expect(parsePick({ item: 'pick' })).toBe('只能選古錐媽的肉乾或順幣');
    expect(parsePick({})).toBe('只能選古錐媽的肉乾或順幣');
    expect(parsePick(null)).toBe('只能選古錐媽的肉乾或順幣');
  });
});

describe('瞬間移動（花五枚順幣）', () => {
  it('goes to 汪星, 地球 or Kepler-22b only', () => {
    expect(TELEPORT_COST).toBe(5);
    expect(parseTeleport({ to: 'woof' })).toBe('woof');
    expect(parseTeleport({ to: 'earth' })).toBe('earth');
    expect(parseTeleport({ to: 'kepler22b' })).toBe('kepler22b');
    expect(parseTeleport({ to: 'moon' })).toBe('不能瞬間移動到那裡');
    expect(parseTeleport({ to: 'toString' })).toBe('不能瞬間移動到那裡');
    expect(parseTeleport(null)).toBe('不能瞬間移動到那裡');
  });
  /** 假的 D1：記下送出的 SQL；UPDATE 改到幾筆照 changes */
  const fakeDb = (changes: number) => {
    const sql: Array<{ q: string; binds: unknown[] }> = [];
    const stmt = (q: string) => ({
      bind: (...binds: unknown[]) => ({
        run: async () => (sql.push({ q, binds }), { meta: { changes } }),
        all: async () => ({ results: [] }),
      }),
    });
    return { sql, env: { DB: { prepare: stmt, batch: async () => [{ results: [] }, { results: [{ item: 'coin', count: 2 }] }] } } as never };
  };
  it('spends five coins and says where to', async () => {
    const db = fakeDb(1);
    const r = await spendTeleport(db.env, 'dev', { to: 'woof', cost: 5 }, 100);
    expect(r.to).toBe('woof');
    expect(r.items).toEqual([{ item: 'coin', count: 2 }]);
    // 不夠五枚一枚都不扣
    expect(db.sql[0].q).toMatch(/ORDER BY id LIMIT \?\).*COUNT\(\*\).*>= \?$/);
    expect(db.sql[0].binds).toEqual([100, 'teleport:woof', 'dev', 5, 'dev', 5]);
  });
  it('改價錢之前就開著的網頁（畫面寫 1 枚）：不扣，請他重新整理', async () => {
    for (const body of [{ to: 'woof' }, { to: 'woof', cost: 1 }]) {
      const db = fakeDb(5);
      await expect(spendTeleport(db.env, 'dev', body, 100)).rejects.toThrow('重新整理');
      expect(db.sql).toEqual([]);
    }
  });
  it('refuses without coins, a device or a known place', async () => {
    await expect(spendTeleport(fakeDb(0).env, 'dev', { to: 'woof', cost: 5 }, 100)).rejects.toThrow('順幣不夠');
    await expect(spendTeleport(fakeDb(1).env, null, { to: 'woof' }, 100)).rejects.toThrow('裝置代碼');
    await expect(spendTeleport(fakeDb(1).env, 'dev', { to: 'mars' }, 100)).rejects.toThrow('不能瞬間移動');
  });
});

describe('地球的 3D 叫車（一枚順幣）', () => {
  const db = (changes: number) => {
    const sql: Array<{ q: string; binds: unknown[] }> = [];
    const prepare = (q: string) => ({ bind: (...binds: unknown[]) => ({ run: async () => (sql.push({ q, binds }), { meta: { changes } }), all: async () => ({ results: [] }) }) });
    return { sql, env: { DB: { prepare, batch: async () => [{ results: [] }, { results: [{ item: 'coin', count: 2 }] }] } } as never };
  };
  it('扣一枚、回傳剩下的；順幣不夠、沒有裝置代碼不行', async () => {
    const d = db(1);
    expect((await spendTaxi(d.env, 'dev', 100)).items).toEqual([{ item: 'coin', count: 2 }]);
    expect(d.sql[0].q).toContain("used_for = 'taxi:earth'");
    expect(d.sql[0].q).toContain("item = 'coin' AND used_at IS NULL ORDER BY id LIMIT 1");
    expect(d.sql[0].binds).toEqual([100, 'dev']);
    await expect(spendTaxi(db(0).env, 'dev', 100)).rejects.toThrow('順幣不夠');
    await expect(spendTaxi(db(1).env, null, 100)).rejects.toThrow('裝置代碼');
  });
});

describe('用順幣買雞肉乾（一包 5 枚）', () => {
  it('sells jerky only', () => {
    expect(SHOP.jerky).toBe(5);
    expect(parseBuy({ item: 'jerky' })).toBe('jerky');
    expect(parseBuy({ item: 'coin' })).toBeNull();
    expect(parseBuy({ item: 'toString' })).toBeNull();
    expect(parseBuy(null)).toBeNull();
  });
  it('refuses without a device or an unknown item', async () => {
    await expect(buyItem({} as never, null, { item: 'jerky' }, 100)).rejects.toThrow('裝置代碼');
    await expect(buyItem({} as never, 'dev', { item: 'coin' }, 100)).rejects.toThrow('沒有賣');
  });
});

describe('順幣：補充貼文、買雞肉乾（真的 SQL）', () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
  let env: Env;
  beforeAll(async () => {
    const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
    for (const sql of [cardsSql, rewardsSql, wishesSql, sticksSql, walksSql]) for (const s of sql.replace(/^--.*$/gm, '').split(';')) if (s.trim()) await DB.prepare(s.trim()).run();
    env = { DB } as Env;
  }, 30_000);
  afterAll(() => mf.dispose());
  const NOW = 1797500000;
  const have = async (d: string): Promise<Record<string, number>> => Object.fromEntries((await myCards(env, d)).items.map((i) => [i.item, i.count]));

  it('gives one coin per post, however many stores it is added to', async () => {
    expect((await creditReport(env, 'A', 'link-1.taipai', NOW))?.items).toEqual([{ item: 'coin', count: 1 }]);
    expect((await creditReport(env, 'A', 'link-1.taipai', NOW))?.items).toEqual([]);
    expect(await have('A')).toEqual({ coin: 1 });
  });
  it('活動雷達的新活動、台派雷達的新店家一則 5 枚，其他雷達、補充貼文 1 枚（2026-12-22 使用者說的）', async () => {
    expect(['current', 'taipai', 'books', 'food', 'sights', 'dog', 'party'].map(coinsForNew)).toEqual([5, 5, 1, 1, 1, 1, 1]);
    expect((await creditReport(env, 'E', 'e-1', NOW, coinsForNew('current')))?.items).toEqual([{ item: 'coin', count: 5 }]);
    expect((await creditReport(env, 'E', 'e-1', NOW, 5))?.items).toEqual([]);
    expect((await creditReport(env, 'E', 'e-2.books', NOW, 1))?.items).toEqual([{ item: 'coin', count: 1 }]);
    expect(await have('E')).toEqual({ coin: 6 });
    // 刪掉再貼：回到同一個數字，最多補到 5 枚，不會一直拿
    await uncreditReport(env, 'e-2.books');
    expect((await creditReport(env, 'E', 'e-3', NOW, 5))?.items).toEqual([{ item: 'coin', count: 4 }]);
    await uncreditReport(env, 'e-3');
    expect((await creditReport(env, 'E', 'e-4', NOW, 5))?.items).toEqual([]);
    expect(await have('E')).toEqual({ coin: 10 });
  });
  it('sells a pack for 5 coins, and never twice for the same coins', async () => {
    await expect(buyItem(env, 'A', { item: 'jerky' }, NOW)).rejects.toThrow('順幣不夠');
    expect(await have('A')).toEqual({ coin: 1 });
    for (let i = 2; i <= 6; i++) await creditReport(env, 'A', `link-${i}`, NOW);
    const both = await Promise.allSettled([buyItem(env, 'A', { item: 'jerky' }, NOW), buyItem(env, 'A', { item: 'jerky' }, NOW)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    // 一包五根
    expect(await have('A')).toEqual({ coin: 1, jerky: 5 });
  });
  it('feeds one stick at a time to 小法, and none when the bag is empty', async () => {
    for (let left = 4; left >= 1; left--) expect((await feedDog(env, 'A', NOW)).items).toEqual([{ item: 'coin', count: 1 }, { item: 'jerky', count: left }]);
    // 吃到第五根，這一包才算用掉
    const open = await env.DB.prepare("SELECT eaten, used_at FROM item_grants WHERE device_id = 'A' AND item = 'jerky'").first<{ eaten: number; used_at: number | null }>();
    expect(open).toEqual({ eaten: 4, used_at: null });
    expect((await feedDog(env, 'A', NOW)).items).toEqual([{ item: 'coin', count: 1 }]);
    const done = await env.DB.prepare("SELECT eaten, used_at, used_for FROM item_grants WHERE device_id = 'A' AND item = 'jerky'").first();
    expect(done).toEqual({ eaten: 5, used_at: NOW, used_for: 'feed:xiaofa' });
    await expect(feedDog(env, 'A', NOW)).rejects.toThrow('沒有雞肉乾');
    await expect(feedDog(env, null, NOW)).rejects.toThrow('裝置代碼');
  });
  it('帶小法出門 5 次拿到牽繩和卡片：沒餵過的不算，拿到以後不再記，牽繩一直都在（2026-12-29 使用者說的）', async () => {
    expect(WALKS_FOR_LEASH).toBe(5);
    await expect(walkDog(env, null, NOW)).rejects.toThrow('裝置代碼');
    // 沒餵過雞肉乾：小法不會跟你出門
    expect(await walkDog(env, 'W', NOW)).toEqual({ walks: 0, need: 5, reward: { items: [] } });
    await creditReport(env, 'W', 'w-1', NOW, 5);
    await buyItem(env, 'W', { item: 'jerky' }, NOW);
    for (let n = 1; n <= 4; n++) {
      await feedDog(env, 'W', NOW);
      expect(await walkDog(env, 'W', NOW + n)).toEqual({ walks: n, need: 5, reward: { items: [] } });
      // 同一次多送的不算
      expect((await walkDog(env, 'W', NOW + n)).walks).toBe(n);
    }
    expect(await have('W')).toEqual({ jerky: 1 });
    await feedDog(env, 'W', NOW);
    const got = await walkDog(env, 'W', NOW + 5);
    expect(got).toEqual({ walks: 5, need: 5, reward: { card: { card: 'leash', place: '汪星', at: NOW + 5, serial: 1 }, items: [{ item: 'leash', count: 1 }] } });
    expect(await have('W')).toEqual({ leash: 1 });
    expect(await walkDog(env, 'W', NOW + 6)).toEqual({ walks: 5, need: 5, reward: { items: [] } });
    // 兩台都拿過、搬到一起的也只算一條
    await env.DB.prepare("INSERT INTO item_grants (device_id, item, reason, created_at) VALUES ('W', 'leash', 'walks:moved:9', 1)").run();
    expect(await have('W')).toEqual({ leash: 1 });
  });
  it('以前一次餵一整包的也算餵過', async () => {
    await env.DB.prepare("INSERT INTO item_grants (device_id, item, reason, created_at, used_at, used_for) VALUES ('O', 'jerky', 'old', 1, 2, 'feed:xiaofa')").run();
    expect((await walkDog(env, 'O', NOW)).walks).toBe(1);
    expect((await walkDog(env, 'O', NOW)).walks).toBe(1);
  });
});
