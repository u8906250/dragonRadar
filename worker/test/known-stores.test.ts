import { describe, expect, it } from 'vitest';
import { markKnownStores } from '../src/reports';
import { oneTypoApart, sameStoreName, type PlanItem } from '../src/events';

/** 假的 D1：雷達上同一個雷達、附近的店家（findSameStore 的查詢）；reporting 是回報的那則貼文（標的帳號） */
function envWith(
  onRadar: Array<{ id: number; title: string; lat?: number; lng?: number; username?: string | null }>,
  reporting: { text: string; username: string | null } | null = null,
): { env: never; asked: unknown[][] } {
  const asked: unknown[][] = [];
  const stmt = (q: string) => ({
    bind: (...b: unknown[]) => ({
      async all() {
        if (/FROM events e JOIN posts p/.test(q) && q.includes("e.kind = 'store'")) {
          asked.push(b);
          return { results: onRadar };
        }
        return { results: [] };
      },
      async first() {
        return /FROM posts WHERE id/.test(q) ? reporting : null;
      },
    }),
  });
  return { env: { DB: { prepare: stmt } } as never, asked };
}

const store = (title: string, o: Partial<NonNullable<PlanItem['plan']>> = {}): PlanItem => ({
  group: 0,
  reason: 'planned',
  plan: { kind: 'store', title, item: null, start_at: 0, end_at: 1, place_text: '台北市大同區迪化街一段14巷37號', place_query: null, lat: 25.06, lng: 121.51, confidence: 0.9, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, weekdays: null, extra: '{"type":"cafe"}', ...o } as NonNullable<PlanItem['plan']>,
});
const post = { id: 'prof-wumeowcafe.taipai', module: 'taipai' };

describe('判讀完就比對雷達上有沒有同一家（2026-12-10）', () => {
  it('marks a store already on the same radar as a duplicate of it', async () => {
    const { env, asked } = envWith([{ id: 2218, title: '武喵咖啡' }]);
    const [it] = await markKnownStores(env, post, [store('武喵咖啡 Wumeow Cafe')]);
    expect(it).toMatchObject({ plan: null, reason: 'duplicate_of_2218' });
    // 只比同一個雷達的、不算這則自己的
    expect(asked[0]).toContain('taipai');
    expect(asked[0]).toContain('prof-wumeowcafe.taipai');
  });
  it('keeps other shops in the same building and stores not on the radar', async () => {
    const { env } = envWith([{ id: 9, title: '隔壁書店' }]);
    const items = [store('武喵咖啡'), store('新開的店')];
    expect(await markKnownStores(env, post, items)).toEqual(items);
  });
  it('does not check activities or plan stops', async () => {
    const { env, asked } = envWith([{ id: 2218, title: '武喵咖啡' }]);
    const items: PlanItem[] = [
      store('武喵咖啡', { kind: 'activity' }),
      store('武喵咖啡', { extra: '{"type":"cafe","plan":{"title":"大稻埕一日遊","n":2}}' }),
      { group: 1, plan: null, reason: 'no_place' },
    ];
    expect(await markKnownStores(env, post, items)).toEqual(items);
    expect(asked).toEqual([]);
  });
});

