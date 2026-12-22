import { afterEach, describe, expect, it, vi } from 'vitest';

// 走失協尋只標到區：查區的中心點不真的連 Nominatim；重讀原貼文不真的連 Threads
vi.mock('../src/geocode', async (orig) => ({
  ...(await orig<typeof import('../src/geocode')>()),
  geocode: vi.fn(async (_env: unknown, q: string) => ({ lat: 25.0268, lng: 121.5435, displayName: q })),
  cityOfDistrict: vi.fn(async (_env: unknown, d: string) => (d === '大安區' ? '臺北市' : null)),
}));
const fetched = vi.hoisted(() => ({ text: '' }));
vi.mock('../src/sources/link', async (orig) => ({
  ...(await orig<typeof import('../src/sources/link')>()),
  fetchThreadsPost: vi.fn(async () => ({ status: 'ok', text: fetched.text, username: 'owner' })),
}));

import { PET_SPEC, PET_TYPES, normalizePets } from '../src/pets';
import { detectEnded, insertPlanned, moduleSpec, noticeArea, noticeExcerpt, planEdited, planNotices, type PlanItem, type PlannedEvent } from '../src/events';
import { placeFidelity, MODULE_TAGS, type ExtractedEvent } from '../src/extract';
import { isStoreTypeOf, storeTypeName, storeTypesOf } from '../src/stores';
import { STORE_TYPES } from '../src/taipai';
import { BOOK_TYPES } from '../src/books';
import { SIGHT_TYPES } from '../src/sights';
import { FOOD_SHOP_TYPES } from '../src/food';
import { CUSTOM_ICONS, setCustomTypes, TYPE_SCOPES } from '../src/customTypes';
import { editItemsOf, parseEditItems, PLAN_VERSION, recheckLinks } from '../src/reports';
import { isStoreModule } from '../src/modules';

const POST = `🐶 協尋！12/1 晚上在台北市大安區忠孝東路三段 268 巷走失
柴犬 公 3 歲，紅色項圈、有晶片
有消息請私訊或打 0912-345-678`;

const RAW = {
  is_event: true,
  reason: null,
  tags: ['寵物友善', '柴犬'],
  stores: [
    { name: '汪喵咖啡', type: 'cafe', hours: '週二至週日 11:00–20:00，週一公休', place_text: '師大路 100 號', place_query: '台北市大安區師大路100號', confidence: 0.9 },
    { name: '毛孩動物醫院', type: 'hospital', hours: null, place_text: '永康街', place_query: '毛孩動物醫院 永康街', confidence: 0.8 },
  ],
  events: [{ topic: '市集活動', title: '華山寵物市集', start_at: '2026-12-12T10:00:00+08:00', end_at: '2026-12-12T17:00:00+08:00', place_text: '華山文創園區', place_query: '台北市 華山文創園區', confidence: 0.9 }],
  jobs: [{ role: 'offer', title: null, place_text: '大安區', place_query: '台北市 大安區', work_from: '2026-12-05', work_to: '2026-12-06', slots: ['9:00－12:00'], pay: '免費', employer: '飼主', contact: 'DM', requirements: null, confidence: 0.8 }],
  notices: [
    { role: 'lost', title: '大安區走失柴犬', animal: '柴犬', area_text: '大安區', area: '台北市 大安區', date: '2026-12-01', features: '紅色項圈、有晶片', contact: 'phone', confidence: 0.9 },
    { role: 'sell', title: '賣幼犬', animal: '柯基', area_text: null, area: null, date: null, features: null, contact: null, confidence: 0.9 },
  ],
};

afterEach(() => setCustomTypes([]));

