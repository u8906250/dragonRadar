import { describe, expect, it } from 'vitest';
import { elsewhere, markKnownStores } from '../src/reports';
import { alikeNearby, insertPlanned, oneTypoApart, sameBranch, sameStoreName, type PlanItem } from '../src/events';

/** 假的 D1：雷達上同一個雷達的店家（沒寫位置的跟 store() 同一個地方）；reporting 是回報的那則貼文（標的帳號） */
function envWith(
  onRadar: Array<{ id: number; title: string; lat?: number; lng?: number; username?: string | null }>,
  reporting: { text?: string; username?: string | null; module?: string } | null = null,
): { env: never; asked: unknown[][] } {
  const asked: unknown[][] = [];
  const stmt = (q: string) => ({
    bind: (...b: unknown[]) => ({
      async all() {
        if (/FROM events e JOIN posts p/.test(q) && q.includes("e.kind = 'store'")) {
          asked.push(b);
          // 給了範圍的（台派以外的雷達只找附近的）照範圍
          const all = onRadar.map((r) => ({ lat: 25.06, lng: 121.51, username: null, ...r }));
          const [, , s, n, w, e] = b as number[];
          return { results: q.includes('BETWEEN') ? all.filter((r) => r.lat >= s && r.lat <= n && r.lng >= w && r.lng <= e) : all };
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

/** 2026-12-16 使用者說台派雷達店名一樣應該可以直接判斷重複、150 公尺可以再拉大一點 */
describe('台派雷達店名一樣就是重複', () => {
  const other = { id: 'link-DgSameName01.taipai', module: 'taipai' };
  const near = { lat: 25.06, lng: 121.51 };
  const at = (m: number) => ({ lat: 25.06 + m / 111000, lng: 121.51 });
  const one = async (radar: Parameters<typeof envWith>[0], it: PlanItem, p = other) => (await markKnownStores(envWith(radar).env, p, [it]))[0];

  it('matches the same name however far away, and the nearest of several', async () => {
    expect(await one([{ id: 2011, title: '失戀排行榜', ...at(3000) }], store('失戀 排行榜'))).toMatchObject({ plan: null, reason: 'duplicate_of_2011' });
    expect(await one([{ id: 1, title: '失戀排行榜', ...at(9000) }, { id: 2, title: '失戀排行榜', ...at(3000) }], store('失戀排行榜'))).toMatchObject({ reason: 'duplicate_of_2' });
  });
  it('keeps branches: one name containing the other counts only within about 500 m', async () => {
    expect((await one([{ id: 2377, title: '索菲烤布蕾', ...at(2000) }], store('索菲烤布蕾－景美店'))).plan).not.toBeNull();
    expect((await one([{ id: 2377, title: '索菲烤布蕾', ...at(600) }], store('索菲烤布蕾 法式甜點'))).plan).not.toBeNull();
    expect(await one([{ id: 2377, title: '索菲烤布蕾', ...at(400) }], store('索菲烤布蕾 法式甜點'))).toMatchObject({ reason: 'duplicate_of_2377' });
    // 超過 150 m 的，短的那個不到 4 個字不算（「CUP」「厝邊」）
    expect((await one([{ id: 3, title: '厝邊', ...at(400) }], store('厝邊咖啡'))).plan).not.toBeNull();
    expect(await one([{ id: 3, title: '厝邊', ...at(100) }], store('厝邊咖啡'))).toMatchObject({ reason: 'duplicate_of_3' });
  });
  it('does not widen the same-account match: one person reports many shops nearby', async () => {
    const { env } = envWith([{ id: 2505, title: '豆莢', ...at(250), username: 'sampras9900' }], { text: '麻麵控', username: 'sampras9900' });
    expect((await markKnownStores(env, other, [store('麻麵控')]))[0].plan).not.toBeNull();
  });
  it('prefers the exact name when there is no place, even if branches are on the radar', async () => {
    const radar = [{ id: 2379, title: '索菲烤布蕾－景美店' }, { id: 2377, title: '索菲烤布蕾' }];
    expect(await one(radar, store('索菲烤布蕾', { lat: null, lng: null }))).toMatchObject({ reason: 'duplicate_of_2377' });
    // 貼文完全沒寫地點（no_place）
    expect(await one(radar, { group: 0, plan: null, reason: 'no_place', storeTitle: '索菲烤布蕾' })).toMatchObject({ plan: null, reason: 'duplicate_of_2377' });
    expect(await one(radar, { group: 0, plan: null, reason: 'no_place', storeTitle: '沒有的店' })).toMatchObject({ reason: 'no_place' });
  });
  it('leaves the other radars at 150 m', async () => {
    const books = { id: 'link-DgSameName01.books', module: 'books' };
    expect((await one([{ id: 5, title: '有冊店', ...at(3000) }], store('有冊店'), books)).plan).not.toBeNull();
    expect((await one([{ id: 5, title: '小小書房', ...at(400) }], store('小小書房 永和'), books)).plan).not.toBeNull();
    expect(await one([{ id: 5, title: '小小書房', ...at(100) }], store('小小書房 永和'), books)).toMatchObject({ reason: 'duplicate_of_5' });
    expect(await one([{ id: 5, title: '有冊店' }], { group: 0, plan: null, reason: 'no_place', storeTitle: '有冊店' }, books)).toMatchObject({ reason: 'no_place' });
  });
  it('checks again when the store is written to the radar (two reports waiting for review)', async () => {
    const now = 0;
    const radar = [{ id: 2011, title: '失戀排行榜', ...at(3000) }];
    const put = (o: Parameters<typeof store>[1], module = 'taipai') => insertPlanned(envWith(radar, { module, text: '', username: null }).env, 'link-X', { ...store('失戀排行榜', o).plan!, end_at: 1 }, now);
    expect(await put({})).toEqual({ event: null, reason: 'duplicate_of_2011' });
    expect(await put({ approx_area: '大安區' })).toEqual({ event: null, reason: 'duplicate_of_2011' });
    expect(await put({ lat: null, lng: null })).toEqual({ event: null, reason: 'duplicate_of_2011' });
    expect((await put({}, 'books')).reason).not.toContain('duplicate');
    // 景點規劃那種一站一站的不比
    expect((await put({ approx_area: '大安區', extra: '{"plan":{"title":"一日遊","n":1}}' })).reason).not.toContain('duplicate');
  });
  it('tells the web when the store on the radar is somewhere else', () => {
    const plan = { items: [store('失戀排行榜')] };
    const marked: PlanItem[] = [{ ...plan.items[0], plan: null, reason: 'duplicate_of_2011' }];
    expect(elsewhere(plan, marked, [{ id: 2011, ...at(3000) }])).toEqual({ elsewhere: true });
    expect(elsewhere(plan, marked, [{ id: 2011, ...near }])).toEqual({});
    expect(elsewhere({ items: [store('失戀排行榜', { lat: null, lng: null })] }, marked, [{ id: 2011, ...at(3000) }])).toEqual({});
    expect(elsewhere(plan, plan.items, [{ id: 2011, ...at(3000) }])).toEqual({});
  });
});

/** 2026-12-25 使用者說牛下來沒有判讀出重複：雷達上是「牛下來牛滷飯店 寧夏店」，貼文只寫「牛下來」 */
describe('台派雷達的簡稱、分店', () => {
  const other = { id: 'link-DhBeef00001.taipai', module: 'taipai' };
  const beef = { id: 2757, title: '牛下來牛滷飯店 寧夏店', lat: 25.0574111, lng: 121.5172258 };
  const at = (m: number) => ({ lat: beef.lat + m / 111000, lng: beef.lng });
  const nowhere = { lat: null, lng: null };
  const dup = async (title: string, o: Parameters<typeof store>[1], radar: Parameters<typeof envWith>[0] = [beef], p = other) => (await markKnownStores(envWith(radar).env, p, [store(title, o)]))[0].reason;

  it('finds the store by its short name, with no place, an area only or a rough spot nearby', async () => {
    for (const title of ['牛下來', '牛下來 寧夏店', '牛下來寧夏店', '牛下來（寧夏店）', '牛下來 牛滷飯', '牛下來牛滷飯 寧夏店']) {
      expect([title, await dup(title, nowhere)]).toEqual([title, 'duplicate_of_2757']);
      expect([title, await dup(title, { approx_area: '大同區' })]).toEqual([title, 'duplicate_of_2757']);
      expect([title, await dup(title, at(20))]).toEqual([title, 'duplicate_of_2757']);
      expect([title, await dup(title, at(400))]).toEqual([title, 'duplicate_of_2757']);
    }
    expect((await markKnownStores(envWith([beef]).env, other, [{ group: 0, plan: null, reason: 'no_place', storeTitle: '牛下來' }]))[0].reason).toBe('duplicate_of_2757');
  });
  it('keeps other branches and other shops', async () => {
    for (const [title, o] of [
      ['牛下來', at(3000)],
      ['牛下來 士林店', at(3000)],
      ['牛下來 士林店', nowhere],
      ['牛下', nowhere],
      ['寧夏店', nowhere],
      ['下來牛', at(400)],
      ['好牛 寧夏店', at(400)],
    ] as const)
      expect([title, await dup(title, o)]).toEqual([title, 'planned']);
    // 兩家分店都在雷達上，只寫簡稱分不出是哪一家
    expect(await dup('牛下來', nowhere, [beef, { id: 9, title: '牛下來 士林店' }])).toBe('planned');
    expect(sameBranch('CUP 信義店', 'CUPCAKE 信義店')).toBe(false);
    expect(sameBranch('小茶 總店', '小茶圈 總店')).toBe(false);
  });
  it('does not loosen the other radars', async () => {
    expect(await dup('大稻埕', nowhere, [{ id: 1, title: '大稻埕戲苑' }], { id: 'link-X.sights', module: 'sights' })).toBe('planned');
  });
  it('looks at the place and the name together: nearby, part of the name is enough', async () => {
    // 不同的寫法：在附近就是同一家，離遠了、沒有位置就不猜
    for (const title of ['牛下來 Niu Xia Lai', '牛下來滷肉飯', '牛下來台式滷飯（台派）']) {
      expect([title, await dup(title, at(100))]).toEqual([title, 'duplicate_of_2757']);
      expect([title, await dup(title, at(400))]).toEqual([title, 'duplicate_of_2757']);
      expect([title, await dup(title, at(3000))]).toEqual([title, 'planned']);
    }
    expect(alikeNearby('杏源咖啡', '杏源珈琲Sing yuan coffee', 0.001)).toBe(true);
    expect(alikeNearby('OA咖啡', 'OA STUDIO & CAFE', 0.001)).toBe(true);
    expect(alikeNearby('杏源咖啡', '杏源珈琲Sing yuan coffee', 0.004)).toBe(false);
    expect(alikeNearby('叄拾捌號咖啡店', '參拾捌號咖啡', 0)).toBe(true);
    expect(alikeNearby('叄拾捌號咖啡店', '參拾捌號咖啡', 0.001)).toBe(false);
  });
  it('does not mix up neighbours that only share common words or the name of the area', () => {
    for (const [a, b] of [
      ['萩眠咖啡', '小莊園咖啡'],
      ['前衛光學有限公司', '明亮眼鏡有限公司'],
      ['MAQ（已包場）', '小Ｋ咖啡b&b (已包場）'],
      ['大稻埕咖啡', '大稻埕茶行'],
      ['迪化街二手書店', '迪化街選物'],
      ['台北好書店', '台北花藝'],
      ['boven 雜誌圖書館', 'boven cafe'],
      ['瞳咖啡 See You Coffee', '爐鍋咖啡'],
      ['咖啡', '咖啡店'],
    ])
      expect([a, b, alikeNearby(a, b, 0)]).toEqual([a, b, false]);
  });
});
