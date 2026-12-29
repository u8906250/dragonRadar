/**
 * 景點雷達的手動規劃（2026-12-23 使用者說景點雷達新增手動增加，想手動新增清邁的活動規劃，照我提的步驟做、可以決定要不要公開）：
 * 自己取名稱、幾天、出發日期（可以不填），一站一站加（名稱、位置必填；幾點到、做什麼、備註選填），不用貼文、不經過 AI 判讀。
 *
 * 預設不公開：只有拿到連結（/p/<id>，id 是猜不到的亂數）的人看得到，不進 events、公開的清單、數量都看不到。
 * 公開：每一站也放一筆在 events（跟讀貼文的景點規劃一樣，extra.plan），雷達、清單就看得到。公開的不帶出發日期；
 * 貼文 id 用另一個代碼（pub_id），從雷達上看不到連結的 id（用連結看得到出發日期）。
 * 只有建立的人（裝置或帳號）和管理者能改、能刪；不給順幣（跟美食雷達手動新增的店家一樣）。
 *
 * 公開的文字用 Workers AI 檢查一次（漂流瓶、暱稱用的那兩個模型）；管理者下架過的站，之後再存也不會放回去
 */
import { classify, MODERATION_LABEL } from './bottles';
import { loadCustomTypes } from './customTypes';
import type { Env } from './env';
import { insertPlanned, storePost } from './events';
import { creditsOf, deletePlanPhotos, hidePhotos, linkPhotos, ownPhotos, type PhotoCredit, PHOTO_ID_RE, publicPhotos, STOP_PHOTOS_MAX } from './planPhotos';
import { ReportError } from './reports';
import { abroadOf } from './shops';
import { sightTypes } from './sights';
import { isStoreTypeOf } from './stores';
import { STORE_DAYS, storeExtra } from './taipai';

export const PLAN_DAYS_MAX = 7;
export const PLAN_DAY_STOPS = 10;
export const PLAN_TITLE_MAX = 30;
export const STOP_NAME_MAX = 40;
export const STOP_PLACE_MAX = 100;
export const STOP_WHAT_MAX = 40;
export const STOP_NOTE_MAX = 200;
/** 整個行程的備註 */
export const PLAN_NOTE_MAX = 500;
/** 每一天的備註 */
export const DAY_NOTE_MAX = 300;
/** 待辦清單最多幾件、一件最多幾個字 */
export const TODOS_MAX = 30;
export const TODO_MAX = 80;
/** 伴手禮清單最多幾樣；買什麼、去哪買、備註最多幾個字 */
export const GIFTS_MAX = 30;
export const GIFT_MAX = 60;
export const GIFT_PLACE_MAX = 100;
export const GIFT_NOTE_MAX = 200;
/** 一個人最多留幾個規劃 */
export const PLANS_MAX = 30;
/** 同一個網路一小時最多新增幾個；一個規劃一天最多存幾次 */
const NEW_PER_HOUR = 10;
const SAVES_PER_DAY = 100;
/** 最後一次修改過了這麼久就刪掉（跟公開的景點放多久一樣） */
const KEEP_SEC = STORE_DAYS * 86400;