describe('寵物友善雷達的判讀（2026-12-03 狗狗陪伴改成寵物友善）', () => {
  it('reads stores, events, pet sitting and lost/found/adoption notices from one post, in that order', () => {
    const r = normalizePets(RAW)!;
    expect(r.is_event).toBe(true);
    expect(r.events.map((e) => e.kind)).toEqual(['store', 'store', 'activity', 'job', 'notice']);
    const [cafe, vet, market, job, lost] = r.events;
    expect(cafe).toMatchObject({ title: '汪喵咖啡', start_at: null, extra: { type: 'cafe', hours: '週二至週日 11:00–20:00，週一公休' } });
    // 不認得的類型是其他；沒有帳號簡介讀的記號、也不會送給管理者判斷台派
    expect(vet.extra).toMatchObject({ type: 'other' });
    expect(vet.extra).not.toHaveProperty('from_profile');
    expect(r).not.toHaveProperty('not_taipai');
    expect(market).toMatchObject({ title: '華山寵物市集', start_at: '2026-12-12T10:00:00+08:00', extra: { topic: '市集' } });
    expect(job).toMatchObject({ kind: 'job', title: '可幫忙照顧狗狗', item: '免費' });
    expect(job.job).toMatchObject({ role: 'offer', work_from: '2026-12-05', work_to: '2026-12-06', slots: ['09:00-12:00'], employer: null, contact: 'dm' });
    // 走失協尋：地點文字是貼文自己寫的區，查詢用 AI 整理的「縣市 區」；賣動物（不認得的角色）不列
    expect(lost).toMatchObject({ kind: 'notice', title: '大安區走失柴犬', item: '柴犬', place_text: '大安區', place_query: '台北市 大安區' });
    expect(lost.extra).toEqual({ role: 'lost', animal: '柴犬', date: '2026-12-01', features: '紅色項圈、有晶片', contact: 'phone' });
    expect(r.tags).toEqual(['寵物友善', '柴犬']);
  });

  it('keeps the post wording as the place, so a district the AI added does not look garbled', () => {
    const r = normalizePets({ ...RAW, stores: [], events: [], jobs: [] })!;
    expect(placeFidelity(r, POST)).toBeGreaterThanOrEqual(0.7);
    // 把 AI 整理的「台北市 大安區」當地點文字就不行（貼文寫的是「台北市大安區」才剛好對得上）
    const asArea = { ...r, events: r.events.map((e) => ({ ...e, place_text: '臺北市信義區' })) };
    expect(placeFidelity(asArea, POST)).toBeLessThan(0.7);
  });

  it('drops everything when it is not one of the four', () => {
    expect(normalizePets({ ...RAW, is_event: false, reason: '是賣幼犬' })).toMatchObject({ is_event: false, reason: '是賣幼犬', events: [], tags: null });
  });

  it('is the spec of the dog module, with its own prompt, schema and custom types', () => {
    expect(moduleSpec('dog')).toBe(PET_SPEC);
    expect(PET_SPEC.system).toContain('寵物友善雷達');
    expect(PET_SPEC.system).toContain('notices 只寫到區');
    expect(JSON.stringify(PET_SPEC.schema)).toContain('"vet"');
    expect(JSON.stringify(PET_SPEC.schema)).toContain('"notices"');
    setCustomTypes([{ key: 'u_pet01', label: '寵物攝影', scope: 'dog', icon: 'camera', color: '#4f46e5', created_at: 1 }]);
    expect(PET_SPEC.system).toContain('u_pet01（寵物攝影）');
    expect(JSON.stringify(PET_SPEC.schema)).toContain('"u_pet01"');
    expect(storeTypesOf('dog')).toMatchObject({ vet: '寵物醫院', u_pet01: '寵物攝影', other: '其他' });
    expect(TYPE_SCOPES).toContain('dog');
  });

  it('has its own store types; eat, cafe, stay and other are shared with the same names', () => {
    expect(isStoreTypeOf('dog', 'vet')).toBe(true);
    expect(isStoreTypeOf('dog', 'book')).toBe(false);
    expect(isStoreTypeOf('taipai', 'groom')).toBe(false);
    expect(storeTypeName('groom')).toBe('寵物美容');
    expect(storeTypeName('petsupply')).toBe('寵物用品');
    const shared = ['eat', 'cafe', 'stay', 'other'];
    for (const types of [STORE_TYPES, BOOK_TYPES, SIGHT_TYPES, FOOD_SHOP_TYPES]) {
      for (const k of Object.keys(PET_TYPES)) {
        if (!(k in types)) continue;
        expect(shared).toContain(k);
        expect(types[k]).toBe(PET_TYPES[k]);
      }
    }
    // 網頁的圖示用同一個 switch：不能跟新增類型的圖示撞名
    for (const k of Object.keys(PET_TYPES)) expect(CUSTOM_ICONS as readonly string[]).not.toContain(k);
    // 不是「每一筆都是店家」的雷達：照每一筆的 kind 分
    expect(isStoreModule('dog')).toBe(false);
    expect(MODULE_TAGS.dog).toContain('寵物友善');
    // 48：2026-12-03 店家分細類
    expect(PLAN_VERSION).toBeGreaterThanOrEqual(47);
  });
});

