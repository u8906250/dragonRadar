import { describe, expect, it } from 'vitest';
import { ALL_SUB_KEYS, BEAUTY_SUBS, CUISINE_SUBS, FOOD_RESTAURANT_EXCLUDES, isSubOf, SHOP_SUBS, subPromptList, subTypeName, subTypesOf } from '../src/subtypes';
import { normalizeTaipai, STORE_TYPES, storeExtra, TAIPAI_SPEC } from '../src/taipai';
import { BOOK_TYPES } from '../src/books';
import { SIGHT_TYPES } from '../src/sights';
import { FOOD_SHOP_SPEC, FOOD_SHOP_TYPES, normalizeFoodShop } from '../src/food';
import { normalizePets, PET_SPEC, PET_TYPES } from '../src/pets';
import { CUSTOM_ICONS } from '../src/customTypes';
import { applyManualFixes, planEdited, setStoreType, type ManualFix, type PlanItem } from '../src/events';
import { editItemsOf, editSummary, parseEditItems } from '../src/reports';
import { applyFeedback, feedbackMessage, setStoreTypeDirect, submitFeedback } from '../src/feedback';
import { classifyStoreSubs, excerptFor, fillStoreTags, SUB_CLASSIFY_PER_RUN, type AskJson } from '../src/storeSubs';
import type { ExtractedEvent } from '../src/extract';

