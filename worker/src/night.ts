/**
 * 市民之夜的直播派對地點（2026-11-27 只限今晚，使用者說的）：選前之夜直播派對地圖（storemap.puma.taipei）公開的 venues.json，
 * 店家觀看點（shop）和議員服務處（office）。伺服器到晚上 10 點前每 30 分鐘讀一次（排程每 10 分鐘跑，過 30 分鐘才再讀）存在 settings，
 * 網頁點洋流總部時跟 /api/night-venues 拿，星星從總部飛散到各個地點；10 點後不再讀、也不回傳
 */
import type { Env } from './env';
import { findSameStore, insertPlanned, storePost } from './events';
import { isStoreTypeOf } from './stores';
import { STORE_DAYS, storeExtra } from './taipai';

export const NIGHT_SRC = 'https://storemap.puma.taipei/storage/night/venues.json';
/** 直播派對地圖自己到點全部關閉（選罷法 22:00） */
export const NIGHT_END = Date.parse('2026-11-27T22:00:00+08:00') / 1000;
const NIGHT_EVERY_SEC = 30 * 60;
const NIGHT_KEY = 'night:venues';
const MAX_VENUES = 1000;

export interface NightVenue {
  id: string;
  type: 'shop' | 'office';
  name: string;
  area: string;
  address: string;
  capacity: string;
  note: string;
  lat: number;
  lng: number;
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, max).join('') : typeof v === 'number' && Number.isFinite(v) ? String(v).slice(0, max) : '');

/** venues.json 的每個地點：要有名稱、在台灣附近的座標；型別不認得的當觀看點 */
export function cleanVenues(raw: unknown): NightVenue[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { venues?: unknown }).venues) ? ((raw as { venues: unknown[] }).venues) : [];
  const out: NightVenue[] = [];
  const seen = new Set<string>();
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = text(o.id, 40);
    const name = text(o.name, 60);
    const lat = Number(o.lat);
    const lng = Number(o.lng);
    if (!id || !name || seen.has(id) || !(lat > 21 && lat < 27 && lng > 118 && lng < 123)) continue;
    seen.add(id);
    out.push({ id, type: o.type === 'office' ? 'office' : 'shop', name, area: text(o.area, 10), address: text(o.address, 120), capacity: text(o.capacity, 20), note: text(o.note, 120), lat, lng });
    if (out.length >= MAX_VENUES) break;
  }
  return out;
}

/** 排程：10 點前、上次讀超過 30 分鐘（或還沒讀過）才讀；回傳讀到幾個（沒讀是 null） */
export async function syncNightVenues(env: Env, now: number): Promise<number | null> {
  if (now >= NIGHT_END) return null;
  const row = await env.DB.prepare('SELECT updated_at FROM settings WHERE key = ?').bind(NIGHT_KEY).first<{ updated_at: number }>();
  if (row && now - row.updated_at < NIGHT_EVERY_SEC - 60) return null;
  const res = await fetch(`${NIGHT_SRC}?b=${Math.floor(now / NIGHT_EVERY_SEC)}`, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)', accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`night venues HTTP ${res.status}`);
  const venues = cleanVenues(await res.json());
  // 讀到空的（對方暫時出錯）不蓋掉上一次的
  if (venues.length === 0) return 0;
  await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(NIGHT_KEY, JSON.stringify(venues), now)
    .run();
  return venues.length;
}

/** 管理者從本機讀好送上來（伺服器讀不到時的備用）：POST /api/admin/night-venues { venues } */
export async function storeNightVenues(env: Env, raw: unknown, now: number): Promise<number> {
  if (now >= NIGHT_END) return 0;
  const venues = cleanVenues(raw);
  if (venues.length === 0) return 0;
  await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(NIGHT_KEY, JSON.stringify(venues), now)
    .run();
  return venues.length;
}

/** GET /api/night-venues：還沒讀過就先讀一次；10 點後回傳空的 */
export async function nightVenues(env: Env, now: number): Promise<{ venues: NightVenue[]; fetchedAt: number | null; endAt: number; source: string; error?: string }> {
  const empty = { venues: [], fetchedAt: null, endAt: NIGHT_END, source: 'https://storemap.puma.taipei/' };
  if (now >= NIGHT_END) return empty;
  let row = await env.DB.prepare('SELECT value, updated_at FROM settings WHERE key = ?').bind(NIGHT_KEY).first<{ value: string; updated_at: number }>();
  if (!row) {
    // 還沒讀過：先讀一次（讀不到把原因帶回去，例如對方擋了）
    const error = await syncNightVenues(env, now).then(
      () => null,
      (e) => String(e).slice(0, 200),
    );
    row = await env.DB.prepare('SELECT value, updated_at FROM settings WHERE key = ?').bind(NIGHT_KEY).first<{ value: string; updated_at: number }>();
    if (!row) return error ? { ...empty, error } : empty;
  }
  let venues: NightVenue[] = [];
  try {
    venues = cleanVenues({ venues: JSON.parse(row.value) });
  } catch {
    venues = [];
  }
  return { ...empty, venues, fetchedAt: row.updated_at };
}

/** 管理者：存著的直播派對地點（過了 10 點也讀得到，市民之夜結束後放到台派雷達用） */
export async function storedNightVenues(env: Env): Promise<{ venues: NightVenue[]; fetchedAt: number | null }> {
  const row = await env.DB.prepare('SELECT value, updated_at FROM settings WHERE key = ?').bind(NIGHT_KEY).first<{ value: string; updated_at: number }>();
  if (!row) return { venues: [], fetchedAt: null };
  try {
    return { venues: cleanVenues({ venues: JSON.parse(row.value) }), fetchedAt: row.updated_at };
  } catch {
    return { venues: [], fetchedAt: row.updated_at };
  }
}

