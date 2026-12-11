import { describe, expect, it } from 'vitest';
import { applyFeedback, feedbackMessage, removeSightPhotoDirect, SELF_HOURS_NOTE, SELF_PHOTO_NOTE, SELF_TAGS_NOTE, SELF_TYPE_NOTE, setStoreHoursDirect, setStoreTagsDirect, setStoreTypeDirect, submitFeedback } from '../src/feedback';
import { applyManualFixes, setIssueClosed, setStoreHours, type ManualFix } from '../src/events';
import { PushError } from '../src/push';

/** 假的 D1：照 SQL 回答；記下跑過的寫入（batch 的也記） */
function envWith(o: { status?: string; kind?: string; module?: string; owner?: string | null; fixes?: number; tags?: string[]; postModule?: string }): { env: never; writes: Array<{ q: string; b: unknown[] }> } {
  const writes: Array<{ q: string; b: unknown[] }> = [];
  const extra = JSON.stringify({ type: 'cafe', ...(o.tags ? { tags: o.tags } : {}) });
  const ev = o.status === undefined ? null : { id: 7, post_id: 'link-abc.taipai', kind: o.kind ?? 'store', title: '角公園咖啡', place_text: '台北市大安區', status: o.status, module: o.module ?? 'taipai', extra };
  const stmt = (q: string, b: unknown[] = []): { q: string; b: unknown[]; bind: (...x: unknown[]) => unknown; first: () => Promise<unknown>; all: () => Promise<unknown>; run: () => Promise<unknown> } => ({
    q,
    b,
    bind: (...x: unknown[]) => stmt(q, x),
    async first() {
      // 這則貼文是哪個雷達的（台派雷達只有管理者直接改，2026-12-11）
      if (/SELECT module FROM posts WHERE id/.test(q)) return { module: o.postModule ?? null };
      if (/FROM events e LEFT JOIN posts p/.test(q) || /FROM events e WHERE e\.id/.test(q)) return ev;
      if (/SELECT post_id, place_text, kind FROM events WHERE id/.test(q)) return ev;
      if (/FROM submissions/.test(q)) return o.owner && b[1] === o.owner ? { ok: 1 } : null;
      if (/COUNT\(\*\) AS n FROM event_feedback/.test(q)) return { n: o.fixes ?? 0 };
      if (/FROM event_feedback WHERE event_id/.test(q)) return null;
      if (/INSERT INTO event_feedback/.test(q)) {
        writes.push({ q, b });
        return { id: 1, kind: b[4], title: b[2], note: b[5], topic: b[13], tags: b[14] };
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
    return list.map((s) => ({ meta: { changes: /UPDATE events/.test(s.q) ? 2 : 1 } }));
  };
  return { env: { DB: { prepare: (q: string) => stmt(q), batch } } as never, writes };
}

const status = async (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof PushError ? e.status : 500));

describe('店家類型錯誤直接改', () => {
  it('lets the reporter fix their own store type, and records it for the admin', async () => {
    const { env, writes } = envWith({ status: 'active', owner: 'dev1' });
    expect(await setStoreTypeDirect(env, 7, { type: 'venue' }, false, 'dev1', 'ip', 1000)).toEqual({ ok: true, changed: 2 });
    expect(writes.some((w) => /UPDATE events SET extra = json_set/.test(w.q) && w.q.includes("'$.type'") && w.b[0] === 'venue')).toBe(true);
    expect(writes.some((w) => /INSERT INTO manual_fixes/.test(w.q) && w.b.includes('venue'))).toBe(true);
    const audit = writes.find((w) => /INSERT INTO event_feedback/.test(w.q));
    expect(audit?.b).toContain(SELF_TYPE_NOTE);
    expect(audit?.b).toContain('venue');
  });
  it('lets the admin fix any store without a record', async () => {
    const { env, writes } = envWith({ status: 'active', owner: null });
    expect(await setStoreTypeDirect(env, 7, { type: 'cafe' }, true, null, 'ip', 1000)).toEqual({ ok: true, changed: 2 });
    expect(writes.some((w) => /INSERT INTO event_feedback/.test(w.q))).toBe(false);
  });
  it('refuses others, activities, other radars’ types, ended stores and too many fixes', async () => {
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { type: 'venue' }, false, 'dev2', 'ip', 1000))).toBe(403);
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { type: 'venue' }, false, null, 'ip', 1000))).toBe(400);
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1', kind: 'activity' }).env, 7, { type: 'venue' }, false, 'dev1', 'ip', 1000))).toBe(400);
    // 書店雷達不能選台派雷達的類型
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1', module: 'books' }).env, 7, { type: 'venue' }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1', module: 'books' }).env, 7, { type: 'used' }, false, 'dev1', 'ip', 1000))).toBe(200);
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { type: '咖啡' }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreTypeDirect(envWith({ status: 'ended', owner: 'dev1' }).env, 7, { type: 'venue' }, false, 'dev1', 'ip', 1000))).toBe(409);
    expect(await status(setStoreTypeDirect(envWith({}).env, 7, { type: 'venue' }, true, null, 'ip', 1000))).toBe(404);
    expect(await status(setStoreTypeDirect(envWith({ status: 'active', owner: 'dev1', fixes: 20 }).env, 7, { type: 'venue' }, false, 'dev1', 'ip', 1000))).toBe(429);
  });
});