describe('店家的細類（2026-12-03 使用者說餐廳、美容分細類）', () => {
  it('has the sub-types the user listed, with keys that clash with nothing else', () => {
    expect(Object.values(CUISINE_SUBS)).toEqual(['義式', '美式', '日式', '韓式', '泰式東南亞', '中式港式', '台式料理', '熱炒', '火鍋', '燒烤', '拉麵麵食', '素食', '早午餐', '冰品', '甜品', '其他']);
    expect(Object.values(BEAUTY_SUBS)).toEqual(['理髮', '美甲', '美睫', '美容護膚', '按摩', '刺青', '其他']);
    // 2026-12-21 使用者說選物雜貨新增細類（花藝、眼鏡行、文具…），照建議的 12 個
    expect(Object.values(SHOP_SUBS)).toEqual(['花藝', '眼鏡鐘錶', '文具', '服飾', '生活選物', '香氛美妝', '玩具動漫', '家電3C', '食品伴手禮', '手作工藝', '運動戶外', '其他']);
    // 店家類型、新增類型的圖示、別的細類都不能撞名（網頁的圖示用同一個 switch）
    const taken = new Set([...Object.keys(STORE_TYPES), ...Object.keys(BOOK_TYPES), ...Object.keys(SIGHT_TYPES), ...Object.keys(FOOD_SHOP_TYPES), ...Object.keys(PET_TYPES), ...CUSTOM_ICONS]);
    for (const k of ALL_SUB_KEYS) {
      expect(taken.has(k)).toBe(false);
      expect(k).toMatch(/^[cbg]_[a-z]+$/);
    }
    expect(new Set(ALL_SUB_KEYS).size).toBe(ALL_SUB_KEYS.length);
    expect(subTypeName('c_hotpot')).toBe('火鍋');
    expect(subTypeName('b_nail')).toBe('美甲');
    // 2026-12-28 台式小吃改名台式料理，台菜餐廳、湯包也分在這裡，不分到中式港式（使用者說的）
    expect(subTypeName('c_taiwanese')).toBe('台式料理');
    expect(subPromptList(CUISINE_SUBS)).toMatch(/c_taiwanese（台式料理：台菜餐廳、[^）]*湯包/);
    expect(subPromptList(CUISINE_SUBS)).toMatch(/c_chinese（中式港式：[^）]*；台菜、湯包不算，選 c_taiwanese）/);
    // 美食雷達的餐廳沒有台式料理：中式港式的說明照舊
    expect(subPromptList(subTypesOf('food', 'restaurant') ?? {})).toContain('c_chinese（中式港式：中式合菜、港式茶餐廳、點心、川菜、湘菜）');
    // 2026-12-30 使用者說餐廳新增甜品：豆花、甜湯從冰品移過來
    expect(subPromptList(CUISINE_SUBS)).toMatch(/c_sweet（甜品：豆花、甜湯[^）]*蛋糕、西式甜點不算）/);
    expect(subPromptList(CUISINE_SUBS)).not.toMatch(/c_ice（[^）]*豆花/);
    expect(isSubOf('taipai', 'eat', 'c_sweet') && isSubOf('dog', 'eat', 'c_sweet')).toBe(true);
    expect(isSubOf('food', 'restaurant', 'c_sweet')).toBe(false);
    expect(subTypeName('g_glasses')).toBe('眼鏡鐘錶');
    expect(subTypeName('eat')).toBeUndefined();
  });
  it('knows which radar and type has which sub-types', () => {
    expect(subTypesOf('taipai', 'eat')).toBe(CUISINE_SUBS);
    expect(subTypesOf('taipai', 'beauty')).toBe(BEAUTY_SUBS);
    expect(subTypesOf('dog', 'eat')).toBe(CUISINE_SUBS);
    expect(subTypesOf('taipai', 'shop')).toBe(SHOP_SUBS);
    expect(isSubOf('taipai', 'shop', 'g_flower')).toBe(true);
    expect(isSubOf('taipai', 'shop', 'c_ice')).toBe(false);
    expect(isSubOf('taipai', 'eat', 'g_flower')).toBe(false);
    expect(subTypesOf('taipai', 'cafe')).toBeNull();
    expect(subTypesOf('dog', 'groom')).toBeNull();
    expect(subTypesOf('books', 'eat')).toBeNull();
    expect(subTypesOf('current', 'eat')).toBeNull();
    // 美食雷達的餐廳：早午餐、冰品、台式料理（小吃）有自己的類型
    expect(Object.keys(subTypesOf('food', 'restaurant') ?? {})).toEqual(Object.keys(CUISINE_SUBS).filter((k) => !FOOD_RESTAURANT_EXCLUDES.includes(k)));
    expect(FOOD_RESTAURANT_EXCLUDES).toEqual(['c_brunch', 'c_ice', 'c_sweet', 'c_taiwanese']);
    expect(isSubOf('food', 'restaurant', 'c_italian')).toBe(true);
    expect(isSubOf('food', 'restaurant', 'c_ice')).toBe(false);
    expect(isSubOf('food', 'snack', 'c_taiwanese')).toBe(false);
    expect(isSubOf('taipai', 'eat', 'c_ice')).toBe(true);
    expect(isSubOf('taipai', 'eat', 'b_nail')).toBe(false);
    expect(isSubOf('taipai', 'beauty', 'b_nail')).toBe(true);
    expect(isSubOf('dog', 'beauty', 'b_nail')).toBe(false);
    expect(isSubOf('taipai', 'eat', 'toString')).toBe(false);
  });
  it('stores the sub-type with the store only when it belongs to that type', () => {
    expect(storeExtra('eat', null, STORE_TYPES, 'C_Hotpot ', 'taipai')).toMatchObject({ type: 'eat', sub: 'c_hotpot' });
    expect(storeExtra('cafe', null, STORE_TYPES, 'c_hotpot', 'taipai')).not.toHaveProperty('sub');
    expect(storeExtra('restaurant', null, FOOD_SHOP_TYPES, 'c_brunch', 'food')).not.toHaveProperty('sub');
    expect(storeExtra('eat', null)).toEqual({ type: 'eat', hours: null, open: null });
  });
});

