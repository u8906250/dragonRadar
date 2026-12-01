/**
 * 台派店家名單放到台派雷達（2026-12-01 使用者給一份 Threads 帳號名單的文件，說「有新的幫我加上地圖」）：
 * 名單只有店名、帳號、地區，地址是我用網路搜尋查的（不讀 Threads：robots.txt 不准程式讀），管理者一次送一批上來。
 * 一家一則貼文（source list，id list-代碼.taipai），原文連到 Threads 個人頁（只是連結，不去讀、排程也不重讀），
 * 位置照回報一樣用門牌查（查不到門牌退到路、區，標約略位置），營業時間寫資料來源（hours_from）。
 * 雷達上已經有同一家（附近、店名一樣）不再放；dry 只回報會怎樣、不寫入
 */
import type { Env } from './env';
import type { GeoPoint } from './geocode';
import { findSameStore, insertPlanned, locatePlaceForEvent, storePost } from './events';
import { isStoreTypeOf } from './stores';
import { STORE_DAYS, cleanHours, storeExtra } from './taipai';
import { HOURS_TEXT_MAX } from './hours';

/** 一次最多幾家（每家要查門牌，Nominatim 每秒一次） */
export const MAX_LIST_STORES = 20;

export interface ListStore {
  /** 這一家的代碼：帳號，同一個帳號有兩家店的加「-2」 */
  key: string;
  name: string;
  /** Threads 帳號（沒有 @）；沒有是 null */
  handle: string | null;
  address: string;
  type: string;
  hours: string | null;
  /** 營業時間的資料來源（「Google 地圖」） */
  hoursFrom: string | null;
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, max).join('') : '');

/** 送上來的每一家：要有代碼、店名、地址；帳號、代碼只收英數字和 . _ - */
export function cleanListStores(raw: unknown): ListStore[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { stores?: unknown }).stores) ? (raw as { stores: unknown[] }).stores : [];
  const out: ListStore[] = [];
  const seen = new Set<string>();
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const key = text(o.key, 40);
    const handle = text(o.handle, 30);
    const name = text(o.name, 40);
    const address = text(o.address, 120);
    if (!/^[A-Za-z0-9._-]+$/.test(key) || seen.has(key) || !name || !address || (handle && !/^[A-Za-z0-9._]+$/.test(handle))) continue;
    seen.add(key);
    out.push({ key, name, handle: handle || null, address, type: text(o.type, 20) || 'other', hours: cleanHours(o.hours, HOURS_TEXT_MAX), hoursFrom: text(o.hoursFrom, 40) || null });
    if (out.length >= MAX_LIST_STORES) break;
  }
  return out;
}

export const listPostId = (key: string): string => `list-${key}.taipai`;
export const listPermalink = (s: ListStore): string | null => (s.handle ? `https://www.threads.com/@${s.handle}` : null);
export function listPostText(s: ListStore): string {
  return `${s.name}${s.handle ? `（Threads @${s.handle}）` : ''}：台派店家名單上的店家（2026/12/01 管理者整理）。地址：${s.address}（網路搜尋查到的）`;
}

export interface ListImportResult {
  key: string;
  name: string;
  /** added 放上去了、duplicate 雷達上已經有同一家、exists 之前放過了、not_found 地址查不到、bad_type 類型不對 */
  result: 'added' | 'duplicate' | 'exists' | 'not_found' | 'bad_type';
  eventId?: number;
  dupOf?: number;
  lat?: number;
  lng?: number;
  /** 只查到路或區（雷達上畫虛線） */
  approxArea?: string | null;
}

export interface ListImportDeps {
  isType: (v: unknown) => v is string;
  existing: (postId: string) => Promise<number | null>;
  locate: (address: string) => Promise<{ point: GeoPoint | null; approxArea: string | null }>;
  findSame: (title: string, lat: number, lng: number, postId: string) => Promise<number | null>;
  insert: (postId: string, s: ListStore, at: { lat: number; lng: number; approxArea: string | null }) => Promise<{ eventId: number | null; dupOf: number | null }>;
}

/** POST /api/admin/stores/import { stores, dry } */
export async function importListStores(body: unknown, deps: ListImportDeps): Promise<{ results: ListImportResult[] }> {
  const dry = !!body && typeof body === 'object' && (body as { dry?: unknown }).dry === true;
  const results: ListImportResult[] = [];
  for (const s of cleanListStores(body)) {
    const base = { key: s.key, name: s.name };
    if (!deps.isType(s.type)) {
      results.push({ ...base, result: 'bad_type' });
      continue;
    }
    const postId = listPostId(s.key);
    const had = await deps.existing(postId);
    if (had !== null) {
      results.push({ ...base, result: 'exists', eventId: had });
      continue;
    }
    const { point, approxArea } = await deps.locate(s.address);
    if (!point) {
      results.push({ ...base, result: 'not_found' });
      continue;
    }
    const at = { lat: point.lat, lng: point.lng, approxArea };
    const dup = await deps.findSame(s.name, at.lat, at.lng, postId);
    if (dup !== null) {
      results.push({ ...base, result: 'duplicate', dupOf: dup, ...at });
      continue;
    }
    if (dry) {
      results.push({ ...base, result: 'added', ...at });
      continue;
    }
    const r = await deps.insert(postId, s, at);
    results.push(r.eventId !== null ? { ...base, result: 'added', eventId: r.eventId, ...at } : { ...base, result: 'duplicate', dupOf: r.dupOf ?? undefined, ...at });
  }
  return { results };
}

/** 實際寫入用的：台派雷達的店家類型、門牌定位、同一家店、寫貼文（標成判讀過，排程不會拿去給 AI 判讀）和店家 */
export function listImportDeps(env: Env, now: number): ListImportDeps {
  return {
    isType: (v: unknown): v is string => isStoreTypeOf('taipai', v),
    existing: async (postId) =>
      (await env.DB.prepare("SELECT id FROM events WHERE post_id = ? AND status IN ('upcoming', 'active') LIMIT 1").bind(postId).first<{ id: number }>())?.id ?? null,
    locate: (address) => locatePlaceForEvent(env, address, address, Date.now() + 20_000),
    findSame: (title, lat, lng, postId) => findSameStore(env, title, lat, lng, postId, 'taipai'),
    insert: async (postId, s, at) => {
      await storePost(env, { id: postId, username: s.handle, text: listPostText(s), permalink: listPermalink(s), posted_at: now, keyword: null, source: 'list', module: 'taipai' }, now);
      await env.DB.prepare('UPDATE posts SET processed_at = ? WHERE id = ?').bind(now, postId).run();
      const r = await insertPlanned(env, postId, {
        kind: 'store',
        title: s.name,
        item: null,
        start_at: now,
        end_at: now + STORE_DAYS * 86400,
        place_text: s.address,
        place_query: s.address,
        lat: at.lat,
        lng: at.lng,
        confidence: 1,
        all_day: false,
        spot: false,
        approx_area: at.approxArea,
        end_open: true,
        until_open: false,
        weekdays: null,
        tz: null,
        extra: JSON.stringify({ ...storeExtra(s.type, s.hours), ...(s.hours && s.hoursFrom ? { hours_from: s.hoursFrom } : {}) }),
      }, now);
      if (r.event) return { eventId: r.event.id, dupOf: null };
      await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postId).run();
      const dup = /^duplicate_of_(\d+)$/.exec(r.reason);
      return { eventId: null, dupOf: dup ? Number(dup[1]) : null };
    },
  };
}