describe('店家回報類型錯誤送管理者', () => {
  it('takes the store type key and names it in the push', async () => {
    const { env } = envWith({ status: 'active' });
    const { created } = await submitFeedback(env, 7, { kind: 'topic', topic: 'venue' }, 'dev2', 'ip', 1000);
    expect(created?.topic).toBe('venue');
    expect(feedbackMessage({ kind: 'topic', title: '角公園咖啡', note: null, topic: 'venue' }, 1).body).toBe('角公園咖啡｜應該是「場地租借」');
  });
  it('refuses activity topics for stores and store keys for activities', async () => {
    expect(await status(submitFeedback(envWith({ status: 'active' }).env, 7, { kind: 'topic', topic: '講座' }, 'dev2', 'ip', 1000))).toBe(400);
    expect(await status(submitFeedback(envWith({ status: 'active', kind: 'activity', module: 'current' }).env, 7, { kind: 'topic', topic: 'venue' }, 'dev2', 'ip', 1000))).toBe(400);
    expect(await status(submitFeedback(envWith({ status: 'active', kind: 'activity', module: 'current' }).env, 7, { kind: 'topic', topic: '講座' }, 'dev2', 'ip', 1000))).toBe(200);
    expect(await status(submitFeedback(envWith({ status: 'active', kind: 'giveaway', module: 'current' }).env, 7, { kind: 'topic', topic: '講座' }, 'dev2', 'ip', 1000))).toBe(400);
  });
});

describe('管理者補店家的營業時間', () => {
  const env = (kind = 'store') => {
    const writes: Array<{ q: string; b: unknown[] }> = [];
    const stmt = (q: string, b: unknown[] = []): { bind: (...x: unknown[]) => unknown; first: () => Promise<unknown>; run: () => Promise<unknown> } => ({
      bind: (...x: unknown[]) => stmt(q, x),
      async first() {
        return /FROM events WHERE id/.test(q) ? { post_id: 'night-v-1.taipai', place_text: '台北市中正區', kind } : null;
      },
      async run() {
        writes.push({ q, b });
        return { meta: { changes: 1 } };
      },
    });
    return { env: { DB: { prepare: (q: string) => stmt(q) } } as never, writes };
  };
  it('stores the text, the weekly slots and where it came from', async () => {
    const { env: e, writes } = env();
    expect(await setStoreHours(e, 7, '週二至週日 18:00–02:00，週一公休', 'OpenStreetMap', 1000)).toEqual({ changed: 1, hours: '週二至週日 18:00–02:00，週一公休' });
    const w = writes[0];
    expect(w.b[0]).toBe('週二至週日 18:00–02:00，週一公休');
    expect(JSON.parse(w.b[1] as string)).toContainEqual([2, 1080, 1560]);
    expect(w.b[2]).toBe('OpenStreetMap');
  });
  it('refuses hours it cannot read and non-stores', async () => {
    await expect(setStoreHours(env().env, 7, '看心情', null, 1000)).rejects.toThrow();
    expect((await setStoreHours(env('activity').env, 7, '每天 10:00–20:00', null, 1000)).changed).toBe(0);
  });
});