export interface PlanStop {
  /** 這一站的代碼：改順序、改天之後還認得是同一站 */
  id: string;
  /** 第幾天（1 開始） */
  day: number;
  name: string;
  /** 景點類型（sights.ts SIGHT_TYPES 或管理者新增的） */
  type: string;
  lat: number;
  lng: number;
  /** 地址或地區（「泰國 清邁」），沒有是空字串 */
  place: string;
  /** 幾點到「HH:MM」 */
  time: string | null;
  /** 停留幾分鐘 */
  stay: number | null;
  /** 做什麼（「逛夜市」「上料理課」） */
  what: string | null;
  note: string | null;
  /** 從同一天的上一站怎麼來：walk 走路，null 搭車（2026-12-23 使用者說可手動選搭車或走路） */
  by: 'car' | 'walk' | null;
  /** 照片的代碼（planPhotos.ts），照放的順序 */
  photos: string[];
}
/** 待辦清單的一件（預訂、填入境卡…） */
export interface PlanTodo {
  id: string;
  text: string;
  /** 什麼時候要做 YYYY-MM-DD；沒寫是 null */
  due: string | null;
  done: boolean;
}
/** 伴手禮清單的一樣（2026-12-29） */
export interface PlanGift {
  id: string;
  text: string;
  /** 去哪買（店名、地址） */
  place: string | null;
  /** 多少錢、營業時間、貼文連結… */
  note: string | null;
  /** 買了 */
  done: boolean;
}
export interface PlanInput {
  title: string;
  days: number;
  startDate: string | null;
  /** 整個行程的備註 */
  note: string | null;
  /** 每一天的備註（第 1 天在最前面，跟天數一樣多） */
  dayNotes: Array<string | null>;
  /** 待辦清單；null 是沒有送（還沒更新的網頁），原本的留著 */
  todos: PlanTodo[] | null;
  /** 伴手禮清單；null 一樣是沒有送 */
  gifts: PlanGift[] | null;
  public: boolean;
  stops: PlanStop[];
}
/** 給網頁的規劃 */
export interface PlanOut extends PlanInput {
  id: string;
  todos: PlanTodo[];
  gifts: PlanGift[];
  /** 公開後雷達上那則的貼文 id（清單上的規劃對得起來）；沒公開是 null */
  postId: string | null;
  /** 是不是自己建的（或管理者）：能改、能刪 */
  mine: boolean;
  updatedAt: number;
  /** 照片的來源（開放授權的才有）：照片代碼 → 作者、授權 */
  credits?: Record<string, PhotoCredit>;
}
export interface PlanSummary {
  id: string;
  title: string;
  days: number;
  startDate: string | null;
  public: boolean;
  postId: string | null;
  stops: number;
  names: string[];
  updatedAt: number;
}
interface PlanRow {
  id: string;
  pub_id: string;
  device_id: string;
  title: string;
  days: number;
  start_date: string | null;
  note: string | null;
  day_notes: string | null;
  todos: string | null;
  gifts: string | null;
  stops: string;
  public: number;
  checked: string | null;
  saves: number;
  saves_day: number;
  updated_at: number;
}

/** 連結的 id：16 個英數字；公開的代碼短一點、只有小寫（長度不一樣，不會搞混） */
export const PLAN_ID_RE = /^[A-Za-z0-9]{16}$/;
const PUB_ID_RE = /^[a-z0-9]{10}$/;
/** 每一站、每一件待辦的代碼（網頁產生的） */
const STOP_ID_RE = /^[a-z0-9]{4,12}$/;
function randomText(n: number, chars: string): string {
  let out = '';
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      // 超過整數倍的丟掉，每個字的機率才一樣
      if (b < 256 - (256 % chars.length) && out.length < n) out += chars[b % chars.length];
    }
  }
  return out;
}
const LOWER = 'abcdefghijklmnopqrstuvwxyz0123456789';
const postIdOf = (pub: string): string => `plan-${pub}`;

/** 一行文字：去掉頭尾、連續空白；太長丟錯 */
function line(v: unknown, max: number, what: string): string {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if ([...s].length > max) throw new ReportError(400, `${what}最多 ${max} 個字`);
  return s;
}
/** 備註可以換行 */
function lines(v: unknown, max: number, what: string): string {
  const s = typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : '';
  if ([...s].length > max) throw new ReportError(400, `${what}最多 ${max} 個字`);
  return s;
}
/** 真的有這一天的日期 */
export function validDate(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v ? v : null;
}

/** 可以打勾的清單（待辦、伴手禮）：沒有送是 null，read 回傳 null 的（空白的）拿掉 */
function readList<T extends object>(v: unknown, read: (t: Record<string, unknown>) => T | null, max: number, full: string): Array<T & { id: string; done: boolean }> | null {
  if (!Array.isArray(v)) return null;
  const ids = new Set<string>();
  const out = v.flatMap((x) => {
    const t = (x ?? {}) as Record<string, unknown>;
    const one = read(t);
    if (!one) return [];
    let id = typeof t.id === 'string' && STOP_ID_RE.test(t.id) ? t.id : '';
    if (!id || ids.has(id)) id = randomText(8, LOWER);
    ids.add(id);
    return [{ id, ...one, done: t.done === true }];
  });
  if (out.length > max) throw new ReportError(400, full);
  return out;
}
const readTodos = (v: unknown): PlanTodo[] | null =>
  readList(
    v,
    (t) => {
      const text = line(t.text, TODO_MAX, '每一件待辦');
      return text ? { text, due: validDate(t.due) } : null;
    },
    TODOS_MAX,
    `待辦清單最多 ${TODOS_MAX} 件`,
  );