describe('找到了、送養了', () => {
  it('ends notices with pet words only in the dog radar, and not on the usual ask for help', () => {
    expect(detectEnded('更新：已尋獲，謝謝大家幫忙分享', 'dog')).toBe(true);
    expect(detectEnded('三花妹妹送養成功囉', 'dog')).toBe(true);
    expect(detectEnded('如有尋獲請聯絡我', 'dog')).toBe(false);
    expect(detectEnded('拜託大家幫牠找到主人', 'dog')).toBe(false);
    expect(detectEnded('更新：已尋獲', 'current')).toBe(false);
    expect(detectEnded('更新：已尋獲')).toBe(false);
    // 原本的說法照舊
    expect(detectEnded('已徵到，謝謝', 'dog')).toBe(true);
  });
});

/** 假的 D1：查重複、設定都查不到；記下跑過的 SQL */
const fakeEnv = (rows: unknown[] = []) => {
  const seen: Array<{ q: string; b: unknown[] }> = [];
  const stmt = (q: string, b: unknown[] = []): unknown => ({
    q,
    b,
    bind: (...x: unknown[]) => stmt(q, x),
    first: async () => {
      seen.push({ q, b });
      return null;
    },
    all: async () => {
      seen.push({ q, b });
      return { results: /SELECT DISTINCT p\.id/.test(q) ? rows : [] };
    },
    run: async () => {
      seen.push({ q, b });
      return { meta: { changes: 1 } };
    },
  });
  const env = {
    DB: {
      prepare: (q: string) => stmt(q),
      batch: async (list: Array<{ q: string; b: unknown[] }>) => {
        for (const s of list) seen.push({ q: s.q, b: s.b });
        return [];
      },
    },
  };
  return { env: env as never, seen };
};

const at = (s: string): number => Date.parse(`${s}+08:00`) / 1000;
const NOW = at('2026-12-03T12:00:00');
const post = (o: Record<string, unknown> = {}) => ({ id: 'link-abc.dog', module: 'dog', text: POST, posted_at: at('2026-12-02T09:00:00'), source: 'link', supplement: null, ...o }) as never;
const notice = (o: Partial<ExtractedEvent> = {}): ExtractedEvent => ({
  kind: 'notice',
  title: '大安區走失柴犬',
  item: '柴犬',
  start_at: null,
  end_at: null,
  place_text: '大安區',
  place_query: '台北市大安區忠孝東路三段268巷',
  confidence: 0.9,
  spot: false,
  until: null,
  extra: { role: 'lost', animal: '柴犬', date: null, features: null, contact: 'dm', tags: ['柴犬'] },
  ...o,
});