describe('店家營業時間直接改（回報的人和管理者）', () => {
  const gmaps = '星期一\n休息\n星期二\n16:00–23:00\n星期三\n16:00–23:00\n星期四\n16:00–23:00\n星期五\n16:00–23:00\n星期六\n15:00–23:00\n星期日\n15:00–23:00';
  it('lets the reporter fix their store’s hours (Google Maps format too) and records it', async () => {
    const { env, writes } = envWith({ status: 'active', owner: 'dev1' });
    expect(await setStoreHoursDirect(env, 7, { hours: gmaps }, false, 'dev1', 'ip', 1000)).toEqual({ ok: true, changed: 1, hours: '週二至週五 16:00–23:00，週六、週日 15:00–23:00，週一公休' });
    const upd = writes.find((w) => /UPDATE events SET extra = json_set/.test(w.q) && w.q.includes("'$.hours'"));
    expect(upd?.b[0]).toBe('週二至週五 16:00–23:00，週六、週日 15:00–23:00，週一公休');
    const audit = writes.find((w) => /INSERT INTO event_feedback/.test(w.q));
    expect(String(audit?.b[4])).toContain(SELF_HOURS_NOTE);
  });
  it('lets the admin fix any store without a record', async () => {
    const { env, writes } = envWith({ status: 'active', owner: null });
    expect(await setStoreHoursDirect(env, 7, { hours: '每天10點到20點' }, true, null, 'ip', 1000)).toEqual({ ok: true, changed: 1, hours: '每天 10:00–20:00' });
    expect(writes.some((w) => /INSERT INTO event_feedback/.test(w.q))).toBe(false);
  });
  it('refuses others, unreadable hours, activities and too many fixes', async () => {
    expect(await status(setStoreHoursDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { hours: '每天 10:00–20:00' }, false, 'dev2', 'ip', 1000))).toBe(403);
    expect(await status(setStoreHoursDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { hours: '看心情' }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreHoursDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { hours: '' }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreHoursDirect(envWith({ status: 'active', owner: 'dev1', kind: 'activity' }).env, 7, { hours: '每天 10:00–20:00' }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreHoursDirect(envWith({ status: 'active', owner: 'dev1', fixes: 20 }).env, 7, { hours: '每天 10:00–20:00' }, false, 'dev1', 'ip', 1000))).toBe(429);
  });
});

