/**
 * 問題回報：大家在詳細資料按「回報問題」（地點錯誤、時間錯誤…），推到管理者的手機，管理頁列出來、標成已處理。
 * 回報的內容只有管理者看得到；存裝置代碼與 IP 的加鹽雜湊（限制次數、同一個人同一則同一種問題只算一次），30 天後刪除。
 */
import type { Env } from './env';
import { ADDRESS_BUDGET_MS, findRouteStop, getPost, locateTypedPlace, MAX_FUTURE_SEC, OPEN_END_SEC, PLACE_MAX, removeRouteStop, reprocessPost, ROUTE_KEEP_SEC, setEventPlace, setEventTime, setManualTitle, setRouteStopPlace, setRouteStopTime, setStoreHours, setStoreTags, setStoreType, setTopic, tagsOf, takeDown } from './events';
import { cleanTags } from './extract';
import { learnTags, manualTags } from './learnedTags';
import { formatHours, HOURS_TEXT_MAX, parseHours, stripInvisible } from './hours';
import { moduleOf } from './modules';
import { parseSubscription, PushError, sendPush, type PushMessage } from './push';
import { customTypes, loadCustomTypes } from './customTypes';
import { isStoreTypeOf, storeTypeName, storeTypesOf } from './stores';
import { isSubOf, subTypeName } from './subtypes';
import { removeSightPhoto } from './sightPhotos';

export const FEEDBACK_KINDS = {
  location: '地點錯誤',
  time: '時間錯誤',
  content: '標題或內容錯誤',
  /** 活動、店家的類型錯了（回報時要選正確的類型：活動是 FEEDBACK_TOPICS，店家是那個雷達的店家類型 key） */
  topic: '類型錯誤',
  not_event: '不是發放或活動',
  duplicate: '重複',
  /** 車掃的一站沒有了、取消了（回報時要選哪一站） */
  remove_stop: '刪除這一站',
  /** 店家的關鍵字（台派、書店、美食品味；回報時給改好的整組關鍵字 tags） */
  tags: '關鍵字',
  /** 景點的照片不是這個景點（景點雷達；照片是回報貼文的第一張圖，不一定拍的是這個景點） */
  photo: '照片不對',
  other: '其他',
} as const;
export type FeedbackKind = keyof typeof FEEDBACK_KINDS;

/** 「類型錯誤」可以選的類型：跟網頁 topic-icons.ts 的 TOPIC_TYPES（類型按鈕、地圖小圖示）一樣 */
export const FEEDBACK_TOPICS = ['發放', '造勢', '講座', '表演', '市集', '工作坊', '遊行', '展覽', '志工', '聯誼', '比賽'] as const;
/** 活動類型：內建的加上管理者新增的（customTypes.ts） */
export const feedbackTopics = (): string[] => [...FEEDBACK_TOPICS, ...customTypes('activity').map((t) => t.label)];
const isTopic = (v: unknown): v is string => typeof v === 'string' && feedbackTopics().includes(v);
/** 類型對不上時重讀一次管理者新增的類型（別的 isolate 剛新增的，這裡 30 秒內還沒讀到）再看 */
async function freshType(env: Env, ok: () => boolean): Promise<boolean> {
  if (ok()) return true;
  await loadCustomTypes(env, true);
  return ok();
}

const NOTE_MAX = 200;
/** 每小時最多回報幾次：有裝置代碼的照裝置算，IP 寬一點（同一個網路很多人） */
const PER_DEVICE_PER_HOUR = 10;
const PER_IP_PER_HOUR = 30;
const PER_IP_NO_DEVICE_PER_HOUR = 10;

export interface FeedbackResult {
  ok: true;
  /** 同一個人已經回報過這則的同一種問題 */
  duplicate: boolean;
}

const isKind = (v: unknown): v is FeedbackKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(FEEDBACK_KINDS, v);

/** 「25.0478, 121.5170」這種座標（Google 地圖按右鍵複製的格式）；不是座標回傳 null */
export function parseLatLng(s: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,，]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * 管理者給的新位置：有 lat、lng（在小地圖上標的）就用標的，place 當地點名稱；沒有就照 place 查
 * （地址、店名照修改表單「查地點」的方式，查到約略位置不算；或「緯度, 經度」）。placeText 是 null 時地點名稱不變。
 * stores：活動雷達的，也參考台派雷達的店家
 */
async function newPlace(env: Env, rawPlace: unknown, lat: unknown, lng: unknown, what: string, stores = false): Promise<{ point: { lat: number; lng: number }; placeText: string | null }> {
  const place = cleanNote(rawPlace);
  const coord = place ? parseLatLng(place) : null;
  const pinned = pinOf(lat, lng);
  let point = pinned ?? coord;
  if (!point && place) {
    const r = await locateTypedPlace(env, place, Date.now() + ADDRESS_BUDGET_MS, stores);
    if (!r.point) throw new PushError(400, '查不到這個地點，請寫完整地址，或貼 Google 地圖的座標（例如 25.0478, 121.5170）');
    if (r.approxArea) throw new PushError(400, `只查到約略位置（${r.approxArea}），請寫完整地址，或貼 Google 地圖的座標`);
    point = { lat: r.point.lat, lng: r.point.lng };
  }
  if (!point) throw new PushError(400, `請寫${what}的地點，或在地圖上標位置`);
  return { point, placeText: coord ? null : place };
}