const readGifts = (v: unknown): PlanGift[] | null =>
  readList(
    v,
    (t) => {
      const text = line(t.text, GIFT_MAX, '每一樣伴手禮');
      const place = line(t.place, GIFT_PLACE_MAX, '伴手禮去哪買') || null;
      const note = line(t.note, GIFT_NOTE_MAX, '伴手禮的備註') || null;
      if (!text && (place || note)) throw new ReportError(400, '有一樣伴手禮還沒寫要買什麼');
      return text ? { text, place, note } : null;
    },
    GIFTS_MAX,
    `伴手禮清單最多 ${GIFTS_MAX} 樣`,
  );

/** 檢查、整理送來的規劃：每一站要有名稱和位置；照第幾天排（同一天照送來的順序） */
export function readPlan(body: unknown, isType: (t: string) => boolean): PlanInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = line(b.title, PLAN_TITLE_MAX, '規劃名稱');
  if (!title) throw new ReportError(400, '請幫這個規劃取個名稱，例如「清邁三天兩夜」');
  const days = Number(b.days);
  if (!Number.isInteger(days) || days < 1 || days > PLAN_DAYS_MAX) throw new ReportError(400, `一個規劃 1～${PLAN_DAYS_MAX} 天`);
  let startDate: string | null = null;
  if (b.startDate) {
    startDate = validDate(b.startDate);
    if (!startDate) throw new ReportError(400, '出發日期看不懂，請再選一次');
  }
  const note = lines(b.note, PLAN_NOTE_MAX, '行程的備註') || null;
  const dn: unknown[] = Array.isArray(b.dayNotes) ? b.dayNotes : [];
  const dayNotes = Array.from({ length: days }, (_, i) => lines(dn[i], DAY_NOTE_MAX, `第 ${i + 1} 天的備註`) || null);
  const raw = Array.isArray(b.stops) ? b.stops : [];
  if (raw.length === 0) throw new ReportError(400, '至少要加一站');
  if (raw.length > PLAN_DAYS_MAX * PLAN_DAY_STOPS) throw new ReportError(400, `一天最多 ${PLAN_DAY_STOPS} 站`);
  const ids = new Set<string>();
  const stops = raw.map((x, i): PlanStop => {
    const s = (x ?? {}) as Record<string, unknown>;
    const name = line(s.name, STOP_NAME_MAX, '每一站的名稱');
    if (!name) throw new ReportError(400, `第 ${i + 1} 站沒有名稱`);
    const { lat, lng } = s as { lat: unknown; lng: unknown };
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) throw new ReportError(400, `「${name}」還沒有位置`);
    const day = Number(s.day);
    if (!Number.isInteger(day) || day < 1 || day > days) throw new ReportError(400, `「${name}」要排在第 1～${days} 天`);
    const time = typeof s.time === 'string' && s.time ? s.time : null;
    if (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ReportError(400, `「${name}」的時間看不懂`);
    const stay = s.stay == null ? null : Number(s.stay);
    if (stay !== null && !(Number.isInteger(stay) && stay >= 1 && stay <= 1440)) throw new ReportError(400, `「${name}」停留多久看不懂`);
    let id = typeof s.id === 'string' && STOP_ID_RE.test(s.id) ? s.id : '';
    if (!id || ids.has(id)) id = randomText(8, LOWER);
    ids.add(id);
    // 同一張只放在一站
    // 同一張可以放在好幾站（每天都回的飯店）
    const photos = [...new Set((Array.isArray(s.photos) ? s.photos : []).filter((x): x is string => typeof x === 'string' && PHOTO_ID_RE.test(x)))];
    if (photos.length > STOP_PHOTOS_MAX) throw new ReportError(400, `一站最多 ${STOP_PHOTOS_MAX} 張照片`);
    return {
      id,
      day,
      name,
      type: typeof s.type === 'string' && isType(s.type) ? s.type : 'other',
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      place: line(s.place, STOP_PLACE_MAX, '地點'),
      time,
      stay,
      what: line(s.what, STOP_WHAT_MAX, '「做什麼」') || null,
      note: lines(s.note, STOP_NOTE_MAX, '備註') || null,
      by: s.by === 'walk' || s.by === 'car' ? s.by : null,
      photos,
    };
  });
  for (let d = 1; d <= days; d++) if (stops.filter((s) => s.day === d).length > PLAN_DAY_STOPS) throw new ReportError(400, `一天最多 ${PLAN_DAY_STOPS} 站（第 ${d} 天超過了）`);
  stops.sort((a, c) => a.day - c.day);
  return { title, days, startDate, note, dayNotes, todos: readTodos(b.todos), gifts: readGifts(b.gifts), public: b.public === true, stops };
}