/** 2026-12-14 使用者說 Miss Mini 判讀時沒發現重複：貼文把「Miss Mimi」打成「Miss Mini」，有標店家的帳號 */
describe('附近店名對不上的', () => {
  const at = { lat: 22.66889, lng: 120.29983 };
  const mimi = { id: 2527, title: 'Miss Mimi', lat: 22.668894, lng: 120.2998528, username: 'miss.mimi2.0' };
  const text = '最後決定到Miss Mini @miss.mimi2.0\n在店裡內用看這面壯觀的飄帶牆';
  const other = { id: 'link-Dg4f3PzERN4.taipai', module: 'taipai' };
  it('matches the store whose own account the post tags', async () => {
    const { env } = envWith([{ id: 1, title: '隔壁早餐店', ...at, username: 'x' }, { ...mimi, lat: 22.6698, title: 'Mimi 早午餐' }], { text, username: 'lllleanllll' });
    expect((await markKnownStores(env, other, [store('Miss Mini', at)]))[0]).toMatchObject({ plan: null, reason: 'duplicate_of_2527' });
  });
  it('matches a one-letter typo at almost the same spot', async () => {
    const { env } = envWith([mimi], { text: '最後決定到Miss Mini', username: 'someone' });
    expect((await markKnownStores(env, other, [store('Miss Mini', at)]))[0]).toMatchObject({ reason: 'duplicate_of_2527' });
  });
  it('does not guess: typos further away, short names, two stores of the same account, emails', async () => {
    const far = envWith([{ ...mimi, lat: 22.6698 }], { text: 'Miss Mini', username: 'someone' });
    expect((await markKnownStores(far.env, other, [store('Miss Mini', at)]))[0].plan).not.toBeNull();
    const short = envWith([{ id: 3, title: '老王麵店', ...at }], { text: '老張麵店', username: 'someone' });
    expect((await markKnownStores(short.env, other, [store('老張麵店', at)]))[0].plan).not.toBeNull();
    const two = envWith([{ ...mimi, title: '分店一號' }, { ...mimi, id: 2528, title: '分店二號' }], { text, username: 'someone' });
    expect((await markKnownStores(two.env, other, [store('新店', at)]))[0].plan).not.toBeNull();
    const mail = envWith([{ ...mimi, title: '別的店名', username: 'gmail.com' }], { text: '寫信到 abc@gmail.com', username: 'someone' });
    expect((await markKnownStores(mail.env, other, [store('新店', at)]))[0].plan).not.toBeNull();
  });
  it('counts one added, missing or changed letter only on names of 6 or more', () => {
    expect(oneTypoApart('missmini', 'missmimi')).toBe(true);
    expect(oneTypoApart('missmimi', 'missmimii')).toBe(true);
    expect(oneTypoApart('武喵咖啡廳本店', '武喵咖啡本店')).toBe(true);
    expect(oneTypoApart('missmimi', 'missmimi')).toBe(false);
    expect(oneTypoApart('missmini', 'mossmimi')).toBe(false);
    expect(oneTypoApart('老王麵店', '老張麵店')).toBe(false);
  });
});

/** 2026-12-14 使用者說 @obshui 寫 hytta kaffe 的貼文判讀之後沒辦法立刻判斷重複：貼文沒寫地址，沒有位置就不會比 */
describe('沒有位置的店家只比店名', () => {
  const other = { id: 'link-Dg4vNqKEneM.taipai', module: 'taipai' };
  it('finds the one store with the same name on the radar', async () => {
    const { env, asked } = envWith([{ id: 2456, title: 'hytta kaffe' }, { id: 9, title: '慢工咖啡' }]);
    const [a, b] = await markKnownStores(env, other, [store('hytta kaffe 咖啡', { lat: null, lng: null }), store('Hytta Kaffe', { approx_area: '大安區' })]);
    expect(a).toMatchObject({ plan: null, reason: 'duplicate_of_2456' });
    expect(b).toMatchObject({ plan: null, reason: 'duplicate_of_2456' });
    expect(asked[0]).toEqual(['link-Dg4vNqKEneM.taipai', 'taipai']);
  });
  it('does not guess when several stores share the name, or the name is too short', async () => {
    const { env } = envWith([{ id: 1, title: '慢工咖啡 師大店' }, { id: 2, title: '慢工咖啡 公館店' }, { id: 3, title: '小店' }]);
    const items = [store('慢工咖啡', { lat: null, lng: null }), store('小店咖啡', { lat: null, lng: null })];
    expect(await markKnownStores(env, other, items)).toEqual(items);
  });
  it('does not compare civic issue titles by name only', async () => {
    const { env, asked } = envWith([{ id: 1, title: '民生東路三段人行道坑洞' }]);
    const items = [store('人行道坑洞', { lat: null, lng: null })];
    expect(await markKnownStores(env, { id: 'link-X.party', module: 'party' }, items)).toEqual(items);
    expect(asked).toEqual([]);
  });
  it('compares names without spaces, case and punctuation', () => {
    expect(sameStoreName('hytta kaffe 咖啡', 'Hytta-Kaffe')).toBe(true);
    expect(sameStoreName('臺北小店', '台北小店')).toBe(true);
    expect(sameStoreName('咖啡', '咖啡')).toBe(true);
    // 短的那個不到 4 個字：只有一樣才算
    expect(sameStoreName('貓咖啡', '黑貓咖啡')).toBe(false);
    expect(sameStoreName('', '')).toBe(false);
  });
});