/** 地圖上標的位置：兩個都是範圍內的數字才算 */
export function pinOf(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** 整理備註：去掉看不見的字元、頭尾空白、連續空白，最多 max 字；沒寫是 null */
export function cleanNote(v: unknown, max = NOTE_MAX): string | null {
  if (typeof v !== 'string') return null;
  const t = [...stripInvisible(v).replace(/\s+/g, ' ').trim()].slice(0, max).join('');
  return t.length > 0 ? t : null;
}

async function countSince(env: Env, col: 'device' | 'ip', value: string, since: number): Promise<number> {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM event_feedback WHERE ${col} = ? AND created_at > ?`).bind(value, since).first<{ n: number }>();
  return r?.n ?? 0;
}

/**
 * 回報一則事件的問題：{ kind, note, stop?, stopAt?, topic?, sub? }；回傳要推給管理者的那一筆（重複的不推）。
 * 類型錯誤要選正確的類型（topic）：活動選活動類型，台派、書店雷達的店家選那個雷達的店家類型 key；
 * 店家可以一起選細類（sub，2026-12-03 使用者說餐廳、美容分細類），不是那個類型的細類不收。
 * 車掃可以指定哪一站（stop 是那一站的標題、stopAt 預計經過時間）：記在 stop、stop_at，
 * 標題、地點寫那一站的；那一站在雷達上有點就掛在那個點，沒有（只有約略位置、已經經過）就掛在回報的那一則
 */
export async function submitFeedback(
  env: Env,
  eventId: number,
  body: unknown,
  device: string | null,
  ip: string,
  now: number,
): Promise<{ result: FeedbackResult; created: FeedbackRow | null }> {
  const b = (body ?? {}) as { kind?: unknown; note?: unknown; stop?: unknown; stopAt?: unknown; lat?: unknown; lng?: unknown; topic?: unknown; sub?: unknown; tags?: unknown };
  if (!isKind(b.kind)) throw new PushError(400, '請選擇問題類型');
  if (b.kind === 'tags' && !Array.isArray(b.tags)) throw new PushError(400, '請給改好的關鍵字');
  // 時間錯誤常貼整週的營業時間（Google 地圖中文版一週兩段的超過 200 字）
  const note = cleanNote(b.note, b.kind === 'time' ? HOURS_TEXT_MAX : NOTE_MAX);
  if (b.kind === 'other' && !note) throw new PushError(400, '選「其他」請寫一下是什麼問題');
  if (b.kind === 'topic' && typeof b.topic !== 'string') throw new PushError(400, '請選正確的類型');
  const ev = await env.DB.prepare('SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.extra, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; kind: string; title: string; place_text: string; extra?: string | null; module: string | null }>();
  if (!ev) throw new PushError(404, '找不到這個發放或活動，可能已經下架了');
  // 關鍵字：店家才有（台派、書店、美食品味），給的是改好的整組（可以加也可以拿掉）
  const tags = b.kind === 'tags' ? cleanTags(b.tags as unknown[]) : null;
  if (tags !== null) {
    if (ev.kind !== 'store') throw new PushError(400, '只有店家可以回報關鍵字');
    if (sameTags(tags, tagsOf(ev.extra))) throw new PushError(400, '關鍵字沒有改');
  }
  if (b.kind === 'photo' && (ev.kind !== 'store' || moduleOf(ev.module) !== 'sights')) throw new PushError(400, '只有景點的照片可以回報照片不對');
  const topic = b.kind === 'topic' ? (b.topic as string) : null;
  if (topic !== null) {
    if (ev.kind !== 'activity' && ev.kind !== 'store') throw new PushError(400, '這一則沒有類型');
    if (!(await freshType(env, () => (ev.kind === 'store' ? isStoreTypeOf(moduleOf(ev.module), topic) : isTopic(topic))))) throw new PushError(400, '請選正確的類型');
  }
  // 店家一起選的細類（2026-12-03）：要是這個雷達、選的類型的細類
  const sub = topic !== null && ev.kind === 'store' && isSubOf(moduleOf(ev.module), topic, b.sub) ? b.sub : null;
  const stopTitle = typeof b.stop === 'string' ? [...b.stop.trim()].slice(0, 120).join('') : '';
  const stopAt = Number.isSafeInteger(b.stopAt) ? (b.stopAt as number) : null;
  const stop = stopTitle ? await findRouteStop(env, ev.post_id, stopTitle, stopAt) : null;
  if (stopTitle && !stop) throw new PushError(404, '找不到這一站，路線可能更新過了，請重新整理再試');
  if (b.kind === 'remove_stop' && !stop) throw new PushError(400, '請選擇要刪除哪一站');
  // 地點錯誤：在小地圖上標的正確位置（選填，管理者確認後才改）
  const pin = b.kind === 'location' ? pinOf(b.lat, b.lng) : null;
  // 沒有確切位置的站回報地點：沒寫在哪裡、也沒標，就沒辦法放上雷達
  if (b.kind === 'location' && stop && stop.lat === null && !note && !pin) throw new PushError(400, `請寫「${stop.name}」在哪裡（地址或店名），或在地圖上標出來`);
  // 那一站在雷達上的點
  const stopEvent = stop
    ? await env.DB.prepare(
        `SELECT id FROM events WHERE post_id = ? AND title = ? AND status IN ('upcoming', 'active', 'unlocated')${stop.at !== null ? ' AND start_at <= ? AND end_at >= ?' : ''} LIMIT 1`,
      )
        .bind(ev.post_id, stop.title, ...(stop.at !== null ? [stop.at, stop.at] : []))
        .first<{ id: number }>()
    : null;
  const targetId = stopEvent?.id ?? ev.id;

  const hour = now - 3600;
  if (device && (await countSince(env, 'device', device, hour)) >= PER_DEVICE_PER_HOUR) throw new PushError(429, '回報太頻繁了，請過一陣子再試');
  if ((await countSince(env, 'ip', ip, hour)) >= (device ? PER_IP_PER_HOUR : PER_IP_NO_DEVICE_PER_HOUR)) throw new PushError(429, '回報太頻繁了，請過一陣子再試');

  // 同一個人（沒有裝置代碼就看 IP）同一則（車掃的同一站）同一種問題只算一次
  const dup = await env.DB.prepare(
    `SELECT 1 AS ok FROM event_feedback WHERE event_id = ? AND kind = ? AND COALESCE(stop, '') = ? AND ${device ? 'device = ?' : 'device IS NULL AND ip = ?'}`,
  )
    .bind(targetId, b.kind, stop?.title ?? '', device ?? ip)
    .first<{ ok: number }>();
  if (dup) return { result: { ok: true, duplicate: true }, created: null };

  const row = await env.DB.prepare(
    `INSERT INTO event_feedback (event_id, post_id, title, place_text, kind, note, device, ip, status, created_at, stop, stop_at, pin_lat, pin_lng, topic, tags, sub)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, event_id, post_id, title, place_text, kind, note, status, created_at, resolved_at, stop, stop_at, pin_lat, pin_lng, topic, tags, sub`,
  )
    .bind(targetId, ev.post_id, stop?.title ?? ev.title, stop ? (stop.place ?? stop.name) : ev.place_text, b.kind, note, device, ip, now, stop?.title ?? null, stop?.at ?? null, pin?.lat ?? null, pin?.lng ?? null, topic, tags ? JSON.stringify(tags) : null, sub)
    .first<FeedbackRow>();
  return { result: { ok: true, duplicate: false }, created: row };
}

/** 回報的人自己移位置、改類型：每小時各最多幾次（同一個裝置或帳號） */
const MOVES_PER_HOUR = 20;
/** 回報的人自己移的位置記一筆已處理的地點錯誤（管理頁看得到誰移了、移到哪） */
export const SELF_MOVE_NOTE = '回報的人直接在雷達上移了位置';
/** 回報的人自己改的店家類型記一筆已處理的類型錯誤（管理頁看得到誰改了、改成什麼） */
export const SELF_TYPE_NOTE = '回報的人直接改了類型';
/** 回報的人自己改的營業時間記一筆已處理的時間錯誤，後面接改成的營業時間 */
export const SELF_HOURS_NOTE = '回報的人直接改了營業時間';
/** 回報的人自己改的關鍵字記一筆已處理的關鍵字回報，後面接改成的關鍵字 */
export const SELF_TAGS_NOTE = '回報的人直接改了關鍵字';
/** 回報的人自己拿掉的景點照片記一筆已處理的照片不對 */
export const SELF_PHOTO_NOTE = '回報的人直接拿掉了照片';

/** 兩組關鍵字一樣（不管順序） */
const sameTags = (a: string[], b: string[]): boolean => a.length === b.length && a.every((t) => b.includes(t));
/** 關鍵字寫成「#咖啡 #甜點」；全部拿掉寫「（全部拿掉）」 */
export const tagsText = (tags: string[]): string => (tags.length ? tags.map((t) => `#${t}`).join(' ') : '（全部拿掉）');

/** 這則貼文是這個裝置（或帳號）回報的（回報紀錄 30 天內） */
async function reportedBy(env: Env, postId: string, device: string): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 AS ok FROM submissions WHERE post_id = ? AND device = ? LIMIT 1').bind(postId, device).first<{ ok: number }>());
}

/**
 * 台派雷達（2026-12-11 使用者說回報的人自己改也要先給管理者審核）：只有管理者可以直接改位置、類型、營業時間、關鍵字，
 * 回報的人也跟其他人一樣用「回報問題」送給管理者
 */
async function assertSelfFixAllowed(env: Env, postId: string, what: string): Promise<void> {
  const p = await env.DB.prepare('SELECT module FROM posts WHERE id = ?').bind(postId).first<{ module: string | null }>();
  // 公民雷達（2026-12-11 開放所有人回報、送管理者審核）也一樣
  const m = moduleOf(p?.module);
  if (m === 'taipai' || m === 'party') throw new PushError(403, `${m === 'party' ? '公民雷達' : '台派雷達'}只有管理者可以直接${what}；請用「回報問題」送給管理者確認`);
}

/** 這個裝置一小時內自己改了幾次（note 開頭是 SELF_MOVE_NOTE、SELF_TYPE_NOTE、SELF_HOURS_NOTE 或 SELF_TAGS_NOTE） */
async function selfFixes(env: Env, device: string, note: string, now: number): Promise<number> {
  return (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_feedback WHERE device = ? AND note LIKE ? || '%' AND created_at > ?").bind(device, note, now - 3600).first<{ n: number }>())?.n ?? 0;
}

/**
 * 地點錯誤直接移位置（v1.808 使用者說回報地點錯誤可以直接移動位置，選「回報的人和管理者」）：
 * 這則是自己回報的（同一個瀏覽器或帳號，回報紀錄 30 天內）或管理者，直接改到 { lat, lng }，同一則同一個地點還沒結束的一起改；
 * 其他人照舊用「回報問題」送給管理者確認。車掃的站牽涉時間表、路線，照舊送管理者
 */
export async function moveEventPlace(env: Env, eventId: number, body: unknown, admin: boolean, device: string | null, ip: string, now: number): Promise<{ ok: true; moved: number }> {
  const b = (body ?? {}) as { lat?: unknown; lng?: unknown };
  const pin = pinOf(b.lat, b.lng);
  if (!pin) throw new PushError(400, '請在雷達上標出正確的位置');
  const ev = await env.DB.prepare('SELECT id, post_id, title, place_text, status, kind FROM events WHERE id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; title: string; place_text: string; status: string; kind: string | null }>();
  if (!ev) throw new PushError(404, '找不到這個發放或活動，可能已經下架了');
  if (!['upcoming', 'active', 'unlocated'].includes(ev.status)) throw new PushError(409, '這一場已經結束或下架了');
  // 寵物友善的走失協尋、送養只標到區（2026-12-03，保護隱私）：不能拖到確切位置，區不對請回報問題
  if (ev.kind === 'notice') throw new PushError(400, '走失協尋、送養只標到區（保護隱私），不能移到確切位置；區不對請用「回報問題」');
  const route = await env.DB.prepare('SELECT 1 AS ok FROM routes WHERE post_id = ? LIMIT 1').bind(ev.post_id).first<{ ok: number }>();
  if (route) throw new PushError(400, '車掃路線的站請用「回報問題」選地點錯誤，送給管理者');
  if (!admin) {
    if (!device) throw new PushError(400, '缺少裝置代碼，請重新整理頁面');
    await assertSelfFixAllowed(env, ev.post_id, '移動位置');
    if (!(await reportedBy(env, ev.post_id, device))) throw new PushError(403, '只有回報這則的人（同一個瀏覽器或帳號，30 天內）可以直接移動位置；請用「回報問題」送給管理者');
    if ((await selfFixes(env, device, SELF_MOVE_NOTE, now)) >= MOVES_PER_HOUR) throw new PushError(429, '移動太多次了，請過一陣子再試');
  }
  const moved = await setEventPlace(env, ev.id, pin, null, now);
  if (!admin && moved > 0) {
    await env.DB.prepare(
      `INSERT INTO event_feedback (event_id, post_id, title, place_text, kind, note, device, ip, status, created_at, resolved_at, pin_lat, pin_lng)
       VALUES (?, ?, ?, ?, 'location', ?, ?, ?, 'resolved', ?, ?, ?, ?)`,
    )
      .bind(ev.id, ev.post_id, ev.title, ev.place_text, SELF_MOVE_NOTE, device, ip, now, now, pin.lat, pin.lng)
      .run();
  }
  return { ok: true, moved };
}

/**
 * 店家類型錯誤直接改（2026-11-27 使用者說台派雷達回報類型錯誤可以直接更正，選「回報的人和管理者」，跟地點錯誤直接移位置一樣）：
 * 這家是自己回報的（同一個瀏覽器或帳號，回報紀錄 30 天內）或管理者，直接改成 { type, sub? }（這個雷達的店家類型 key；
 * sub 是細類的 key，2026-12-03 使用者說餐廳、美容分細類：null 或空字串是拿掉、沒給照舊，不是新類型的細類就拿掉；events.ts setStoreType），
 * 同一則同一個地點還沒下架的一起改、之後重新判讀照樣用；其他人照舊用「回報問題」送給管理者確認
 */
export async function setStoreTypeDirect(env: Env, eventId: number, body: unknown, admin: boolean, device: string | null, ip: string, now: number): Promise<{ ok: true; changed: number }> {
  const { type, sub: rawSub } = (body ?? {}) as { type?: unknown; sub?: unknown };
  const ev = await env.DB.prepare('SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.status, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; kind: string; title: string; place_text: string; status: string; module: string | null }>();
  if (!ev) throw new PushError(404, '找不到這家店，可能已經下架了');
  if (ev.kind !== 'store') throw new PushError(400, '只有店家可以直接改類型，活動請用「回報問題」送給管理者');
  if (!(await freshType(env, () => isStoreTypeOf(moduleOf(ev.module), type)))) throw new PushError(400, '請選正確的類型');
  if (!['upcoming', 'active', 'unlocated'].includes(ev.status)) throw new PushError(409, '這家店已經下架了');
  if (!admin) {
    if (!device) throw new PushError(400, '缺少裝置代碼，請重新整理頁面');
    await assertSelfFixAllowed(env, ev.post_id, '改類型');
    if (!(await reportedBy(env, ev.post_id, device))) throw new PushError(403, '只有回報這家店的人（同一個瀏覽器或帳號，30 天內）可以直接改類型；請用「回報問題」送給管理者');
    if ((await selfFixes(env, device, SELF_TYPE_NOTE, now)) >= MOVES_PER_HOUR) throw new PushError(429, '改太多次了，請過一陣子再試');
  }
  // 細類：給了才算（null、空字串是拿掉）；不是新類型的細類當成沒給
  const sub = rawSub === undefined ? undefined : typeof rawSub === 'string' && rawSub ? (isSubOf(moduleOf(ev.module), type, rawSub) ? rawSub : undefined) : null;
  const changed = await setStoreType(env, ev.id, type as string, now, sub);
  if (!admin && changed > 0) {
    await env.DB.prepare(
      `INSERT INTO event_feedback (event_id, post_id, title, place_text, kind, note, device, ip, status, created_at, resolved_at, topic, sub)
       VALUES (?, ?, ?, ?, 'topic', ?, ?, ?, 'resolved', ?, ?, ?, ?)`,
    )
      .bind(ev.id, ev.post_id, ev.title, ev.place_text, SELF_TYPE_NOTE, device, ip, now, now, type, sub ?? null)
      .run();
  }
  return { ok: true, changed };
}

/**
 * 店家營業時間錯誤直接改（2026-11-30 使用者說回報的人自己也可以直接改營業時間；跟類型、地點一樣是回報的人和管理者）：
 * { hours }（Google 地圖複製的格式也看得懂，hours.ts），讀不懂的不收；同一則同一個地點還沒下架的一起改；
 * 回報的人改的管理頁記一筆已處理的時間錯誤（寫改成什麼）。其他人照舊用「回報問題」送給管理者
 */
export async function setStoreHoursDirect(env: Env, eventId: number, body: unknown, admin: boolean, device: string | null, ip: string, now: number): Promise<{ ok: true; changed: number; hours: string }> {
  const raw = ((body ?? {}) as { hours?: unknown }).hours;
  const hours = typeof raw === 'string' ? raw.trim() : '';
  if (!hours || [...hours].length > HOURS_TEXT_MAX) throw new PushError(400, hours ? `營業時間最多 ${HOURS_TEXT_MAX} 個字` : '請寫營業時間');
  const ev = await env.DB.prepare('SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.status FROM events e WHERE e.id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; kind: string; title: string; place_text: string; status: string }>();
  if (!ev) throw new PushError(404, '找不到這家店，可能已經下架了');
  if (ev.kind !== 'store') throw new PushError(400, '只有店家可以直接改營業時間');
  if (!['upcoming', 'active', 'unlocated'].includes(ev.status)) throw new PushError(409, '這家店已經下架了');
  if (!admin) {
    if (!device) throw new PushError(400, '缺少裝置代碼，請重新整理頁面');
    await assertSelfFixAllowed(env, ev.post_id, '改營業時間');
    if (!(await reportedBy(env, ev.post_id, device))) throw new PushError(403, '只有回報這家店的人（同一個瀏覽器或帳號，30 天內）可以直接改營業時間；請用「回報問題」送給管理者');
    if ((await selfFixes(env, device, SELF_HOURS_NOTE, now)) >= MOVES_PER_HOUR) throw new PushError(429, '改太多次了，請過一陣子再試');
  }
  const { changed, hours: saved } = await setStoreHours(env, ev.id, hours, null, now).catch(() => {
    throw new PushError(400, '看不懂這個營業時間，請寫成「週二至週日 11:00–20:00，週一公休」，或直接貼 Google 地圖的營業時間');
  });
  if (!admin && changed > 0) {
    await env.DB.prepare(
      `INSERT INTO event_feedback (event_id, post_id, title, place_text, kind, note, device, ip, status, created_at, resolved_at)
       VALUES (?, ?, ?, ?, 'time', ?, ?, ?, 'resolved', ?, ?)`,
    )
      .bind(ev.id, ev.post_id, ev.title, ev.place_text, cleanNote(`${SELF_HOURS_NOTE}：${saved}`), device, ip, now, now)
      .run();
  }
  return { ok: true, changed, hours: saved };
}

/**
 * 店家的關鍵字直接改（2026-11-30 使用者說台派雷達回報問題可以增加標籤，選「回報的人、管理者直接改」「加和拿掉都可以」、
 * 台派、書店、美食品味的店家）：{ tags } 是改好的整組（最多 8 個，跟補充資料一樣清過），同一則同一個地點還沒下架的一起改、重新判讀照樣用；
 * 新加的記成手動加的關鍵字候選（管理頁採用才會自動標到別的貼文）。回報的人改的管理頁記一筆已處理的關鍵字回報。其他人照舊用「回報問題」送給管理者
 */
export async function setStoreTagsDirect(env: Env, eventId: number, body: unknown, admin: boolean, device: string | null, ip: string, now: number): Promise<{ ok: true; changed: number; tags: string[] }> {
  const raw = ((body ?? {}) as { tags?: unknown }).tags;
  if (!Array.isArray(raw)) throw new PushError(400, '請給改好的關鍵字');
  const tags = cleanTags(raw);
  const ev = await env.DB.prepare('SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.status, e.extra, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; kind: string; title: string; place_text: string; status: string; extra: string | null; module: string | null }>();
  if (!ev) throw new PushError(404, '找不到這家店，可能已經下架了');
  if (ev.kind !== 'store') throw new PushError(400, '只有店家可以直接改關鍵字');
  if (!['upcoming', 'active', 'unlocated'].includes(ev.status)) throw new PushError(409, '這家店已經下架了');
  if (!admin) {
    if (!device) throw new PushError(400, '缺少裝置代碼，請重新整理頁面');
    await assertSelfFixAllowed(env, ev.post_id, '改關鍵字');
    if (!(await reportedBy(env, ev.post_id, device))) throw new PushError(403, '只有回報這家店的人（同一個瀏覽器或帳號，30 天內）可以直接改關鍵字；請用「回報問題」送給管理者');
    if ((await selfFixes(env, device, SELF_TAGS_NOTE, now)) >= MOVES_PER_HOUR) throw new PushError(429, '改太多次了，請過一陣子再試');
  }
  const before = tagsOf(ev.extra);
  const changed = await setStoreTags(env, ev.id, tags, now);
  if (changed > 0) await learnNewTags(env, ev.module, tags, before, ev.post_id, now);
  if (!admin && changed > 0) {
    await env.DB.prepare(
      `INSERT INTO event_feedback (event_id, post_id, title, place_text, kind, note, device, ip, status, created_at, resolved_at, tags)
       VALUES (?, ?, ?, ?, 'tags', ?, ?, ?, 'resolved', ?, ?, ?)`,
    )
      .bind(ev.id, ev.post_id, ev.title, ev.place_text, cleanNote(`${SELF_TAGS_NOTE}：${tagsText(tags)}`), device, ip, now, now, JSON.stringify(tags))
      .run();
  }
  return { ok: true, changed, tags };
}

/**
 * 景點的照片不對直接拿掉（2026-12-02 使用者選「回報問題加照片不對」：回報的人、管理者直接拿掉，其他人送管理者）：
 * 照片是這則貼文的（同一則讀出的景點共用一張），拿掉後不會再讀回來。回報的人拿掉的管理頁記一筆已處理的照片不對
 */
export async function removeSightPhotoDirect(env: Env, eventId: number, admin: boolean, device: string | null, ip: string, now: number): Promise<{ ok: true }> {
  const ev = await env.DB.prepare('SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.status, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; kind: string; title: string; place_text: string; status: string; module: string | null }>();
  if (!ev) throw new PushError(404, '找不到這個景點，可能已經下架了');
  if (ev.kind !== 'store' || moduleOf(ev.module) !== 'sights') throw new PushError(400, '只有景點有照片');
  if (!['upcoming', 'active', 'unlocated'].includes(ev.status)) throw new PushError(409, '這個景點已經下架了');
  if (!admin) {
    if (!device) throw new PushError(400, '缺少裝置代碼，請重新整理頁面');
    if (!(await reportedBy(env, ev.post_id, device))) throw new PushError(403, '只有回報這個景點的人（同一個瀏覽器或帳號，30 天內）可以直接拿掉照片；請用「回報問題」送給管理者');
    if ((await selfFixes(env, device, SELF_PHOTO_NOTE, now)) >= MOVES_PER_HOUR) throw new PushError(429, '改太多次了，請過一陣子再試');
  }
  await removeSightPhoto(env, ev.post_id);
  if (!admin) {
    await env.DB.prepare(
      `INSERT INTO event_feedback (event_id, post_id, title, place_text, kind, note, device, ip, status, created_at, resolved_at)
       VALUES (?, ?, ?, ?, 'photo', ?, ?, ?, 'resolved', ?, ?)`,
    )
      .bind(ev.id, ev.post_id, ev.title, ev.place_text, SELF_PHOTO_NOTE, device, ip, now, now)
      .run();
  }
  return { ok: true };
}

/** 新加的關鍵字記成手動加的候選（跟補充資料加的一樣，管理頁採用才會自動標到別的貼文）；記不了不影響改關鍵字 */
async function learnNewTags(env: Env, module: string | null, tags: string[], before: string[], postId: string, now: number): Promise<void> {
  const added = manualTags(moduleOf(module), tags, before);
  if (added.length > 0) await learnTags(env, moduleOf(module), added, postId, now).catch((e) => console.warn('learn tags failed', e));
}

export interface FeedbackRow {
  id: number;
  event_id: number;
  post_id: string | null;
  title: string;
  place_text: string | null;
  kind: FeedbackKind;
  note: string | null;
  status: 'open' | 'resolved';
  created_at: number;
  resolved_at: number | null;
  /** 車掃指定的那一站（標題）、預計經過時間 */
  stop?: string | null;
  stop_at?: number | null;
  /** 地點錯誤時在小地圖上標的位置 */
  pin_lat?: number | null;
  pin_lng?: number | null;
  /** 類型錯誤時選的正確類型 */
  topic?: string | null;
  /** 店家類型錯誤時一起選的細類（2026-12-03） */
  sub?: string | null;
  /** 關鍵字：回報的人改好的整組（JSON 陣列） */
  tags?: string | null;
}

/** event_feedback.tags（JSON 陣列）；壞掉的當成空的 */
const parseTags = (s: string | null | undefined): unknown => {
  try {
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
};

/** 推給管理者的通知：同一個 tag，新的取代舊的，但會再響一次 */
export function feedbackMessage(row: Pick<FeedbackRow, 'kind' | 'title' | 'note' | 'pin_lat' | 'topic' | 'tags' | 'sub'>, open: number): PushMessage {
  const pinned = row.pin_lat !== null && row.pin_lat !== undefined;
  // 店家的類型存 key（cafe、venue…），寫名稱（有選細類寫「餐廳｜義式」）；關鍵字寫改成的整組
  const subName = subTypeName(row.sub);
  const topic = row.topic ? `應該是「${storeTypeName(row.topic) ?? row.topic}${subName ? `｜${subName}` : ''}」` : row.tags ? `關鍵字改成 ${tagsText(tagsOf({ tags: parseTags(row.tags) }))}` : '';
  return {
    title: `新回報：${FEEDBACK_KINDS[row.kind]}${open > 1 ? `（未處理 ${open} 則）` : ''}`,
    body: `${row.title}｜${[topic, row.note ?? (pinned || topic ? '' : '沒寫說明'), pinned ? '在地圖上標了位置' : ''].filter(Boolean).join('，')}`,
    tag: 'feedback',
    url: './admin.html',
    renotify: true,
  };
}

/** 有新回報：推到管理者訂閱的手機 */
export async function notifyAdmins(env: Env, row: FeedbackRow, now: number): Promise<number> {
  const { results: subs } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM admin_push_subscriptions').all<{ endpoint: string; p256dh: string; auth: string }>();
  if (subs.length === 0) return 0;
  const open = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_feedback WHERE status = 'open'").first<{ n: number }>())?.n ?? 1;
  const msg = feedbackMessage(row, open);
  let sent = 0;
  for (const sub of subs) {
    const status = await sendPush(env, sub, msg, now, 'admin_push_subscriptions').catch((e) => {
      console.warn('admin push failed', e);
      return 0;
    });
    if (status >= 200 && status < 300) sent++;
  }
  return sent;
}

/** 管理頁的列表：回報當時的標題地點，加上事件現在的狀態、位置、原文連結（不回傳裝置代碼、IP 雜湊） */
export async function listFeedback(env: Env, status: string | null): Promise<unknown[]> {
  const st = status === 'resolved' ? 'resolved' : 'open';
  const { results } = await env.DB.prepare(
    `SELECT f.id, f.event_id, f.post_id, f.title, f.place_text, f.kind, f.note, f.status, f.created_at, f.resolved_at, f.stop, f.stop_at, f.pin_lat, f.pin_lng, f.topic, f.tags, f.sub,
            e.extra AS event_extra, e.kind AS event_kind, CASE WHEN json_valid(e.extra) THEN json_extract(e.extra, CASE e.kind WHEN 'store' THEN '$.type' ELSE '$.topic' END) END AS event_topic,
            e.status AS event_status, e.start_at, e.end_at, e.end_open, e.lat, e.lng, e.approx_area, e.title AS event_title, e.place_text AS event_place,
            p.permalink, p.username, p.supplement, p.source, p.module,
            -- 重新判讀後原本那一則會換成新的：同一則貼文現在雷達上的第一則
            (SELECT c.id FROM events c WHERE c.post_id = f.post_id AND c.status IN ('upcoming', 'active') ORDER BY c.start_at LIMIT 1) AS current_event_id
       FROM event_feedback f
       LEFT JOIN events e ON e.id = f.event_id
       LEFT JOIN posts p ON p.id = f.post_id
      WHERE f.status = ?
      ORDER BY f.created_at DESC LIMIT 200`,
  )
    .bind(st)
    .all<Record<string, unknown> & { kind: string; post_id: string | null; stop: string | null; stop_at: number | null; tags: string | null; event_extra: string | null }>();
  // 車掃指定了哪一站：附上那一站現在在路線上的位置（回報可能掛在別站的點上，事件的座標不一定是這一站），管理頁的小地圖從這裡開始
  const stops = new Map<string, { lat: number | null; lng: number | null } | null>();
  for (const r of results) {
    if (!r.stop || !r.post_id) continue;
    const key = `${r.post_id}|${r.stop}|${r.stop_at ?? ''}`;
    if (!stops.has(key)) stops.set(key, await findRouteStop(env, r.post_id, r.stop, r.stop_at));
  }
  return results.map((r) => {
    const st = r.stop && r.post_id ? stops.get(`${r.post_id}|${r.stop}|${r.stop_at ?? ''}`) : null;
    // 店家的營業時間錯誤：回報的人寫的讀得懂的話，先整理成好讀的說明（管理頁「改營業時間」先帶這個，不帶原文）
    const open = r.kind === 'time' && r.event_kind === 'store' && r.note ? parseHours(String(r.note)) : null;
    const { event_extra: extra, ...rest } = r;
    return {
      ...rest,
      // 關鍵字：回報的人改好的整組、這家店現在的（管理頁對照）
      tags: r.tags !== null ? tagsOf({ tags: parseTags(r.tags) }) : null,
      ...(r.event_kind === 'store' ? { event_tags: tagsOf(extra) } : {}),
      kind_label: FEEDBACK_KINDS[r.kind as FeedbackKind] ?? r.kind,
      ...(r.stop ? { stop_lat: st?.lat ?? null, stop_lng: st?.lng ?? null } : {}),
      ...(open ? { hours_text: formatHours(open) } : {}),
    };
  });
}

/** 回報問題的「查地點」：同一個裝置每小時幾次、同一個 IP 每小時幾次（共用外面的地圖查詢服務，不能讓人一直查） */
const LOCATES_PER_DEVICE_HOUR = 20;
const LOCATES_PER_IP_HOUR = 60;

/** settings 裡的計數加一，回傳加完的次數 */
async function bump(env: Env, key: string, now: number): Promise<number> {
  const row = await env.DB.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, '1', ?) ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1, updated_at = excluded.updated_at RETURNING value",
  )
    .bind(key, now)
    .first<{ value: string }>();
  return Number(row?.value ?? 1);
}

/**
 * 回報地點錯誤時的「查地點」：{ place }，查法跟回報修改表單的一樣（「緯度, 經度」直接用）；
 * 次數記在 settings（flocate:裝置或 IP:第幾個小時），兩小時前的順手清掉
 */
export async function locateForFeedback(env: Env, eventId: number, body: unknown, device: string | null, ip: string, now: number): Promise<{ found: boolean; lat: number | null; lng: number | null; name: string | null; approxArea: string | null }> {
  const place = cleanNote((body as { place?: unknown } | null)?.place);
  if (!place || [...place].length < 2 || [...place].length > PLACE_MAX) throw new PushError(400, `請寫 2 到 ${PLACE_MAX} 個字的地址或店名`);
  const ev = await env.DB.prepare('SELECT id, (SELECT module FROM posts WHERE id = events.post_id) AS module FROM events WHERE id = ?').bind(eventId).first<{ id: number; module: string | null }>();
  if (!ev) throw new PushError(404, '找不到這個發放或活動，可能已經下架了');
  const coord = parseLatLng(place);
  if (coord) return { found: true, ...coord, name: null, approxArea: null };
  const hour = Math.floor(now / 3600);
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE 'flocate:%' AND updated_at < ?").bind(now - 7200).run();
  if (device && (await bump(env, `flocate:d:${device}:${hour}`, now)) > LOCATES_PER_DEVICE_HOUR) throw new PushError(429, '查太多次了，請直接在地圖上點出位置');
  if ((await bump(env, `flocate:i:${ip}:${hour}`, now)) > LOCATES_PER_IP_HOUR) throw new PushError(429, '查太多次了，請直接在地圖上點出位置');
  const r = await locateTypedPlace(env, place, Date.now() + ADDRESS_BUDGET_MS, moduleOf(ev.module) === 'current');
  return { found: !!r.point, lat: r.point?.lat ?? null, lng: r.point?.lng ?? null, name: r.point?.displayName ?? null, approxArea: r.approxArea };
}

/** 管理頁的小地圖查地點：{ place }，查法跟回報修改表單的「查地點」一樣 */
export async function adminLocate(env: Env, body: unknown): Promise<{ found: boolean; lat: number | null; lng: number | null; name: string | null; approxArea: string | null }> {
  const place = cleanNote((body as { place?: unknown } | null)?.place);
  if (!place || [...place].length < 2) throw new PushError(400, '請先寫地點');
  const coord = parseLatLng(place);
  if (coord) return { found: true, ...coord, name: null, approxArea: null };
  const r = await locateTypedPlace(env, place, Date.now() + ADDRESS_BUDGET_MS);
  return { found: !!r.point, lat: r.point?.lat ?? null, lng: r.point?.lng ?? null, name: r.point?.displayName ?? null, approxArea: r.approxArea };
}

/**
 * 管理者改的時間：start 是開始（車掃的站是預計經過時間），end 是結束（null 是沒寫結束）；都是 unix 秒。
 * keep 是沒寫結束時排多久（車掃的站是經過後 15 分），改完就已經結束的不行
 */
export function newTimes(start: unknown, end: unknown, now: number, keep: number): { start: number; end: number | null } {
  if (!Number.isSafeInteger(start)) throw new PushError(400, '請填開始時間');
  const s = start as number;
  const e = end === null || end === undefined || end === '' ? null : Number.isSafeInteger(end) ? (end as number) : NaN;
  if (Number.isNaN(e)) throw new PushError(400, '結束時間格式不對');
  if (e !== null && e <= s) throw new PushError(400, '結束時間要在開始之後');
  if ((e ?? s + keep) <= now) throw new PushError(400, '改的時間已經過了；要拿掉請用「從雷達下架」');
  if (s > now + MAX_FUTURE_SEC) throw new PushError(400, `開始時間最多排到 ${MAX_FUTURE_SEC / 86400} 天後`);
  return { start: s, end: e };
}

/** 套用後回給管理頁看的：現在雷達上這則貼文的事件（同一個地點的固定據點只列第一天） */
async function currentEvents(env: Env, postId: string): Promise<unknown[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, title, title_manual, kind, item, start_at, end_at, place_text, approx_area, lat, lng, status, spot, end_open FROM events
      WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated') ORDER BY start_at`,
  )
    .bind(postId)
    .all<{ id: number; spot: number; place_text: string }>();
  const seen = new Set<string>();
  return results.filter((e) => {
    if (!e.spot) return true;
    if (seen.has(e.place_text)) return false;
    seen.add(e.place_text);
    return true;
  });
}

/**
 * 套用回報：
 * - { action: 'supplement', note }：把說明（管理者可以改過）加到貼文的補充，重新判讀這則貼文
 * - { action: 'takedown', scope?: 'event' | 'post' }：從雷達下架（不是發放或活動、重複）；車掃的一站連時間表、路線一起拿掉
 * - { action: 'remove_stop' }：車掃指定的那一站從時間表、路線、雷達拿掉
 * - { action: 'stop_place', place, lat?, lng? }：車掃指定的那一站改位置：有 lat、lng（管理頁在小地圖上標的）就用標的位置，place 當成地點名稱（可以不寫）；
 *   沒有就照 place 查（地址、店名照查地點的方式查，或直接貼「緯度, 經度」）
 * - { action: 'event_place', place, lat?, lng? }：不是車掃的，改回報那一則的位置（同一則貼文同一個地點還沒結束的一起改），位置的給法同上
 * - { action: 'event_time', start, end? }：不是車掃的，改回報那一則的開始、結束時間（unix 秒，沒有 end 是沒寫結束）
 * - { action: 'stop_time', start }：車掃指定的那一站改預計經過時間，時間表照時間重新排
 * - { action: 'topic', topic?, sub? }：不是車掃的，改回報那一則的活動類型、店家類型（店家是 key；同一則貼文同一個地點還沒結束的一起改；沒給 topic 用回報的人選的）；
 *   店家的細類 sub（2026-12-03）：沒給用回報的人選的，null 或空字串是拿掉
 * - { action: 'store_tags', tags? }：店家的關鍵字整組換掉（沒給 tags 用回報的人改好的）
 * - { action: 'photo' }：景點的照片拿掉（照片不對；這則貼文的照片，之後不會再讀回來）
 * 手動改的地點、時間、類型記在 manual_fixes，之後重新判讀照樣用。套用完標成已處理，回傳現在雷達上這則貼文的事件
 */
export async function applyFeedback(
  env: Env,
  id: number,
  body: unknown,
  now: number,
): Promise<{ ok: true; action: string; removed?: number; removedStops?: number; changed?: number; lostPlaces?: string[]; events: unknown[] }> {
  const fb = await env.DB.prepare('SELECT id, event_id, post_id, place_text, kind, note, stop, stop_at, topic, tags, sub FROM event_feedback WHERE id = ?')
    .bind(id)
    .first<{ id: number; event_id: number; post_id: string | null; place_text: string | null; kind: FeedbackKind; note: string | null; stop: string | null; stop_at: number | null; topic: string | null; tags?: string | null; sub?: string | null }>();
  if (!fb) throw new PushError(404, '找不到這筆回報');
  const b = (body ?? {}) as { action?: unknown; note?: unknown; scope?: unknown; title?: unknown; place?: unknown; lat?: unknown; lng?: unknown; start?: unknown; end?: unknown; topic?: unknown; sub?: unknown; hours?: unknown; tags?: unknown };
  const postId = fb.post_id;
  if (!postId) throw new PushError(400, '這筆回報沒有對應的貼文');
  let removed: number | undefined;
  let removedStops: number | undefined;
  let changed: number | undefined;
  /** 店家營業時間改成的說明（管理頁顯示） */
  let savedHours: string | undefined;
  /** 店家關鍵字改成的（管理頁顯示） */
  let savedTags: string[] | undefined;
  let lostPlaces: string[] | undefined;
  // 回報的那一則現在的事件；被重新判讀換掉時，用同一則貼文同一個地點的（沒有才用第一則）
  const liveId = async (): Promise<number | null> =>
    (
      await env.DB.prepare(
        "SELECT id FROM events WHERE (id = ? OR post_id = ?) AND status IN ('upcoming', 'active', 'unlocated') ORDER BY (id = ?) DESC, (place_text = ?) DESC, start_at LIMIT 1",
      )
        .bind(fb.event_id, postId, fb.event_id, fb.place_text ?? '')
        .first<{ id: number }>()
    )?.id ?? null;
  if (b.action === 'title') {
    const title = cleanNote(b.title);
    if (!title || [...title].length > 40) throw new PushError(400, '標題要 1 到 40 個字');
    const target = await liveId();
    if (target === null) throw new PushError(400, '這則已經不在雷達上了');
    changed = await setManualTitle(env, target, title, now);
  } else if (b.action === 'supplement') {
    const placesBefore = await placesOf(env, postId);
    const note = cleanNote(b.note ?? fb.note);
    if (!note) throw new PushError(400, '請寫要補充的內容');
    const post = await getPost(env, postId);
    if (!post) throw new PushError(404, '這則貼文已經不在了');
    // 原本有補充就接在後面（貼文補充最多 200 字）
    const merged = [...(post.supplement ? `${post.supplement}；${note}` : note)].slice(0, 200).join('');
    await env.DB.prepare('UPDATE posts SET supplement = ? WHERE id = ?').bind(merged, postId).run();
    await reprocessPost(env, postId, now).catch((e: Error) => {
      throw new PushError(400, e.message);
    });
    // AI 常因為補充只提到一個地點，就把貼文的其他地點漏掉：列出來提醒管理者
    const after = new Set(await placesOf(env, postId));
    lostPlaces = placesBefore.filter((p) => !after.has(p));
  } else if (b.action === 'takedown') {
    removed = await takeDown(env, fb.event_id, b.scope === 'post' ? 'post' : 'event', 'feedback', now);
  } else if (b.action === 'stop_place') {
    if (!fb.stop) throw new PushError(400, '這筆回報沒有指定哪一站');
    const { point, placeText } = await newPlace(env, b.place, b.lat, b.lng, '這一站', true);
    changed = await setRouteStopPlace(env, postId, fb.stop, fb.stop_at, point, placeText, now);
    if (changed === 0) throw new PushError(400, '路線上已經沒有這一站了');
  } else if (b.action === 'event_place') {
    if (fb.stop) throw new PushError(400, '車掃的站請用「修改這一站的地點」');
    const { point, placeText } = await newPlace(env, b.place, b.lat, b.lng, '這個活動', moduleOf((await getPost(env, postId))?.module) === 'current');
    const target = await liveId();
    if (target === null) throw new PushError(400, '這則已經不在雷達上了');
    changed = await setEventPlace(env, target, point, placeText, now);
  } else if (b.action === 'event_time') {
    if (fb.stop) throw new PushError(400, '車掃的站請用「修改這一站的時間」');
    const t = newTimes(b.start, b.end, now, OPEN_END_SEC);
    const target = await liveId();
    if (target === null) throw new PushError(400, '這則已經不在雷達上了');
    changed = await setEventTime(env, target, t.start, t.end, now);
  } else if (b.action === 'topic') {
    if (fb.stop) throw new PushError(400, '車掃的站沒有分類型');
    const topic = b.topic ?? fb.topic;
    const target = await liveId();
    if (target === null) throw new PushError(400, '這則已經不在雷達上了');
    const ev = await env.DB.prepare('SELECT e.kind, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?').bind(target).first<{ kind: string; module: string | null }>();
    if (ev?.kind === 'store') {
      if (!(await freshType(env, () => isStoreTypeOf(moduleOf(ev.module), topic)))) throw new PushError(400, `類型要是 ${Object.values(storeTypesOf(moduleOf(ev.module))).join('、')} 其中一個`);
      // 細類（2026-12-03）：管理頁給了照給的（null、空字串是拿掉），沒給用回報的人選的；都沒有照舊（不是新類型的細類就拿掉）
      const raw = b.sub !== undefined ? b.sub : (fb.sub ?? undefined);
      const sub = raw === undefined ? undefined : typeof raw === 'string' && raw ? (isSubOf(moduleOf(ev.module), topic, raw) ? raw : undefined) : null;
      changed = await setStoreType(env, target, topic as string, now, sub);
    } else {
      if (!(await freshType(env, () => isTopic(topic)))) throw new PushError(400, `類型要是 ${feedbackTopics().join('、')} 其中一個`);
      changed = await setTopic(env, target, topic as string, now);
    }
  } else if (b.action === 'store_hours') {
    // 店家的營業時間錯誤（v1.880）：管理者改成回報的人寫的（Google 地圖複製的格式也看得懂），讀不懂的不收
    const hours = typeof b.hours === 'string' ? b.hours.trim() : '';
    if (!hours || [...hours].length > HOURS_TEXT_MAX) throw new PushError(400, hours ? `營業時間最多 ${HOURS_TEXT_MAX} 個字` : '請寫營業時間');
    const target = await liveId();
    if (target === null) throw new PushError(400, '這則已經不在雷達上了');
    const r = await setStoreHours(env, target, hours, null, now).catch((e: Error) => {
      throw new PushError(400, e.message);
    });
    changed = r.changed;
    savedHours = r.hours;
    if (changed === 0) throw new PushError(400, '這一則不是店家');
  } else if (b.action === 'store_tags') {
    // 店家的關鍵字（2026-11-30）：管理者改成回報的人給的（管理頁可以改過再按），整組換掉
    const tags = cleanTags(Array.isArray(b.tags) ? b.tags : (tagsOf({ tags: parseTags(fb.tags) }) as unknown[]));
    const target = await liveId();
    if (target === null) throw new PushError(400, '這則已經不在雷達上了');
    const ev = await env.DB.prepare('SELECT e.kind, e.extra, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?').bind(target).first<{ kind: string; extra: string | null; module: string | null }>();
    if (ev?.kind !== 'store') throw new PushError(400, '這一則不是店家');
    changed = await setStoreTags(env, target, tags, now);
    if (changed > 0) await learnNewTags(env, ev.module, tags, tagsOf(ev.extra), postId, now);
    savedTags = tags;
  } else if (b.action === 'photo') {
    await removeSightPhoto(env, postId);
  } else if (b.action === 'stop_time') {
    if (!fb.stop) throw new PushError(400, '這筆回報沒有指定哪一站');
    const t = newTimes(b.start, null, now, ROUTE_KEEP_SEC);
    changed = await setRouteStopTime(env, postId, fb.stop, fb.stop_at, t.start, now);
    if (changed === 0) throw new PushError(400, '路線上已經沒有這一站了');
  } else if (b.action === 'remove_stop') {
    if (!fb.stop) throw new PushError(400, '這筆回報沒有指定哪一站');
    const r = await removeRouteStop(env, postId, fb.stop, fb.stop_at === null ? null : { from: fb.stop_at, to: fb.stop_at }, now);
    if (r.stops === 0 && r.events === 0) throw new PushError(400, '路線上已經沒有這一站了');
    removed = r.events;
    removedStops = r.stops;
  } else {
    throw new PushError(400, "action 要是 'title'、'supplement'、'takedown'、'remove_stop'、'stop_place'、'event_place'、'event_time'、'stop_time'、'topic'、'store_hours'、'store_tags' 或 'photo'");
  }
  await env.DB.prepare("UPDATE event_feedback SET status = 'resolved', resolved_at = ? WHERE id = ?").bind(now, id).run();
  return {
    ok: true,
    action: b.action,
    ...(removed !== undefined ? { removed } : {}),
    ...(removedStops !== undefined ? { removedStops } : {}),
    ...(changed !== undefined ? { changed } : {}),
    ...(savedHours !== undefined ? { hours: savedHours } : {}),
    ...(savedTags !== undefined ? { tags: savedTags } : {}),
    ...(lostPlaces?.length ? { lostPlaces } : {}),
    events: await currentEvents(env, postId),
  };
}

async function placesOf(env: Env, postId: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT DISTINCT place_text FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated')")
    .bind(postId)
    .all<{ place_text: string }>();
  return results.map((r) => r.place_text);
}

/** 標成已處理，或改回未處理：{ status: 'resolved' | 'open' } */
export async function setFeedbackStatus(env: Env, id: number, body: unknown, now: number): Promise<{ ok: true; id: number; status: string }> {
  const status = (body as { status?: unknown } | null)?.status;
  if (status !== 'resolved' && status !== 'open') throw new PushError(400, "status 要是 'resolved' 或 'open'");
  const r = await env.DB.prepare('UPDATE event_feedback SET status = ?, resolved_at = ? WHERE id = ?')
    .bind(status, status === 'resolved' ? now : null, id)
    .run();
  if (!r.meta.changes) throw new PushError(404, '找不到這筆回報');
  return { ok: true, id, status };
}

/**
 * 清空已處理：{ upTo } 是管理頁看到的最後標成已處理的時間，那之後才標的（別的手機剛處理的）不清。
 * 不刪掉，改成 cleared（管理頁不再列出，也不能改回未處理）：同一個人重複回報同一件事、回報太頻繁照樣擋得住，30 天後照常刪掉
 */
export async function clearResolvedFeedback(env: Env, body: unknown): Promise<{ ok: true; cleared: number }> {
  const upTo = (body as { upTo?: unknown } | null)?.upTo;
  if (typeof upTo !== 'number' || !Number.isFinite(upTo)) throw new PushError(400, 'upTo is required');
  const r = await env.DB.prepare("UPDATE event_feedback SET status = 'cleared' WHERE status = 'resolved' AND COALESCE(resolved_at, 0) <= ?").bind(upTo).run();
  return { ok: true, cleared: r.meta.changes ?? 0 };
}

/** 管理者在自己手機上開回報通知：{ subscription } */
export async function saveAdminSubscription(env: Env, body: unknown, now: number): Promise<{ ok: true; created: boolean; sub: { endpoint: string; p256dh: string; auth: string } }> {
  const sub = parseSubscription((body as { subscription?: unknown } | null)?.subscription);
  const existed = await env.DB.prepare('SELECT 1 AS ok FROM admin_push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).first<{ ok: number }>();
  await env.DB.prepare(
    `INSERT INTO admin_push_subscriptions (endpoint, p256dh, auth, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at`,
  )
    .bind(sub.endpoint, sub.p256dh, sub.auth, now, now)
    .run();
  return { ok: true, created: !existed, sub };
}

export async function deleteAdminSubscription(env: Env, body: unknown): Promise<{ ok: true; deleted: number }> {
  const endpoint = (body as { endpoint?: unknown } | null)?.endpoint;
  if (typeof endpoint !== 'string') throw new PushError(400, 'endpoint is required');
  const r = await env.DB.prepare('DELETE FROM admin_push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return { ok: true, deleted: r.meta.changes ?? 0 };
}

/** 30 天前的回報刪掉 */
export async function purgeFeedback(env: Env, cutoff: number): Promise<number> {
  const r = await env.DB.prepare('DELETE FROM event_feedback WHERE created_at < ?').bind(cutoff).run();
  return r.meta.changes ?? 0;
}