/** 市民之夜那天的店家觀看點放到台派雷達的貼文：一家一則（source night），貼文內容寫來源 */
export const nightPostId = (venueId: string): string => `night-${venueId.replace(/[^A-Za-z0-9_-]/g, '')}.taipai`;
export const NIGHT_MAP_URL = 'https://storemap.puma.taipei/';
export function nightPostText(v: NightVenue): string {
  return `${v.name}：2026/11/27 市民之夜（選前之夜）直播派對的店家觀看點${v.capacity ? `，可容納 ${v.capacity}` : ''}。地址：${v.address || v.area}。資料：選前之夜直播派對地圖（洋流好店）`;
}

export interface NightImportResult {
  id: string;
  name: string;
  /** added 放上去了、duplicate 雷達上已經有同一家、exists 之前放過了、skipped 管理者跳過、bad_type 類型不對 */
  result: 'added' | 'duplicate' | 'exists' | 'skipped' | 'bad_type';
  eventId?: number;
  dupOf?: number;
}

/**
 * 市民之夜直播派對的店家觀看點放到台派雷達（2026-11-29 使用者說的）：存著的最後一份地點裡的店家（議員服務處不放），
 * 類型照管理者給的（{ types: { 地點 id: 店家類型 key } }，沒給的是其他），skip 的不放，營業時間不知道，關鍵字 #市民之夜；
 * 雷達上已經有同一家店（附近、店名一樣）不再放。dry 只回報會怎樣、不寫入
 */
export async function importNightShops(
  env: Env,
  body: unknown,
  now: number,
  deps: {
    isType: (v: unknown) => v is string;
    findSame: (title: string, lat: number, lng: number, postId: string) => Promise<number | null>;
    insert: (postId: string, v: NightVenue, type: string, postedAt: number) => Promise<{ eventId: number | null; dupOf: number | null }>;
  },
): Promise<{ fetchedAt: number | null; results: NightImportResult[] }> {
  const b = (body ?? {}) as { types?: Record<string, unknown>; skip?: unknown; dry?: unknown };
  const types = b.types && typeof b.types === 'object' ? b.types : {};
  const skip = new Set(Array.isArray(b.skip) ? b.skip.filter((x): x is string => typeof x === 'string') : []);
  const dry = b.dry === true;
  const { venues, fetchedAt } = await storedNightVenues(env);
  const results: NightImportResult[] = [];
  for (const v of venues) {
    if (v.type !== 'shop') continue;
    const base = { id: v.id, name: v.name };
    if (skip.has(v.id)) {
      results.push({ ...base, result: 'skipped' });
      continue;
    }
    const type = types[v.id] ?? 'other';
    if (!deps.isType(type)) {
      results.push({ ...base, result: 'bad_type' });
      continue;
    }
    const postId = nightPostId(v.id);
    const had = await env.DB.prepare("SELECT e.id FROM events e WHERE e.post_id = ? AND e.status IN ('upcoming', 'active') LIMIT 1").bind(postId).first<{ id: number }>();
    if (had) {
      results.push({ ...base, result: 'exists', eventId: had.id });
      continue;
    }
    if (dry) {
      const dup = await deps.findSame(v.name, v.lat, v.lng, postId);
      results.push(dup !== null ? { ...base, result: 'duplicate', dupOf: dup } : { ...base, result: 'added' });
      continue;
    }
    const r = await deps.insert(postId, v, type, fetchedAt ?? now);
    results.push(r.eventId !== null ? { ...base, result: 'added', eventId: r.eventId } : { ...base, result: 'duplicate', dupOf: r.dupOf ?? undefined });
  }
  return { fetchedAt, results };
}

/** 實際寫入用的：台派雷達的店家類型、同一家店、寫貼文（標成判讀過，排程不會再拿去給 AI 判讀）和店家 */
export function nightImportDeps(env: Env, now: number): Parameters<typeof importNightShops>[3] {
  return {
    isType: (v: unknown): v is string => isStoreTypeOf('taipai', v),
    findSame: (title, lat, lng, postId) => findSameStore(env, title, lat, lng, postId, 'taipai'),
    insert: async (postId, v, type, postedAt) => {
      const place = v.address || v.area;
      await storePost(env, { id: postId, username: null, text: nightPostText(v), permalink: NIGHT_MAP_URL, posted_at: postedAt, keyword: null, source: 'night', module: 'taipai' }, now);
      await env.DB.prepare('UPDATE posts SET processed_at = ? WHERE id = ?').bind(now, postId).run();
      const r = await insertPlanned(env, postId, {
        kind: 'store',
        title: v.name,
        item: null,
        start_at: now,
        end_at: now + STORE_DAYS * 86400,
        place_text: place,
        place_query: place,
        lat: v.lat,
        lng: v.lng,
        confidence: 1,
        all_day: false,
        spot: false,
        approx_area: null,
        end_open: true,
        until_open: false,
        weekdays: null,
        tz: null,
        extra: JSON.stringify({ ...storeExtra(type, null), tags: ['市民之夜'] }),
      }, now);
      if (r.event) return { eventId: r.event.id, dupOf: null };
      // 雷達上已經有同一家：這則貼文不留
      await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postId).run();
      const dup = /^duplicate_of_(\d+)$/.exec(r.reason);
      return { eventId: null, dupOf: dup ? Number(dup[1]) : null };
    },
  };
}