describe('走失協尋、撿到、送養只標到區', () => {
  it('finds the district (and the city of a district that is the only one with that name)', async () => {
    const { env } = fakeEnv();
    expect(await noticeArea(env, '台北市大安區忠孝東路三段268巷', '大安區')).toBe('台北市大安區');
    expect(await noticeArea(env, '大安區', null)).toBe('臺北市大安區');
    expect(await noticeArea(env, '台中一帶', null)).toBe('臺中市');
    expect(await noticeArea(env, null, null)).toBeNull();
  });

  it('reduces a full address to the district and keeps it up 14 days (adoption 30)', async () => {
    const { env } = fakeEnv();
    const [lost, adopt] = await planNotices(env, post(), [notice(), notice({ title: '送養三花貓', extra: { role: 'adopt' } })], NOW, 300);
    const p = lost.plan as PlannedEvent;
    expect(lost.group).toBe(300);
    expect([p.kind, p.place_text, p.place_query, p.approx_area, p.lat, p.end_open]).toEqual(['notice', '台北市大安區', '台北市大安區', '台北市大安區', 25.0268, false]);
    expect([p.start_at, p.end_at]).toEqual([at('2026-12-02T09:00:00'), at('2026-12-02T09:00:00') + 14 * 86400]);
    expect(JSON.parse(p.extra!)).toMatchObject({ role: 'lost', contact: 'dm', tags: ['柴犬'] });
    expect(adopt.group).toBe(301);
    expect(adopt.plan?.end_at).toBe(at('2026-12-02T09:00:00') + 30 * 86400);
  });

  it('does not take old notices, ones already found, or ones without a district', async () => {
    const { env } = fakeEnv();
    const [old] = await planNotices(env, post({ posted_at: at('2026-11-15T09:00:00') }), [notice()], NOW, 300);
    expect(old.reason).toBe('already_over');
    const [found] = await planNotices(env, post({ text: `${POST}\n更新：已尋獲，謝謝大家` }), [notice()], NOW, 300);
    expect(found.reason).toBe('already_over');
    const [none] = await planNotices(env, post(), [notice({ place_text: null, place_query: null })], NOW, 300);
    expect(none.reason).toBe('no_place');
  });

  it('quotes the post without door numbers, lanes or phone numbers', () => {
    const t = noticeExcerpt(POST);
    expect(t).not.toContain('268');
    expect(t).not.toContain('0912');
    expect(t).toContain('紅色項圈');
    expect(t.endsWith('…')).toBe(true);
    // 「弄丟」不是巷弄：照樣留著
    expect(noticeExcerpt('昨天在公園不小心弄丟了貓')).toBe('昨天在公園不小心弄丟了貓');
  });
});

describe('寵物友善的修改表單（每一筆照自己的種類）', () => {
  const item = (kind: string, extra: Record<string, unknown>, o: Record<string, unknown> = {}): PlanItem =>
    ({
      group: 0,
      reason: 'planned',
      plan: { kind, title: kind, item: null, start_at: at('2026-12-03T10:00:00'), end_at: at('2026-12-03T12:00:00'), place_text: '大安區', place_query: '大安區', lat: 25.03, lng: 121.54, confidence: 0.9, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, weekdays: null, tz: null, extra: JSON.stringify(extra), ...o },
    }) as never;
  const judged = [
    item('store', { type: 'vet', hours: '每天 09:00–21:00' }),
    item('notice', { role: 'lost' }, { approx_area: '臺北市大安區' }),
    item('activity', { topic: '市集' }),
    item('job', { role: 'hire', work_from: '2026-12-05', work_to: null }),
  ];

  it('lists stores, notices, activities and pet sitting with their own fields', () => {
    const [s, n, a, j] = editItemsOf(judged, 'dog');
    expect([s.ref, s.storeType, s.hours, s.startAt]).toEqual([0, 'vet', '每天 09:00–21:00', null]);
    expect([n.ref, n.notice, n.startAt, n.endAt]).toEqual([1, true, null, null]);
    expect([a.ref, a.startAt, a.endAt, a.days, a.notice]).toEqual([2, at('2026-12-03T10:00:00'), at('2026-12-03T12:00:00'), undefined, undefined]);
    expect([j.ref, j.days, j.startAt]).toEqual([3, true, at('2026-12-05T00:00:00')]);
  });

  it('reads each row by the judged item it came from (by ref), or by the kind of a new row', () => {
    const form = editItemsOf(judged, 'dog');
    const rows = [
      { title: '毛孩動物醫院', place: '永康街', storeType: 'groom', hours: '週一公休', ref: 0 },
      // 協尋不用填時間，標的位置不收
      { title: '大安區走失柴犬', place: '大安區', lat: 25.04, lng: 121.55, ref: 1 },
      // 活動照活動的時間（1 個月內）
      { title: '寵物市集', place: '華山', startAt: at('2026-12-12T10:00:00'), endAt: at('2026-12-12T17:00:00'), ref: 2 },
      { title: '徵遛狗', place: '大安區', startAt: at('2026-12-05T00:00:00'), endAt: at('2026-12-10T00:00:00'), ref: 3 },
      { title: '撿到橘貓', place: '信義區', kind: 'notice' },
    ];
    const [s, n, a, j, added] = parseEditItems(rows, 'dog', false, form);
    expect([s.kind, s.storeType, s.hours]).toEqual(['store', 'groom', '週一公休']);
    expect([n.kind, n.lat, n.lng, n.ref]).toEqual(['notice', null, null, 1]);
    expect([a.kind, a.startAt]).toEqual(['activity', at('2026-12-12T10:00:00')]);
    expect(j.kind).toBe('job');
    expect(added.kind).toBe('notice');
    // 照顧寵物最多連續 7 天，活動 1 個月內
    expect(() => parseEditItems([{ ...rows[3], endAt: at('2026-12-13T00:00:00') }], 'dog', false, form)).toThrow('最多連續 7 天');
    expect(() => parseEditItems([{ ...rows[2], endAt: at('2027-01-13T00:00:00') }], 'dog', false, form)).toThrow('1 個月內');
    // 沒有判讀結果、也沒說種類：照顧寵物（舊版網頁）
    expect(parseEditItems([{ title: '遛狗', place: '大安區', startAt: at('2026-12-05T00:00:00') }], 'dog')[0].kind).toBe('job');
  });

  it('plans an edited notice at the district, ignoring a pin', async () => {
    const { env } = fakeEnv();
    const acts = parseEditItems([{ title: '大安區走失柴犬', place: '台北市大安區忠孝東路三段268巷', lat: 25.04, lng: 121.55, ref: 1 }], 'dog', false, editItemsOf(judged, 'dog'));
    const [it] = await planEdited(env, post(), acts, judged, NOW);
    const p = it.plan as PlannedEvent;
    expect([p.kind, p.place_text, p.approx_area, p.lat, p.lng]).toEqual(['notice', '台北市大安區', '台北市大安區', 25.0268, 121.5435]);
    expect(p.end_at).toBe(at('2026-12-02T09:00:00') + 14 * 86400);
    expect(JSON.parse(p.extra!)).toMatchObject({ role: 'lost' });
    // 新加的一筆照表單的種類
    const [fresh] = await planEdited(env, post(), [{ title: '撿到橘貓', place: '大安區', startAt: 0, endAt: null, lat: null, lng: null, kind: 'notice' }], [], NOW);
    expect(fresh.plan?.kind).toBe('notice');
    expect(JSON.parse(fresh.plan!.extra!)).toMatchObject({ role: 'lost' });
  });
});

