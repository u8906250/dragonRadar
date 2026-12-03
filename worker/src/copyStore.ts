/**
 * 管理者把店家複製到其他雷達（2026-12-03 使用者說台派雷達、活動雷達加「複製到其他雷達」，例如寵物友善；
 * 選了只有管理者、有貼文連結的照目標雷達的規則重新判讀（網頁直接用回報那套），沒有連結的店家直接複製）：
 * 這裡是「直接複製」：名單、市民之夜、手動新增、個人頁這些沒有可以重新判讀的貼文的店家，
 * 店名、地點、位置、營業時間原封不動放到目標雷達，類型由管理者選。
 * 一家一則貼文（source copy，id copy-原本的 event id.目標雷達），原文連結照原本的，寫明是從哪個雷達複製的；
 * 標成判讀過（排程不會拿去給 AI 判讀）。目標雷達上已經有同一家（附近、店名一樣）不再放
 */
import type { Env } from './env';
import { findSameStore, insertPlanned, parseExtra, storePost } from './events';
import { isModule, type ModuleId } from './modules';
import { ReportError } from './reports';
import { isStoreTypeOf } from './stores';
import { STORE_DAYS, storeExtra } from './taipai';

/** 可以複製店家過去的雷達（有店家類型的） */
export const COPY_STORE_TARGETS: ReadonlyArray<ModuleId> = ['taipai', 'dog', 'books', 'food', 'sights'];

const MODULE_NAMES: Partial<Record<ModuleId, string>> = { current: '活動雷達', taipai: '台派雷達', dog: '寵物友善', books: '書店雷達', food: '美食雷達', sights: '景點雷達' };

export const copyPostId = (eventId: number, module: ModuleId): string => `copy-${eventId}.${module}`;

interface SourceRow {
  id: number;
  kind: string;
  title: string;
  place_text: string | null;
  place_query: string | null;
  lat: number | null;
  lng: number | null;
  approx_area: string | null;
  extra: string | null;
  post_id: string;
  username: string | null;
  permalink: string | null;
  module: string | null;
}

export interface CopyResult {
  /** added 放上去了、exists 之前複製過了、duplicate 那個雷達上已經有同一家 */
  result: 'added' | 'exists' | 'duplicate';
  eventId?: number;
  dupOf?: number;
}

/** POST /api/admin/events/:id/copy { module, type } */
export async function copyStore(env: Env, eventId: number, body: unknown, now: number): Promise<CopyResult> {
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const module = o.module;
  if (!isModule(module) || !COPY_STORE_TARGETS.includes(module)) throw new ReportError(400, '這個雷達不能放店家');
  if (!isStoreTypeOf(module, o.type)) throw new ReportError(400, '請選這個雷達的店家類型');
  const src = await env.DB.prepare(
    `SELECT e.id, e.kind, e.title, e.place_text, e.place_query, e.lat, e.lng, e.approx_area, e.extra, e.post_id, p.username, p.permalink, p.module
     FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id = ? AND e.status IN ('upcoming', 'active')`,
  )
    .bind(eventId)
    .first<SourceRow>();
  if (!src) throw new ReportError(404, '找不到這家店，可能已經下架了');
  if (src.kind !== 'store') throw new ReportError(400, '只有店家可以直接複製；活動請用原貼文重新判讀');
  if ((src.module ?? 'current') === module) throw new ReportError(400, '已經在這個雷達上了');
  if (src.lat === null || src.lng === null) throw new ReportError(400, '這家店還沒有位置，先標好位置再複製');
  const postId = copyPostId(eventId, module);
  const had = await env.DB.prepare("SELECT id FROM events WHERE post_id = ? AND status IN ('upcoming', 'active') LIMIT 1").bind(postId).first<{ id: number }>();
  if (had) return { result: 'exists', eventId: had.id };
  const dup = await findSameStore(env, src.title, src.lat, src.lng, postId, module);
  if (dup !== null) return { result: 'duplicate', dupOf: dup };
  const old = parseExtra(src.extra) ?? {};
  const hours = typeof old.hours === 'string' ? old.hours : null;
  const place = src.place_text ?? src.place_query ?? '';
  const from = MODULE_NAMES[(src.module ?? 'current') as ModuleId] ?? '其他雷達';
  const day = new Date((now + 8 * 3600) * 1000).toISOString().slice(0, 10).replaceAll('-', '/');
  await storePost(
    env,
    { id: postId, username: src.username, text: `${src.title}：管理者從${from}複製過來的店家（${day}）。地點：${place}`, permalink: src.permalink, posted_at: now, keyword: null, source: 'copy', module },
    now,
  );
  await env.DB.prepare('UPDATE posts SET processed_at = ? WHERE id = ?').bind(now, postId).run();
  const r = await insertPlanned(
    env,
    postId,
    {
      kind: 'store',
      title: src.title,
      item: null,
      start_at: now,
      end_at: now + STORE_DAYS * 86400,
      place_text: place,
      place_query: src.place_query ?? place,
      lat: src.lat,
      lng: src.lng,
      confidence: 1,
      all_day: false,
      spot: false,
      approx_area: src.approx_area,
      end_open: true,
      until_open: false,
      weekdays: null,
      tz: null,
      // 營業時間照原本的（讀好的時段重讀一次）；資料來源、關鍵字也帶過去；
      // 細類（2026-12-03 使用者說餐廳、美容分細類）是那個雷達、選的類型也有的才帶（台派的義式餐廳複製到寵物友善的餐廳）
      extra: JSON.stringify({
        ...storeExtra(o.type, hours, { [o.type as string]: '' }, old.sub, module),
        ...(typeof old.hours_from === 'string' && hours ? { hours_from: old.hours_from } : {}),
        ...(Array.isArray(old.tags) ? { tags: old.tags } : {}),
      }),
    },
    now,
  );
  if (r.event) return { result: 'added', eventId: r.event.id };
  await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postId).run();
  const d = /^duplicate_of_(\d+)$/.exec(r.reason);
  return { result: 'duplicate', dupOf: d ? Number(d[1]) : undefined };
}