export async function readBody(env: Env, body: unknown): Promise<PlanInput> {
  const types = (Array.isArray((body as { stops?: unknown } | null)?.stops) ? (body as { stops: Array<{ type?: unknown }> }).stops : []).map((s) => s?.type);
  // 管理者剛新增的類型：這個 isolate 可能還沒讀到
  if (types.some((t) => typeof t === 'string' && t && !isStoreTypeOf('sights', t))) await loadCustomTypes(env, true);
  return readPlan(body, (t) => isStoreTypeOf('sights', t));
}

/** 之前存的沒有 by、photos */
const stopsOf = (r: { stops: string }): PlanStop[] => (JSON.parse(r.stops) as PlanStop[]).map((s) => ({ ...s, by: s.by ?? null, photos: s.photos ?? [], stay: s.stay ?? null }));
const todosOf = (r: { todos: string | null }): PlanTodo[] => JSON.parse(r.todos ?? '[]') as PlanTodo[];
const giftsOf = (r: { gifts: string | null }): PlanGift[] => JSON.parse(r.gifts ?? '[]') as PlanGift[];
/** 存的格式；null 是沒有送，不動原本的 */
const listText = (t: PlanTodo[] | PlanGift[] | null): string | null => (t ? JSON.stringify(t) : null);
const photosOf = (stops: PlanStop[]): string[] => [...new Set(stops.flatMap((s) => s.photos))];
function outOf(r: PlanRow, mine: boolean): PlanOut {
  return { id: r.id, title: r.title, days: r.days, startDate: r.start_date, note: r.note, dayNotes: dayNotesOf(r), todos: todosOf(r), gifts: giftsOf(r), public: !!r.public, postId: r.public ? postIdOf(r.pub_id) : null, stops: stopsOf(r), mine, updatedAt: r.updated_at };
}

/** 有寫來源的照片（開放授權的）一起帶出去，網頁才能標 */
const withCredits = async (env: Env, p: PlanOut): Promise<PlanOut> => ({ ...p, credits: await creditsOf(env, p.id) });

/** 我建的規劃，最近改的在前 */
export async function myPlans(env: Env, device: string | null): Promise<PlanSummary[]> {
  if (!device) return [];
  const { results } = await env.DB.prepare('SELECT * FROM sight_plans WHERE device_id = ? ORDER BY updated_at DESC LIMIT ?').bind(device, PLANS_MAX).all<PlanRow>();
  return results.map((r) => {
    const stops = stopsOf(r);
    return { id: r.id, title: r.title, days: r.days, startDate: r.start_date, public: !!r.public, postId: r.public ? postIdOf(r.pub_id) : null, stops: stops.length, names: stops.slice(0, 5).map((s) => s.name), updatedAt: r.updated_at };
  });
}

const GONE = '找不到這個規劃，可能已經刪掉了';
/** 用連結的 id 找；管理者也可以用公開的代碼（雷達上那則） */
async function rowOf(env: Env, id: string, admin: boolean): Promise<PlanRow> {
  const r = PLAN_ID_RE.test(id)
    ? await env.DB.prepare('SELECT * FROM sight_plans WHERE id = ?').bind(id).first<PlanRow>()
    : admin && PUB_ID_RE.test(id)
      ? await env.DB.prepare('SELECT * FROM sight_plans WHERE pub_id = ?').bind(id).first<PlanRow>()
      : null;
  if (!r) throw new ReportError(404, GONE);
  return r;
}

export async function getPlan(env: Env, id: string, device: string | null, admin: boolean): Promise<PlanOut> {
  const r = await rowOf(env, id, admin);
  return withCredits(env, outOf(r, admin || (!!device && r.device_id === device)));
}

// ---- 公開：放到雷達上（events） ----