describe('查重複只比同一個雷達的', () => {
  it('scopes the duplicate check to the radar of the post', async () => {
    const { env, seen } = fakeEnv();
    const p = { kind: 'activity', title: '華山寵物市集', item: null, start_at: NOW + 3600, end_at: NOW + 7200, place_text: '華山', place_query: '華山', lat: 25.044, lng: 121.529, confidence: 0.9, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false } as PlannedEvent;
    await insertPlanned(env, 'link-abc.dog', p, NOW);
    const dup = seen.find((s) => /SELECT id FROM events WHERE status IN/.test(s.q));
    expect(dup?.q).toContain('post_id IN (SELECT id FROM posts WHERE module = (SELECT module FROM posts WHERE id = ?))');
    expect(dup?.b.at(-1)).toBe('link-abc.dog');
  });
});

describe('重讀寵物友善的原貼文', () => {
  it('ends only the notices when the post now says the pet was found', async () => {
    fetched.text = `${POST}\n更新：已尋獲，謝謝大家`;
    const { env, seen } = fakeEnv([{ id: 'link-abc.dog', text: POST, module: 'dog' }]);
    const out = await recheckLinks(env, NOW);
    expect(out.ended).toBe(1);
    expect(seen.find((s) => /SELECT DISTINCT p\.id/.test(s.q))?.q).toContain("p.module = 'dog' AND NOT EXISTS");
    const ended = seen.find((s) => /UPDATE events SET status = 'ended'/.test(s.q));
    expect(ended?.q).toContain("kind = 'notice'");
    expect(ended?.b).toEqual([NOW, 'link-abc.dog']);
    // 內文記下來，不用一直重看
    expect(seen.some((s) => /UPDATE posts SET text = \?/.test(s.q))).toBe(true);
  });

  it('ends everything but the stores on the usual ended words, and keeps stores', async () => {
    fetched.text = `${POST}
已徵到，謝謝`;
    const { env, seen } = fakeEnv([{ id: 'link-abc.dog', text: POST, module: 'dog' }]);
    await recheckLinks(env, NOW);
    expect(seen.find((s) => /UPDATE events SET status = 'ended'/.test(s.q))?.q).toContain("kind != 'store'");
  });
});