describe('店家的關鍵字（2026-11-30 回報問題可以加標籤）', () => {
  it('回報的人直接改整組：加的、拿掉的都算，記給管理者看，新加的記成候選', async () => {
    const { env, writes } = envWith({ status: 'active', owner: 'dev1', tags: ['咖啡', '甜點'] });
    expect(await setStoreTagsDirect(env, 7, { tags: ['#咖啡', '黑膠', '寵物友善!'] }, false, 'dev1', 'ip', 1000)).toEqual({ ok: true, changed: 2, tags: ['咖啡', '黑膠', '寵物友善'] });
    const upd = writes.find((w) => /UPDATE events SET extra = json_set/.test(w.q) && w.q.includes("'$.tags'"));
    expect(upd?.b[0]).toBe('["咖啡","黑膠","寵物友善"]');
    expect(writes.some((w) => /INSERT INTO manual_fixes/.test(w.q) && w.q.includes("'tags'") && w.b.includes('["咖啡","黑膠","寵物友善"]'))).toBe(true);
    const audit = writes.find((w) => /INSERT INTO event_feedback/.test(w.q));
    expect(audit?.b).toContain(`${SELF_TAGS_NOTE}：#咖啡 #黑膠 #寵物友善`);
    // 寵物友善是台派雷達寫死的常見詞，不用當候選
    const learned = writes.filter((w) => /INSERT INTO learned_tags/.test(w.q)).map((w) => w.b[1]);
    expect(learned).toEqual(['黑膠']);
  });
  it('全部拿掉也可以；管理者改任何一家都不記', async () => {
    const { env, writes } = envWith({ status: 'active', owner: null, tags: ['咖啡'] });
    expect(await setStoreTagsDirect(env, 7, { tags: [] }, true, null, 'ip', 1000)).toMatchObject({ changed: 2, tags: [] });
    expect(writes.find((w) => /UPDATE events SET extra/.test(w.q))?.b[0]).toBe('[]');
    expect(writes.some((w) => /INSERT INTO event_feedback/.test(w.q))).toBe(false);
  });
  it('其他人、活動、下架的、沒給關鍵字、改太多次都不行', async () => {
    expect(await status(setStoreTagsDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { tags: ['咖啡'] }, false, 'dev2', 'ip', 1000))).toBe(403);
    expect(await status(setStoreTagsDirect(envWith({ status: 'active', owner: 'dev1', kind: 'activity', module: 'current' }).env, 7, { tags: ['咖啡'] }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreTagsDirect(envWith({ status: 'ended', owner: 'dev1' }).env, 7, { tags: ['咖啡'] }, false, 'dev1', 'ip', 1000))).toBe(409);
    expect(await status(setStoreTagsDirect(envWith({ status: 'active', owner: 'dev1' }).env, 7, { tags: '咖啡' }, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(setStoreTagsDirect(envWith({ status: 'active', owner: 'dev1', fixes: 20 }).env, 7, { tags: ['咖啡'] }, false, 'dev1', 'ip', 1000))).toBe(429);
  });
  it('其他人送給管理者：存改好的整組，沒改、不是店家不收，通知寫改成什麼', async () => {
    const { created } = await submitFeedback(envWith({ status: 'active', tags: ['咖啡'] }).env, 7, { kind: 'tags', tags: ['咖啡', '#黑膠'] }, 'dev2', 'ip', 1000);
    expect(created?.tags).toBe('["咖啡","黑膠"]');
    expect(feedbackMessage({ kind: 'tags', title: '角公園咖啡', note: null, topic: null, tags: '["咖啡","黑膠"]' }, 1)).toMatchObject({ title: '新回報：關鍵字', body: '角公園咖啡｜關鍵字改成 #咖啡 #黑膠' });
    expect(await status(submitFeedback(envWith({ status: 'active', tags: ['咖啡', '黑膠'] }).env, 7, { kind: 'tags', tags: ['黑膠', '咖啡'] }, 'dev2', 'ip', 1000))).toBe(400);
    expect(await status(submitFeedback(envWith({ status: 'active', kind: 'activity', module: 'current' }).env, 7, { kind: 'tags', tags: ['咖啡'] }, 'dev2', 'ip', 1000))).toBe(400);
    expect(await status(submitFeedback(envWith({ status: 'active' }).env, 7, { kind: 'tags' }, 'dev2', 'ip', 1000))).toBe(400);
  });
  it('管理頁採用：沒改就用回報的人給的，整組換掉', async () => {
    const writes: Array<{ q: string; b: unknown[] }> = [];
    const stmt = (q: string, b: unknown[] = []): Record<string, unknown> => ({
      bind: (...x: unknown[]) => stmt(q, x),
      async first() {
        if (/FROM event_feedback WHERE id/.test(q)) return { id: 3, event_id: 7, post_id: 'link-abc.taipai', place_text: '台北市大安區', kind: 'tags', note: null, stop: null, stop_at: null, topic: null, tags: '["咖啡","黑膠"]' };
        if (/SELECT id FROM events WHERE \(id = \?/.test(q)) return { id: 7 };
        if (/SELECT e\.kind, e\.extra, p\.module/.test(q)) return { kind: 'store', extra: '{"tags":["咖啡"]}', module: 'taipai' };
        if (/SELECT post_id, place_text, kind FROM events WHERE id/.test(q)) return { post_id: 'link-abc.taipai', place_text: '台北市大安區', kind: 'store' };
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
    const batch = async (list: Array<{ q: string; b: unknown[] }>): Promise<unknown[]> => list.map(() => ({ meta: { changes: 1 } }));
    const env = { DB: { prepare: (q: string) => stmt(q), batch } } as never;
    expect(await applyFeedback(env, 3, { action: 'store_tags' }, 1000)).toMatchObject({ action: 'store_tags', changed: 1, tags: ['咖啡', '黑膠'] });
    expect(await applyFeedback(env, 3, { action: 'store_tags', tags: ['甜點'] }, 1000)).toMatchObject({ tags: ['甜點'] });
    expect(writes.some((w) => /UPDATE event_feedback SET status = 'resolved'/.test(w.q))).toBe(true);
  });
  it('重新判讀時同一個地點照樣用改過的關鍵字（全部拿掉的也是）', () => {
    const fix = (tags: string[]): ManualFix => ({ kind: 'tags', placeKey: '台北市大安區復興南路一段1號', atKey: 0, lat: null, lng: null, placeText: null, startAt: null, endAt: null, tags });
    const ex = () => ({ kind: 'store', title: '角公園咖啡', place_text: '台北市大安區 復興南路一段 1 號', place_query: null, start_at: null, end_at: null, extra: { type: 'cafe', tags: ['咖啡'] } }) as never as Parameters<typeof applyManualFixes>[0];
    const a = ex();
    applyManualFixes(a, [fix(['咖啡', '黑膠'])]);
    expect(a.extra).toEqual({ type: 'cafe', tags: ['咖啡', '黑膠'] });
    const b = ex();
    applyManualFixes(b, [fix([])]);
    expect(b.extra?.tags).toEqual([]);
    const c = ex();
    applyManualFixes(c, [{ ...fix(['黑膠']), placeKey: '別的地方' }]);
    expect(c.extra?.tags).toEqual(['咖啡']);
  });
});

describe('景點的照片不對（2026-12-02 回報問題加「照片不對」）', () => {
  /** 假的 R2：記下放了什麼 */
  const photos = () => {
    const put: Array<{ key: string; size: number; meta?: Record<string, string> }> = [];
    return { put, bucket: { put: async (key: string, b: Uint8Array, o?: { customMetadata?: Record<string, string> }) => void put.push({ key, size: b.byteLength, meta: o?.customMetadata }) } };
  };
  const withPhotos = (o: Parameters<typeof envWith>[0]) => {
    const { env, writes } = envWith({ module: 'sights', ...o });
    const p = photos();
    return { env: { ...(env as object), BOTTLE_PHOTOS: p.bucket } as never, writes, put: p.put };
  };
  it('回報的人直接拿掉：留記號、記給管理者看；管理者拿掉不記', async () => {
    const a = withPhotos({ status: 'active', owner: 'dev1' });
    expect(await removeSightPhotoDirect(a.env, 7, false, 'dev1', 'ip', 1000)).toEqual({ ok: true });
    expect(a.put).toEqual([{ key: 'sight/link-abc.taipai', size: 0, meta: { removed: '1' } }]);
    const audit = a.writes.find((w) => /INSERT INTO event_feedback/.test(w.q));
    expect(audit?.q).toContain("'photo'");
    expect(audit?.b).toContain(SELF_PHOTO_NOTE);
    const b = withPhotos({ status: 'active', owner: null });
    await removeSightPhotoDirect(b.env, 7, true, null, 'ip', 1000);
    expect(b.put).toHaveLength(1);
    expect(b.writes.some((w) => /INSERT INTO event_feedback/.test(w.q))).toBe(false);
  });
  it('其他人、不是景點、下架的、改太多次都不行', async () => {
    expect(await status(removeSightPhotoDirect(withPhotos({ status: 'active', owner: 'dev1' }).env, 7, false, 'dev2', 'ip', 1000))).toBe(403);
    expect(await status(removeSightPhotoDirect(withPhotos({ status: 'active', owner: 'dev1', module: 'taipai' }).env, 7, false, 'dev1', 'ip', 1000))).toBe(400);
    expect(await status(removeSightPhotoDirect(withPhotos({ status: 'ended', owner: 'dev1' }).env, 7, true, null, 'ip', 1000))).toBe(409);
    expect(await status(removeSightPhotoDirect(withPhotos({ status: 'active', owner: 'dev1', fixes: 20 }).env, 7, false, 'dev1', 'ip', 1000))).toBe(429);
  });
  it('其他人送給管理者；只有景點收', async () => {
    const { created } = await submitFeedback(withPhotos({ status: 'active' }).env, 7, { kind: 'photo', note: '這是國家人權博物館' }, 'dev2', 'ip', 1000);
    expect(created?.kind).toBe('photo');
    expect(feedbackMessage({ kind: 'photo', title: '安康接待室', note: null, topic: null, tags: null }, 1)).toMatchObject({ title: '新回報：照片不對', body: '安康接待室｜沒寫說明' });
    expect(await status(submitFeedback(withPhotos({ status: 'active', module: 'taipai' }).env, 7, { kind: 'photo' }, 'dev2', 'ip', 1000))).toBe(400);
  });
  it('管理頁按「拿掉照片」', async () => {
    const p = photos();
    const stmt = (q: string, b: unknown[] = []): Record<string, unknown> => ({
      bind: (...x: unknown[]) => stmt(q, x),
      async first() {
        if (/FROM event_feedback WHERE id/.test(q)) return { id: 3, event_id: 7, post_id: 'link-abc.sights', place_text: '新店區', kind: 'photo', note: null, stop: null, stop_at: null, topic: null, tags: null };
        return null;
      },
      async all() {
        return { results: [] };
      },
      async run() {
        return { meta: { changes: 1 } };
      },
    });
    const env = { DB: { prepare: (q: string) => stmt(q) }, BOTTLE_PHOTOS: p.bucket } as never;
    expect(await applyFeedback(env, 3, { action: 'photo' }, 1000)).toMatchObject({ ok: true, action: 'photo' });
    expect(p.put).toEqual([{ key: 'sight/link-abc.sights', size: 0, meta: { removed: '1' } }]);
  });
});

describe('市政問題結案（2026-12-10）', () => {
  it('marks every event of the issue closed and records it so re-judging keeps it', async () => {
    const { env, writes } = envWith({ status: 'active', module: 'party' });
    expect(await setIssueClosed(env, 7, true, 1000)).toBe(2);
    expect(writes.some((w) => /UPDATE events SET extra = json_set/.test(w.q) && w.q.includes("'$.closed_at'") && w.b[0] === 1000)).toBe(true);
    expect(writes.some((w) => /INSERT INTO manual_fixes/.test(w.q) && w.q.includes("'closed'") && w.b.includes(1000))).toBe(true);
  });
  it('reopens by removing the mark and the record', async () => {
    const { env, writes } = envWith({ status: 'active', module: 'party' });
    expect(await setIssueClosed(env, 7, false, 1000)).toBe(2);
    expect(writes.some((w) => /json_remove/.test(w.q) && w.q.includes("'$.closed_at'"))).toBe(true);
    expect(writes.some((w) => /DELETE FROM manual_fixes/.test(w.q) && w.q.includes("'closed'"))).toBe(true);
  });
  it('only works on the party radar issues', async () => {
    const { env, writes } = envWith({ status: 'active', module: 'taipai' });
    expect(await setIssueClosed(env, 7, true, 1000)).toBe(0);
    expect(writes).toEqual([]);
    expect(await setIssueClosed(envWith({ status: 'active', module: 'party', kind: 'activity' }).env, 7, true, 1000)).toBe(0);
  });
  it('re-judging keeps the closed mark', () => {
    const e = { kind: 'store', title: '某路口號誌故障', place_text: '台北市中正區某路口', place_query: null, start_at: null, end_at: null, confidence: 0.9, extra: { type: 'traffic' } } as never as Parameters<typeof applyManualFixes>[0];
    const fix: ManualFix = { kind: 'closed', placeKey: '台北市中正區某路口', atKey: 0, lat: null, lng: null, placeText: null, startAt: 1234, endAt: null };
    applyManualFixes(e, [fix]);
    expect(e.extra).toMatchObject({ type: 'traffic', closed_at: 1234 });
  });
});

/** 台派雷達：回報的人自己改也要先給管理者（2026-12-11 使用者說的），只有管理者直接改 */
describe('台派雷達只有管理者直接改', () => {
  it('refuses the reporter on the taipai radar and lets the admin through', async () => {
    const taipai = () => envWith({ status: 'active', owner: 'dev1', postModule: 'taipai' }).env;
    for (const r of [
      setStoreTypeDirect(taipai(), 7, { type: 'eat' }, false, 'dev1', 'ip', 1000),
      setStoreHoursDirect(taipai(), 7, { hours: '每天 10:00–20:00' }, false, 'dev1', 'ip', 1000),
      setStoreTagsDirect(taipai(), 7, { tags: ['咖啡'] }, false, 'dev1', 'ip', 1000),
    ]) {
      const e = await r.then(() => null, (x: unknown) => x);
      expect(e).toBeInstanceOf(PushError);
      expect((e as PushError).status).toBe(403);
      expect((e as Error).message).toContain('台派雷達只有管理者');
    }
    expect(await setStoreHoursDirect(taipai(), 7, { hours: '每天 10:00–20:00' }, true, null, 'ip', 1000)).toMatchObject({ ok: true, changed: 1 });
  });
  it('treats 公民雷達 the same way', async () => {
    const e = await setStoreTagsDirect(envWith({ status: 'active', owner: 'dev1', postModule: 'party' }).env, 7, { tags: ['坑洞'] }, false, 'dev1', 'ip', 1000).then(() => null, (x: unknown) => x);
    expect((e as PushError).status).toBe(403);
    expect((e as Error).message).toContain('公民雷達只有管理者');
  });
  it('still lets the reporter fix stores on other radars', async () => {
    const { env } = envWith({ status: 'active', owner: 'dev1', postModule: 'books' });
    expect(await setStoreHoursDirect(env, 7, { hours: '每天 10:00–20:00' }, false, 'dev1', 'ip', 1000)).toMatchObject({ ok: true, changed: 1 });
  });
});