describe('判讀時一起分細類', () => {
  it('asks the taipai radar for eat and beauty sub-types, and ice and brunch are restaurants now', () => {
    expect(TAIPAI_SPEC.system).toContain('eat（餐廳、小吃、便當、早餐店、早午餐、冰品、豆花甜湯）、cafe（咖啡廳、甜點、麵包）');
    expect(TAIPAI_SPEC.system).toContain('c_italian（義式');
    expect(TAIPAI_SPEC.system).toContain('b_massage（按摩');
    const items = (TAIPAI_SPEC.schema as { properties: { events: { items: { properties: Record<string, { enum?: unknown[] }>; required: string[] } } } }).properties.events.items;
    expect(items.properties.sub.enum).toContain('b_tattoo');
    expect(items.properties.sub.enum).toContain(null);
    // 選物雜貨的細類（2026-12-21）
    expect(TAIPAI_SPEC.system).toContain('只有 type 是 eat、beauty 或 shop 才填');
    expect(TAIPAI_SPEC.system).toContain('g_glasses（眼鏡鐘錶：眼鏡行、光學');
    expect(items.properties.sub.enum).toContain('g_flower');
    expect(storeExtra('shop', null, STORE_TYPES, 'G_Stationery', 'taipai')).toMatchObject({ type: 'shop', sub: 'g_stationery' });
    expect(storeExtra('book', null, STORE_TYPES, 'g_stationery', 'taipai')).not.toHaveProperty('sub');
    expect(items.required).toContain('sub');
    const r = normalizeTaipai({
      is_event: true,
      taipai: true,
      reason: null,
      taipai_by: '台派',
      taipai_hints: [],
      tags: [],
      events: [
        { name: '阿義披薩', type: 'eat', sub: 'c_italian', hours: null, place_text: '師大路', place_query: null, from_profile: [], confidence: 0.9 },
        { name: '小美美甲', type: 'beauty', sub: 'c_italian', hours: null, place_text: '永康街', place_query: null, from_profile: [], confidence: 0.9 },
        { name: '角公園咖啡', type: 'cafe', sub: null, hours: null, place_text: '大安', place_query: null, from_profile: [], confidence: 0.9 },
      ],
    });
    expect(r?.events.map((e) => e.extra?.sub ?? null)).toEqual(['c_italian', null, null]);
  });
  it('asks the pets radar for eat only and the food radar for restaurants only', () => {
    expect(PET_SPEC.system).toContain('只有 type 是 eat 才填');
    expect(FOOD_SHOP_SPEC.system).toContain('只有 type 是 restaurant 才填');
    expect(FOOD_SHOP_SPEC.system).not.toContain('c_ice');
    const pets = normalizePets({
      is_event: true,
      reason: null,
      tags: [],
      stores: [
        { name: '汪汪冰店', type: 'eat', sub: 'c_ice', hours: null, place_text: '中山', place_query: null, confidence: 0.9 },
        { name: '毛孩醫院', type: 'vet', sub: 'c_ice', hours: null, place_text: '中山', place_query: null, confidence: 0.9 },
      ],
      events: [],
      jobs: [],
      notices: [],
    });
    expect(pets?.events.map((e) => e.extra?.sub ?? null)).toEqual(['c_ice', null]);
    const food = (sub: string) => normalizeFoodShop({ is_event: true, reason: null, tags: [], events: [{ name: '鍋', type: 'restaurant', sub, hours: null, place_text: null, place_query: null, confidence: 0.9 }] })?.events[0].extra?.sub;
    expect(food('c_hotpot')).toBe('c_hotpot');
    expect(food('c_ice')).toBeUndefined();
  });
});