const dayNotesText = (p: PlanInput): string | null => (p.dayNotes.some(Boolean) ? JSON.stringify(p.dayNotes) : null);
function dayNotesOf(r: Pick<PlanRow, 'days' | 'day_notes'>): Array<string | null> {
  const list = JSON.parse(r.day_notes ?? '[]') as Array<string | null>;
  return Array.from({ length: r.days }, (_, i) => list[i] ?? null);
}

/** 公開出去的文字：規劃名稱、行程和每天的備註、每一站寫的（審核、貼文內容都是這個） */
export function publicText(p: Pick<PlanInput, 'title' | 'note' | 'dayNotes' | 'stops'>): string {
  return [p.title, ...(p.note ? [p.note] : []), ...p.dayNotes.flatMap((n, i) => (n ? [`第 ${i + 1} 天：${n}`] : [])), ...p.stops.map((s, i) => `${i + 1}. ${s.name}${s.what ? `：${s.what}` : ''}${s.note ? `（${s.note.replace(/\n+/g, ' ')}）` : ''}`)].join('\n');
}
async function hashOf(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...h.slice(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const MODERATE_PROMPT = `你是「景點雷達」的內容審核員。使用者把自己排的旅遊規劃公開給大家看，你會看到規劃的名稱和每一站的名稱、要做什麼、備註。

大部分都應該允許，category 填 none：景點、餐廳、咖啡、夜市、飯店、車站的名稱，幾點到、要吃什麼、門票多少錢、交通怎麼走、對店家或景點的普通評價、開玩笑的話。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- attack：辱罵、嘲諷或貶低某個人或團體、沒有出處的指控
- hate：仇恨、歧視、威脅、暴力、色情或性交易
- privacy：某個人的手機、身分證、帳號，或寫明是某個人住家的地址（店家、飯店、景點的地址和電話不算）

拿不準就填 none。

例子：
「清邁三天兩夜 1. 帕辛寺：拜拜 2. 週日夜市：吃烤豬肉丸」→ none
「第一天住古城的民宿，老闆人很好」→ none
「3. 某某路 12 號 5 樓：我前男友王小明家，電話 0912-345-678」→ privacy

只輸出 JSON：{"category": "none" 或 "attack" 或 "hate" 或 "privacy", "reason": "不是 none 時用一句話說明；none 時空字串"}`;

/** 公開前檢查文字；null 是可以公開，不然是原因。兩個模型都問不到丟 503 */
async function refuse(env: Env, text: string): Promise<string | null> {
  const v = await classify(env, MODERATE_PROMPT, `規劃內容：\n「${text}」`, ['none', 'attack', 'hate', 'privacy']);
  if (!v) throw new ReportError(503, '暫時沒辦法檢查內容，請稍後再公開');
  return v.allowed ? null : (MODERATION_LABEL[v.category] ?? '內容不適合公開');
}

interface PlanEvent {
  id: number;
  status: string;
  ended_reason: string | null;
  extra: string | null;
}
const sidOf = (e: PlanEvent): string | null => {
  try {
    const sid = (JSON.parse(e.extra ?? '{}') as { plan?: { sid?: unknown } }).plan?.sid;
    return typeof sid === 'string' ? sid : null;
  } catch {
    return null;
  }
};
const LIVE = new Set(['upcoming', 'active', 'unlocated']);

/** 同一則裡用地點分是哪一站（改位置、回報問題照地點找）：地點一樣的加上名稱 */
function placeTexts(stops: PlanStop[]): string[] {
  return stops.map((s) => (!s.place ? s.name : stops.some((o) => o !== s && o.place === s.place) ? `${s.name}（${s.place}）` : s.place));
}

/** 每一站放上雷達（或更新、拿掉）：照 extra.plan.sid 對，改了名稱、順序還是同一筆（分享出去的連結不會斷）。回傳有幾站因為被下架過沒放上去 */
async function publish(env: Env, row: Pick<PlanRow, 'id' | 'pub_id'>, p: PlanInput, now: number): Promise<{ shown: number; blocked: number; hidden: number }> {
  const pics = await publicPhotos(env, row.id, photosOf(p.stops));
  const postId = postIdOf(row.pub_id);
  const text = publicText(p);
  await storePost(env, { id: postId, username: null, text, permalink: null, posted_at: now, keyword: null, source: 'plan', module: 'sights' }, now);
  // 標成判讀過、確認過：排程不會拿去給 AI 判讀
  await env.DB.prepare("UPDATE posts SET text = ?, processed_at = ?, checked_at = ?, confirm_state = 'confirmed' WHERE id = ?").bind(text, now, now, postId).run();
  const { results } = await env.DB.prepare('SELECT id, status, ended_reason, extra FROM events WHERE post_id = ? ORDER BY id').bind(postId).all<PlanEvent>();
  const had = new Map<string, PlanEvent>();
  for (const e of results) {
    const sid = sidOf(e);
    if (sid) had.set(sid, e);
  }
  const places = placeTexts(p.stops);
  const end = now + STORE_DAYS * 86400;
  const updates: D1PreparedStatement[] = [];
  const used = new Set<number>();
  const inDay = new Map<number, number>();
  /** 哪幾天的備註放過了 */
  const noted = new Set<number>();
  let shown = 0;
  let blocked = 0;
  // 管理者下架、大家回報拿掉的不放回去；放滿一年過期的可以
  for (const [i, s] of p.stops.entries()) {
    const nth = (inDay.get(s.day) ?? 0) + 1;
    inDay.set(s.day, nth);
    const e = had.get(s.id);
    if (e && !LIVE.has(e.status) && e.ended_reason !== 'expired') {
      blocked++;
      continue;
    }
    const abroad = abroadOf(s.place);
    const shots = s.photos.flatMap((x) => pics.get(x) ?? []);
    const photos = shots.map((x) => x.code);
    const credits = Object.fromEntries(shots.flatMap((x) => (x.credit ? [[x.code, x.credit]] : [])));
    const extra = JSON.stringify({
      ...storeExtra(s.type, null, sightTypes()),
      // 行程的備註只放在第一站、每天的備註放在那天的第一站（每一站都放會重複很多次）。不放出發日期（使用者確認過的：公開的不顯示哪天出發）
      plan: { title: p.title, n: i + 1, sid: s.id, days: p.days, day: s.day, i: nth, ...(s.time ? { time: s.time } : {}), ...(s.stay ? { stay: s.stay } : {}), ...(s.what ? { what: s.what } : {}), ...(s.note ? { note: s.note } : {}), ...(photos.length > 0 ? { photos } : {}), ...(Object.keys(credits).length > 0 ? { credits } : {}), ...(p.note && shown === 0 ? { about: p.note } : {}), ...(p.dayNotes[s.day - 1] && !noted.has(s.day) ? { dayNote: p.dayNotes[s.day - 1] } : {}) },
    });
    noted.add(s.day);
    if (e) {
      used.add(e.id);
      updates.push(
        env.DB.prepare(
          "UPDATE events SET title = ?, place_text = ?, place_query = ?, lat = ?, lng = ?, tz = ?, extra = ?, end_at = ?, approx_area = NULL, status = 'active', ended_reason = NULL, updated_at = ? WHERE id = ?",
        ).bind(s.name, places[i], places[i], s.lat, s.lng, abroad.tz, extra, end, now, e.id),
      );
    } else {
      const r = await insertPlanned(
        env,
        postId,
        {
          kind: 'store',
          title: s.name,
          item: null,
          start_at: now,
          end_at: end,
          place_text: places[i],
          place_query: places[i],
          lat: s.lat,
          lng: s.lng,
          confidence: 1,
          all_day: false,
          spot: false,
          approx_area: null,
          end_open: true,
          until_open: false,
          weekdays: null,
          ...abroad,
          extra,
        },
        now,
      );
      if (!r.event) continue;
    }
    shown++;
  }
  for (const e of results) {
    // 拿掉的站
    if (!used.has(e.id) && LIVE.has(e.status)) updates.push(env.DB.prepare('DELETE FROM events WHERE id = ?').bind(e.id));
  }
  if (updates.length > 0) await env.DB.batch(updates);
  return { shown, blocked, hidden: photosOf(p.stops).length - pics.size };
}

/** 改成不公開：公開過的那份（每一站、內文）直接刪掉，不留在資料庫；被下架過的那幾站留著記號，再公開時不放回去 */
const unpublish = (env: Env, r: PlanRow): D1PreparedStatement[] => [
  env.DB.prepare("DELETE FROM events WHERE post_id = ? AND (status IN ('upcoming', 'active', 'unlocated') OR ended_reason = 'expired')").bind(postIdOf(r.pub_id)),
  env.DB.prepare("UPDATE posts SET text = '' WHERE id = ?").bind(postIdOf(r.pub_id)),
  env.DB.prepare('UPDATE sight_plans SET public = 0 WHERE id = ?').bind(r.id),
  hidePhotos(env, r.id),
];

/** 存好的規劃照「公開」開關放上雷達或拿掉；note 是要跟使用者說的（沒放上去的原因） */
async function applyPublic(env: Env, r: PlanRow, p: PlanInput, now: number): Promise<{ row: PlanRow; note: string | null }> {
  if (!p.public) {
    if (r.public) await env.DB.batch(unpublish(env, r));
    return { row: { ...r, public: 0 }, note: null };
  }
  const h = await hashOf(publicText(p));
  if (r.checked !== h) {
    let bad: string | null;
    try {
      bad = await refuse(env, publicText(p));
    } catch (e) {
      // 審核暫時連不上：規劃存好了；本來就公開的，雷達上先留著上一版
      const msg = e instanceof ReportError ? e.message : '暫時沒辦法檢查內容，請稍後再公開';
      return { row: r, note: `規劃存好了，但${msg}${r.public ? '（雷達上還是改之前的）' : ''}` };
    }
    if (bad) {
      await env.DB.batch(unpublish(env, r));
      return { row: { ...r, public: 0 }, note: `規劃存好了，但沒有公開：${bad}。改掉後可以再打開「公開」` };
    }
  }
  const { shown, blocked, hidden } = await publish(env, r, p, now);
  await env.DB.prepare('UPDATE sight_plans SET public = ?, checked = ? WHERE id = ?').bind(shown > 0 ? 1 : 0, h, r.id).run();
  const notes = [
    ...(blocked > 0 ? [`有 ${blocked} 站被下架過，雷達上不會顯示`] : []),
    ...(hidden > 0 ? [`有 ${hidden} 張照片看得到個資或不適合公開，只有拿到連結的人看得到`] : []),
  ];
  const note = shown === 0 && blocked > 0 ? '規劃存好了，但這個規劃被下架過，不能再公開；用連結還是看得到' : notes.length > 0 ? `存好了。${notes.join('；')}` : null;
  return { row: { ...r, public: shown > 0 ? 1 : 0, checked: h }, note };
}

export interface PlanSaved {
  plan: PlanOut;
  note: string | null;
}

const count = async (env: Env, sql: string, binds: unknown[]): Promise<number> => (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? 0;

/** 新增一個規劃 */
export async function createPlan(env: Env, body: unknown, ip: string, device: string | null, admin: boolean, now: number): Promise<PlanSaved> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const p = await readBody(env, body);
  if ((await count(env, 'SELECT COUNT(*) AS n FROM sight_plans WHERE device_id = ?', [device])) >= PLANS_MAX) throw new ReportError(429, `一個人最多 ${PLANS_MAX} 個規劃，先刪掉不要的再新增`);
  if (!admin && (await count(env, 'SELECT COUNT(*) AS n FROM sight_plans WHERE ip_hash = ? AND created_at > ?', [ip, now - 3600])) >= NEW_PER_HOUR) throw new ReportError(429, '這一個小時新增太多規劃了，等一下再存（內容還留在這個瀏覽器）');
  p.stops = await ownPhotos(env, p.stops, device, null);
  const row = await env.DB.prepare(
    `INSERT INTO sight_plans (id, pub_id, device_id, ip_hash, title, days, start_date, note, day_notes, todos, gifts, stops, public, saves, saves_day, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?) RETURNING *`,
  )
    .bind(randomText(16, `${LOWER}ABCDEFGHIJKLMNOPQRSTUVWXYZ`), randomText(10, LOWER), device, ip, p.title, p.days, p.startDate, p.note, dayNotesText(p), listText(p.todos), listText(p.gifts), JSON.stringify(p.stops), dayOf(now), now, now)
    .first<PlanRow>();
  if (!row) throw new Error('sight_plans insert returned nothing');
  await linkPhotos(env, row.id, device, photosOf(p.stops));
  const r = await applyPublic(env, row, p, now);
  return { plan: await withCredits(env, outOf(r.row, true)), note: r.note };
}
const dayOf = (now: number): number => Math.floor((now + 8 * 3600) / 86400);

/** 改規劃：建立的人或管理者。管理者改別人的（從雷達上那則改）不動出發日期 */
export async function updatePlan(env: Env, id: string, body: unknown, device: string | null, admin: boolean, now: number): Promise<PlanSaved> {
  const r = await rowOf(env, id, admin);
  const own = !!device && r.device_id === device;
  if (!own && !admin) throw new ReportError(403, '只有建立的人可以改這個規劃');
  const p = await readBody(env, body);
  const day = dayOf(now);
  if (!admin && r.saves_day === day && r.saves >= SAVES_PER_DAY) throw new ReportError(429, '今天存太多次了，明天再改（內容還留在這個瀏覽器）');
  p.stops = await ownPhotos(env, p.stops, device, r.id);
  const row = await env.DB.prepare(
    `UPDATE sight_plans SET title = ?, days = ?, start_date = ?, note = ?, day_notes = ?, todos = COALESCE(?, todos), gifts = COALESCE(?, gifts), stops = ?, saves = CASE WHEN saves_day = ? THEN saves + 1 ELSE 1 END, saves_day = ?, updated_at = ? WHERE id = ? RETURNING *`,
  )
    .bind(p.title, p.days, own ? p.startDate : r.start_date, p.note, dayNotesText(p), listText(p.todos), listText(p.gifts), JSON.stringify(p.stops), day, day, now, r.id)
    .first<PlanRow>();
  if (!row) throw new ReportError(404, GONE);
  await linkPhotos(env, r.id, r.device_id, photosOf(p.stops));
  const done = await applyPublic(env, row, p, now);
  return { plan: await withCredits(env, outOf(done.row, true)), note: done.note };
}

/** 看規劃時直接打勾一件待辦、一樣伴手禮（不用打開修改）：只動那一件，建立的人或管理者 */
export const tickTodo = async (env: Env, id: string, body: unknown, device: string | null, admin: boolean): Promise<{ todos: PlanTodo[] }> => ({ todos: await tick(env, id, body, device, admin, 'todos', todosOf) });
export const tickGift = async (env: Env, id: string, body: unknown, device: string | null, admin: boolean): Promise<{ gifts: PlanGift[] }> => ({ gifts: await tick(env, id, body, device, admin, 'gifts', giftsOf) });
async function tick<T extends PlanTodo | PlanGift>(env: Env, id: string, body: unknown, device: string | null, admin: boolean, col: 'todos' | 'gifts', of: (r: PlanRow) => T[]): Promise<T[]> {
  const b = (body ?? {}) as { id?: unknown; done?: unknown };
  // 兩台同時按：照最新的那份再改一次
  for (let i = 0; i < 3; i++) {
    const r = await rowOf(env, id, admin);
    if (!admin && (!device || r.device_id !== device)) throw new ReportError(403, '只有建立的人可以打勾');
    const list = of(r);
    const t = list.find((x) => x.id === b.id);
    if (!t) throw new ReportError(404, '這一件已經改過了，請重新整理');
    t.done = b.done === true;
    const w = await env.DB.prepare(`UPDATE sight_plans SET ${col} = ? WHERE id = ? AND ${col} = ?`).bind(JSON.stringify(list), r.id, r[col]).run();
    if (w.meta.changes) return list;
  }
  throw new ReportError(503, '剛好有別的裝置在改，請再按一次');
}

/** 刪掉規劃：公開過的那份、照片也一起刪 */
export async function deletePlan(env: Env, id: string, device: string | null, admin: boolean): Promise<{ ok: true }> {
  const r = await rowOf(env, id, admin);
  if (!admin && r.device_id !== device) throw new ReportError(403, '只有建立的人可以刪這個規劃');
  await deletePlanPhotos(env, r.id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM events WHERE post_id = ?').bind(postIdOf(r.pub_id)),
    env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postIdOf(r.pub_id)),
    env.DB.prepare('DELETE FROM sight_plans WHERE id = ?').bind(r.id),
  ]);
  return { ok: true };
}

/** 排程清理：一年沒改的規劃刪掉；IP 的雜湊過了保存期限清掉 */
export async function purgePlans(env: Env, now: number, cutoff: number): Promise<number> {
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM sight_plans WHERE updated_at < ?').bind(now - KEEP_SEC),
    env.DB.prepare('UPDATE sight_plans SET ip_hash = NULL WHERE created_at < ? AND ip_hash IS NOT NULL').bind(cutoff),
  ]);
  return r[0].meta.changes ?? 0;
}