describe('手動改類型時的細類', () => {
  /** 假的 D1：店家現在是 extra；記下 batch 的每一句 */
  const envWith = (extra: Record<string, unknown>, module = 'taipai') => {
    const writes: Array<{ q: string; b: unknown[] }> = [];
    const ev = { id: 7, post_id: 'link-a.taipai', place_text: '台北市大安區', kind: 'store', title: '阿義', status: 'active', module, extra: JSON.stringify(extra) };
    const stmt = (q: string, b: unknown[] = []): { q: string; b: unknown[]; bind: (...x: unknown[]) => unknown; first: () => Promise<unknown>; all: () => Promise<unknown>; run: () => Promise<unknown> } => ({
      q,
      b,
      bind: (...x: unknown[]) => stmt(q, x),
      async first() {
        if (/FROM events e LEFT JOIN posts p/.test(q)) return ev;
        if (/FROM submissions/.test(q)) return { ok: 1 };
        if (/COUNT\(\*\) AS n FROM event_feedback/.test(q)) return { n: 0 };
        if (/INSERT INTO event_feedback/.test(q)) {
          writes.push({ q, b });
          return { id: 1, kind: b[4], title: b[2], note: b[5], topic: b[13], tags: b[14], sub: b[15] };
        }
        return null;
      },
      async all() {
        return { results: [] };
      },
      async run() {
        writes.push({ q, b });
        return { meta: { changes: 1 } };
      },
    });
    const batch = async (list: Array<{ q: string; b: unknown[] }>): Promise<unknown[]> => {
      for (const s of list) writes.push({ q: s.q, b: s.b });
      return list.map(() => ({ meta: { changes: 1 } }));
    };
    return { env: { DB: { prepare: (q: string) => stmt(q), batch } } as never, writes };
  };
  const upd = (writes: Array<{ q: string; b: unknown[] }>) => writes.find((w) => /^UPDATE events SET extra/.test(w.q))!;
  const fix = (writes: Array<{ q: string; b: unknown[] }>) => writes.find((w) => /INSERT INTO manual_fixes/.test(w.q))!;

  it('sets the chosen sub-type and marks it as looked at', async () => {
    const { env, writes } = envWith({ type: 'eat' });
    expect(await setStoreType(env, 7, 'eat', 1000, 'c_hotpot')).toBe(1);
    expect(upd(writes).q).toContain("'$.sub', ?");
    expect(upd(writes).q).toContain("'$.sub_checked', ?");
    expect(upd(writes).b.slice(0, 3)).toEqual(['eat', 'c_hotpot', 1000]);
    expect(fix(writes).b).toEqual(['link-a.taipai', '台北市大安區', 'eat', 'c_hotpot', 1000]);
  });
  it('drops a sub-type that does not belong to the new type', async () => {
    const { env, writes } = envWith({ type: 'eat', sub: 'c_italian' });
    await setStoreType(env, 7, 'cafe', 1000);
    expect(upd(writes).q).toContain("json_remove(COALESCE(NULLIF(extra, ''), '{}'), '$.sub')");
    expect(upd(writes).q).not.toContain('sub_checked');
    expect(upd(writes).b[0]).toBe('cafe');
    // 沒選細類：記 null（重新判讀照判讀出來的）
    expect(fix(writes).b[3]).toBeNull();
    // 選了別的類型的細類：當成沒選
    const other = envWith({ type: 'eat', sub: 'c_italian' });
    await setStoreType(other.env, 7, 'beauty', 1000, 'c_hotpot');
    expect(upd(other.writes).q).toContain('json_remove');
    expect(upd(other.writes).q).not.toContain('sub_checked');
  });
  it('keeps the old sub-type when it still fits, and clears it when asked', async () => {
    const keep = envWith({ type: 'eat', sub: 'c_italian' });
    await setStoreType(keep.env, 7, 'eat', 1000);
    expect(upd(keep.writes).q).not.toContain('json_remove');
    expect(upd(keep.writes).b.slice(0, 2)).toEqual(['eat', 'c_italian']);
    const clear = envWith({ type: 'eat', sub: 'c_italian' });
    await setStoreType(clear.env, 7, 'eat', 1000, null);
    expect(upd(clear.writes).q).toContain('json_remove');
    expect(upd(clear.writes).q).toContain("'$.sub_checked', ?");
    // 拿掉記空字串
    expect(fix(clear.writes).b[3]).toBe('');
    // 美食雷達的餐廳沒有冰品
    const food = envWith({ type: 'restaurant' }, 'food');
    await setStoreType(food.env, 7, 'restaurant', 1000, 'c_ice');
    expect(upd(food.writes).q).not.toContain("'$.sub', ?");
  });
  it('lets the reporter pick a sub-type with the type, and sends it to the admin otherwise', async () => {
    const { env, writes } = envWith({ type: 'eat' });
    await setStoreTypeDirect(env, 7, { type: 'beauty', sub: 'b_nail' }, false, 'dev1', 'ip', 1000);
    expect(upd(writes).b.slice(0, 2)).toEqual(['beauty', 'b_nail']);
    expect(writes.find((w) => /INSERT INTO event_feedback/.test(w.q))?.b.slice(-2)).toEqual(['beauty', 'b_nail']);
    const sent = envWith({ type: 'eat' });
    const { created } = await submitFeedback(sent.env, 7, { kind: 'topic', topic: 'eat', sub: 'c_hotpot' }, 'dev2', 'ip', 1000);
    expect(created?.sub).toBe('c_hotpot');
    expect(feedbackMessage({ kind: 'topic', title: '阿義', note: null, topic: 'eat', sub: 'c_hotpot' }, 1).body).toBe('阿義｜應該是「餐廳｜火鍋」');
    // 不是那個類型的細類不收
    expect((await submitFeedback(envWith({ type: 'eat' }).env, 7, { kind: 'topic', topic: 'cafe', sub: 'c_hotpot' }, 'dev2', 'ip', 1000)).created?.sub).toBeNull();
  });
  it('applies the sub-type the reporter picked when the admin accepts it', async () => {
    const writes: Array<{ q: string; b: unknown[] }> = [];
    const stmt = (q: string, b: unknown[] = []): Record<string, unknown> => ({
      q,
      b,
      bind: (...x: unknown[]) => stmt(q, x),
      async first() {
        if (/FROM event_feedback WHERE id/.test(q)) return { id: 3, event_id: 7, post_id: 'link-a.taipai', place_text: '台北市大安區', kind: 'topic', note: null, stop: null, stop_at: null, topic: 'eat', tags: null, sub: 'c_hotpot' };
        if (/SELECT id FROM events WHERE \(id = \?/.test(q)) return { id: 7 };
        if (/SELECT e\.kind, p\.module/.test(q)) return { kind: 'store', module: 'taipai' };
        if (/FROM events e LEFT JOIN posts p/.test(q)) return { post_id: 'link-a.taipai', place_text: '台北市大安區', kind: 'store', extra: '{"type":"cafe"}', module: 'taipai' };
        return null;
      },
      async all() {
        return { results: [] };
      },
      async run() {
        writes.push({ q, b });
        return { meta: { changes: 1 } };
      },
    });
    const batch = async (list: Array<{ q: string; b: unknown[] }>): Promise<unknown[]> => {
      for (const s of list) writes.push({ q: s.q, b: s.b });
      return list.map(() => ({ meta: { changes: 1 } }));
    };
    const env = { DB: { prepare: (q: string) => stmt(q), batch } } as never;
    expect(await applyFeedback(env, 3, { action: 'topic' }, 1000)).toMatchObject({ action: 'topic', changed: 1 });
    expect(upd(writes).b.slice(0, 2)).toEqual(['eat', 'c_hotpot']);
    writes.length = 0;
    // 管理頁選了拿掉
    await applyFeedback(env, 3, { action: 'topic', sub: null }, 1000);
    expect(upd(writes).q).toContain('json_remove');
  });
  it('re-applies the type and sub-type when the post is judged again', () => {
    const store = (sub: string | null): ExtractedEvent => ({ kind: 'store', title: '阿義', item: null, start_at: null, end_at: null, place_text: '台北市大安區', place_query: null, confidence: 1, spot: false, until: null, extra: { type: 'cafe', ...(sub ? { sub } : {}) } });
    const typeFix = (sub: string | null): ManualFix => ({ kind: 'topic', placeKey: '台北市大安區', atKey: 0, lat: null, lng: null, placeText: null, startAt: null, endAt: null, topic: 'eat', sub });
    const a = store(null);
    applyManualFixes(a, [typeFix('c_hotpot')], 'taipai');
    expect(a.extra).toMatchObject({ type: 'eat', sub: 'c_hotpot' });
    // 沒選細類：判讀出來的是改過的類型的細類才留
    const b = { ...store(null), extra: { type: 'eat', sub: 'c_veg' } };
    applyManualFixes(b, [typeFix(null)], 'taipai');
    expect(b.extra).toMatchObject({ type: 'eat', sub: 'c_veg' });
    const c = { ...store(null), extra: { type: 'beauty', sub: 'b_nail' } };
    applyManualFixes(c, [typeFix(null)], 'taipai');
    expect(c.extra).toEqual({ type: 'eat' });
    // 選了拿掉
    const d = { ...store(null), extra: { type: 'eat', sub: 'c_veg' } };
    applyManualFixes(d, [typeFix('')], 'taipai');
    expect(d.extra).toEqual({ type: 'eat' });
  });
});

describe('回報的人直接修改店家的細類', () => {
  const plan = (extra: Record<string, unknown>): PlanItem => ({
    group: 0,
    reason: 'planned',
    plan: { kind: 'store', title: '阿義披薩', item: null, start_at: 100, end_at: 200, place_text: '師大路', place_query: '阿義披薩 師大路', lat: 25.02, lng: 121.53, confidence: 0.9, all_day: false, spot: false, approx_area: null, end_open: true, until_open: false, weekdays: null, tz: null, extra: JSON.stringify(extra) },
  });
  const fakeEnv = (): never => {
    const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
    return { DB: { prepare: () => stmt, batch: async () => [] } } as never;
  };
  it('lists, parses and summarises the sub-type', () => {
    const before = editItemsOf([plan({ type: 'eat', sub: 'c_italian', hours: null })], 'taipai');
    expect(before[0]).toMatchObject({ storeType: 'eat', storeSub: 'c_italian' });
    expect(editItemsOf([plan({ type: 'cafe', hours: null })], 'taipai')[0].storeSub).toBeNull();
    const after = parseEditItems([{ title: '阿義披薩', place: '師大路', storeType: 'eat', storeSub: 'c_american', ref: 0 }], 'taipai');
    expect(after[0].storeSub).toBe('c_american');
    expect(editSummary(before, after, [true], '家')).toBe('改了類型「餐廳｜美式」');
    // 不是這個類型的細類當成不分；舊版網頁沒送是 undefined
    expect(parseEditItems([{ title: 'x', place: 'y', storeType: 'cafe', storeSub: 'c_american' }], 'taipai')[0].storeSub).toBeNull();
    expect(parseEditItems([{ title: 'x', place: 'y', storeType: 'eat' }], 'taipai')[0]).not.toHaveProperty('storeSub');
  });
  it('keeps the judged sub-type when an old page does not send it', async () => {
    const now = 1_800_000_000;
    const post = { id: 'link-x', module: 'taipai', text: '台派披薩', posted_at: now - 86400, source: 'link' } as never;
    const old = parseEditItems([{ title: '阿義披薩', place: '師大路', lat: 25.02, lng: 121.53, storeType: 'eat', ref: 0 }], 'taipai');
    const [a] = await planEdited(fakeEnv(), post, old, [plan({ type: 'eat', sub: 'c_italian', hours: null })], now);
    expect(JSON.parse(a.plan!.extra!).sub).toBe('c_italian');
    const picked = parseEditItems([{ title: '阿義披薩', place: '師大路', lat: 25.02, lng: 121.53, storeType: 'eat', storeSub: null, ref: 0 }], 'taipai');
    const [b] = await planEdited(fakeEnv(), post, picked, [plan({ type: 'eat', sub: 'c_italian', hours: null })], now);
    expect(JSON.parse(b.plan!.extra!)).not.toHaveProperty('sub');
  });
});

describe('舊的店家自動分細類（排程）', () => {
  interface FakeRow {
    id: number;
    post_id: string;
    title: string;
    place_text: string;
    extra: string;
    module: string;
    text: string | null;
  }
  const row = (id: number, module: string, extra: Record<string, unknown>, title = `店${id}`, post = `link-${id}.${module}`): FakeRow => ({ id, post_id: post, title, place_text: `地點${id}`, extra: JSON.stringify(extra), module, text: `${title}很好吃` });
  const envWith = (rows: FakeRow[], fixes: Array<{ post_id: string; place_key: string }> = []) => {
    const writes: Array<{ q: string; b: unknown[] }> = [];
    let limit = 0;
    const stmt = (q: string, b: unknown[] = []): Record<string, unknown> => ({
      bind: (...x: unknown[]) => stmt(q, x),
      async all() {
        if (/FROM events e JOIN posts p/.test(q)) {
          limit = b[0] as number;
          return { results: rows.slice(0, limit) };
        }
        if (/FROM manual_fixes/.test(q)) return { results: fixes.filter((f) => b.includes(f.post_id)) };
        return { results: [] };
      },
      async run() {
        writes.push({ q, b });
        return { meta: { changes: 1 } };
      },
    });
    return { env: { DB: { prepare: (q: string) => stmt(q) } } as never, writes, limit: () => limit };
  };
  /** 假的 AI：照店名回答 */
  const asker = (answers: Record<string, { sub: string | null; confidence: number } | 'fail'>) => {
    const asked: string[] = [];
    const ask: AskJson = async (_env, _system, user) => {
      const name = /店名：(.+)/.exec(user)?.[1] ?? '';
      asked.push(user);
      const a = answers[name];
      if (a === 'fail' || !a) throw new Error('network');
      return { value: a, model: 'm' };
    };
    return { ask, asked };
  };

  it('fills hashtags for stores that have none, keeping only clean ones (2026-12-03)', async () => {
    const rows = [row(1, 'taipai', { type: 'eat', sub: 'c_other' }, '笑貓咖哩'), row(2, 'taipai', { type: 'beauty' }, 'DollyNails'), row(3, 'taipai', { type: 'shop' }, '某某')];
    const { env, writes } = envWith(rows);
    const asked: string[] = [];
    const ask: AskJson = async (_env, system, user) => {
      asked.push(user);
      expect(system).toContain('看不出來的不要猜');
      const name = /店名：(.+)/.exec(user)?.[1] ?? '';
      const tags: Record<string, unknown[]> = { 笑貓咖哩: ['咖哩', '#咖哩', '笑貓咖哩', '台派', '選舉應援'], DollyNails: ['美甲', '凝膠'], 某某: [] };
      return { value: { tags: tags[name] }, model: 'm' };
    };
    expect(await fillStoreTags(env, 1000, 20, ask, ['挺台灣'])).toEqual({ checked: 3, set: 2 });
    // 細類「其他」不寫進問題
    expect(asked[0]).toContain('類型：餐廳\n');
    // 店名、台派、選舉的字拿掉；重複的只留一個
    expect(writes[0].b).toEqual([1000, JSON.stringify(['咖哩']), 1000, 1]);
    expect(writes[1].b).toEqual([1000, JSON.stringify(['美甲', '凝膠']), 1000, 2]);
    // 看不出來的：只記問過了，不動關鍵字和 updated_at
    expect(writes[2].q).not.toContain("'$.tags', json(?)");
    expect(writes[2].b).toEqual([1000, 3]);
  });
  it('stops filling hashtags when the model fails, without marking the store', async () => {
    const { env, writes } = envWith([row(1, 'taipai', { type: 'eat' }, '甲'), row(2, 'taipai', { type: 'eat' }, '乙')]);
    const ask: AskJson = async () => {
      throw new Error('network');
    };
    const r = await fillStoreTags(env, 1000, 20, ask);
    expect(r.checked).toBe(0);
    expect(r.failed).toContain('network');
    expect(writes).toHaveLength(0);
  });
  it('picks only stores whose type has sub-types and that were not looked at yet', async () => {
    const { env, limit } = envWith([]);
    expect(await classifyStoreSubs(env, 1000)).toEqual({ checked: 0, set: 0, moved: 0 });
    expect(limit()).toBe(SUB_CLASSIFY_PER_RUN * 2);
  });
  it('writes the sub-type when sure, and always marks the store as looked at', async () => {
    const rows = [row(1, 'taipai', { type: 'eat', tags: ['披薩'] }, '阿義披薩'), row(2, 'taipai', { type: 'beauty' }, '剪剪'), row(3, 'food', { type: 'restaurant' }, '鍋鍋'), row(4, 'dog', { type: 'eat' }, '汪汪')];
    const { env, writes } = envWith(rows);
    const { ask, asked } = asker({ 阿義披薩: { sub: 'c_italian', confidence: 0.9 }, 剪剪: { sub: 'b_hair', confidence: 0.3 }, 鍋鍋: { sub: 'c_ice', confidence: 0.9 }, 汪汪: { sub: null, confidence: 0.2 } });
    expect(await classifyStoreSubs(env, 1000, 20, ask)).toEqual({ checked: 4, set: 1, moved: 0 });
    // 問的內容：店名、類型、關鍵字、可以選的細類（美食雷達的餐廳沒有冰品）
    expect(asked[0]).toContain('類型：餐廳');
    expect(asked[0]).toContain('#披薩');
    expect(asked[0]).toContain('c_italian（義式');
    expect(asked[1]).toContain('b_hair（理髮');
    expect(asked[2]).not.toContain('c_ice');
    expect(writes).toHaveLength(4);
    expect(writes[0].q).toContain("'$.sub', ?");
    expect(writes[0].b).toEqual([1000, 'c_italian', 1000, 'link-1.taipai', '地點1', 'eat']);
    // 信心不夠、不是那個類型的細類：只記看過了（不動 updated_at）
    for (const w of writes.slice(1)) {
      expect(w.q).not.toContain("'$.sub', ?");
      expect(w.q).not.toContain('updated_at');
      expect(w.b[0]).toBe(1000);
    }
  });
  it('moves taipai cafes that are really ice or brunch shops to restaurants, unless someone set the type by hand', async () => {
    const rows = [row(1, 'taipai', { type: 'cafe' }, '冰冰'), row(2, 'taipai', { type: 'cafe' }, '咖咖'), row(3, 'taipai', { type: 'cafe' }, '手改')];
    const { env, writes } = envWith(rows, [{ post_id: 'link-3.taipai', place_key: '地點3' }]);
    const { ask, asked } = asker({ 冰冰: { sub: 'c_ice', confidence: 0.8 }, 咖咖: { sub: null, confidence: 0.9 }, 手改: { sub: 'c_ice', confidence: 0.9 } });
    expect(await classifyStoreSubs(env, 1000, 20, ask)).toEqual({ checked: 3, set: 1, moved: 1 });
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain('咖啡廳、甜點店兼賣冰品、豆花、早午餐的不算');
    expect(writes[0].q).toContain("'$.type', ?");
    expect(writes[0].b).toEqual([1000, 'c_ice', 'eat', 1000, 'link-1.taipai', '地點1', 'cafe']);
    expect(writes[2].q).not.toContain("'$.type', ?");
  });
  it('fills the sub-type of a hand-typed restaurant without touching its type', async () => {
    const { env, writes } = envWith([row(1, 'taipai', { type: 'eat' }, '手改餐廳')], [{ post_id: 'link-1.taipai', place_key: '地點1' }]);
    const { ask } = asker({ 手改餐廳: { sub: 'c_hotpot', confidence: 0.9 } });
    expect(await classifyStoreSubs(env, 1000, 20, ask)).toMatchObject({ checked: 1, set: 1, moved: 0 });
    expect(writes[0].q).not.toContain("'$.type', ?");
  });
  it('stops the run without marking anything when the model fails, so it is asked again next time', async () => {
    const rows = [row(1, 'taipai', { type: 'eat' }, '甲'), row(2, 'taipai', { type: 'eat' }, '乙'), row(3, 'taipai', { type: 'eat' }, '丙')];
    const { env, writes } = envWith(rows);
    const { ask, asked } = asker({ 甲: { sub: 'c_veg', confidence: 0.9 }, 乙: 'fail', 丙: { sub: 'c_veg', confidence: 0.9 } });
    const r = await classifyStoreSubs(env, 1000, 20, ask);
    expect(r).toMatchObject({ checked: 1, set: 1, moved: 0 });
    expect(r.failed).toContain('network');
    expect(asked).toHaveLength(2);
    expect(writes).toHaveLength(1);
  });
  it('asks once per store (same post and place) and keeps the excerpt short around the name', async () => {
    const rows = [row(1, 'taipai', { type: 'eat' }, '甲', 'link-x.taipai'), { ...row(2, 'taipai', { type: 'eat' }, '甲', 'link-x.taipai'), place_text: '地點1' }];
    const { env } = envWith(rows);
    const { ask, asked } = asker({ 甲: { sub: 'c_veg', confidence: 0.9 } });
    expect((await classifyStoreSubs(env, 1000, 20, ask)).checked).toBe(1);
    expect(asked).toHaveLength(1);
    const long = `${'前面的店'.repeat(100)}目標小館很好吃${'後面'.repeat(300)}`;
    const ex = excerptFor(long, '目標小館');
    expect([...ex].length).toBe(500);
    expect(ex).toContain('目標小館');
    expect(excerptFor('短短的', '甲')).toBe('短短的');
    expect(excerptFor(null, '甲')).toBe('');
  });
});
