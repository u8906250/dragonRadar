import type { RatBoard, RatFinish } from './rat-rules';
import type { AdminPending } from './admin-news';
import type { MapSpot } from './map-link';
import type { PlanAnswer } from './plan-edits';
import type { TextPlan } from './plan-locate';
import type { Plan, PlanBody, PlanGift, PlanSummary, PlanTodo } from './plans';
import type { LatLng } from './geo';
import type { LegBy, LegReply } from './road-leg';
import type { CustomType } from './topic-icons';
import type { WoofBuild } from './woof-build';
import type { BottleOut, BottleProof, EditInput, EventOut, IssueUpdate, KeywordInfo, KeywordRules, LocateResult, MyBottles, MyReport, PickedBottle, RouteOut, SubmitResult } from './types';

/** 正式環境的 Worker 網址；本機開發打 localhost，VITE_API_BASE 可覆寫（空字串視為未設定，CI 沒設變數時會傳空字串） */
const PROD_API_BASE = 'https://dragon-radar.happybadminton.workers.dev';
const isLocal = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || (isLocal ? 'http://localhost:8787' : PROD_API_BASE)).replace(/\/$/, '');

/** 收多久以後開始的（跟伺服器的 MAX_FUTURE_SEC 一樣；v1.851 21 → 60 天，2026-12-09 → 90 天） */
export const MAX_AHEAD_DAYS = 90;

export async function fetchEvents(origin: LatLng, radiusKm: number, keywords: string[], module = 'current', aheadH = MAX_AHEAD_DAYS * 24): Promise<EventOut[]> {
  const u = new URL(`${API_BASE}/api/events`);
  if (module !== 'current') u.searchParams.set('module', module);
  u.searchParams.set('lat', origin.lat.toFixed(5));
  u.searchParams.set('lng', origin.lng.toFixed(5));
  u.searchParams.set('radius_km', String(radiusKm));
  if (keywords.length > 0) u.searchParams.set('keywords', keywords.join(','));
  // 官方行程常是幾天後的，清單列出 90 天內的（伺服器收 90 天內開始的，v1.851 從 21 天改成 60 天、2026-12-09 改成 90 天），雷達只畫快開始的
  u.searchParams.set('horizon_h', String(aheadH));
  const r = await fetch(u.toString());
  if (!r.ok) throw new Error(`API ${r.status}`);
  const j = (await r.json()) as { events: EventOut[] };
  return j.events;
}

/** 今天的車掃路線；讀不到就當沒有，不影響其他資料 */
export async function fetchRoutes(): Promise<RouteOut[]> {
  try {
    const r = await fetch(`${API_BASE}/api/routes`);
    if (!r.ok) return [];
    return ((await r.json()) as { routes?: RouteOut[] }).routes ?? [];
  } catch {
    return [];
  }
}

/** types：管理者新增的類型（topic-icons.ts registerCustomTypes） */
type Health = { ok: boolean; mode: 'live' | 'mock' | 'unconfigured'; version?: string; reports?: boolean; reportModules?: string[]; types?: CustomType[] };
export async function fetchHealth(): Promise<Health> {
  const r = await fetch(`${API_BASE}/api/health`);
  if (!r.ok) throw new Error(`API ${r.status}`);
  return (await r.json()) as Health;
}

/** 判讀中的提示：現在用哪個模型（「Claude Haiku 4.5」）、預估幾秒（v1.831）；backup 是 Claude 不能用、改用備用模型的原因 */
export interface JudgeInfo {
  model: string;
  seconds: number;
  backup?: 'credit' | 'error';
}
export async function fetchJudgeInfo(module: string): Promise<JudgeInfo | null> {
  try {
    const r = await fetch(`${API_BASE}/api/reports/judge-info?module=${encodeURIComponent(module)}`);
    return r.ok ? ((await r.json()) as JudgeInfo) : null;
  } catch {
    return null;
  }
}

/** 市民之夜的直播派對地點（2026-11-27 只限今晚）：伺服器每 30 分鐘從選前之夜直播派對地圖讀一次 */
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
export async function fetchNightVenues(): Promise<{ venues: NightVenue[]; endAt: number; source: string } | null> {
  try {
    const r = await fetch(`${API_BASE}/api/night-venues`);
    return r.ok ? ((await r.json()) as { venues: NightVenue[]; endAt: number; source: string }) : null;
  } catch {
    return null;
  }
}

export async function fetchKeywords(): Promise<{ max: number; userAdd?: boolean; keywords: KeywordInfo[]; rules?: KeywordRules }> {
  const r = await fetch(`${API_BASE}/api/keywords`);
  if (!r.ok) throw new Error(`API ${r.status}`);
  return (await r.json()) as { max: number; userAdd?: boolean; keywords: KeywordInfo[]; rules?: KeywordRules };
}

export type AddKeywordResult =
  | { ok: true; status: 'exists' | 'created' | 'reactivated'; keyword: KeywordInfo; keywords: KeywordInfo[] }
  | { ok: false; message: string };

export async function addKeyword(term: string): Promise<AddKeywordResult> {
  try {
    const r = await fetch(`${API_BASE}/api/keywords`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ term }),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string; status?: 'exists' | 'created' | 'reactivated'; keyword?: KeywordInfo; keywords?: KeywordInfo[] };
    if (!r.ok || !j.keyword || !j.status) return { ok: false, message: j.error ?? `新增失敗（${r.status}）` };
    return { ok: true, status: j.status, keyword: j.keyword, keywords: j.keywords ?? [] };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試' };
  }
}

type Result<T> = { ok: true; data: T } | { ok: false; message: string; status?: number };

async function postJson<T>(path: string, body: unknown): Promise<Result<T>> {
  try {
    const r = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) return { ok: false, message: j.error ?? `送出失敗（${r.status}）` };
    return { ok: true, data: j };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試' };
  }
}

// ---- 全螢幕雷達的搜尋地址（v1.785）----

/** 伺服器查到的地點（worker/src/geo-search.ts 的 PlaceHit） */
export interface PlaceHit {
  name: string;
  area: string;
  kind: string;
  lat: number;
  lng: number;
  /** 飛過去時雷達的範圍（外圈幾公里） */
  km: number;
}

/** 查地址、地名、路名（台灣；國外的要寫完整的地址）；near 是畫面中心，只送 0.5 度的格子（約 50 公里）讓近的排前面 */
export async function searchPlaces(q: string, near: LatLng | null): Promise<Result<PlaceHit[]>> {
  try {
    const u = new URL(`${API_BASE}/api/geo-search`);
    u.searchParams.set('q', q);
    if (near) {
      u.searchParams.set('lat', String(Math.round(near.lat * 2) / 2));
      u.searchParams.set('lng', String(Math.round(near.lng * 2) / 2));
    }
    const r = await fetch(u.toString());
    const j = (await r.json().catch(() => ({}))) as { hits?: PlaceHit[]; error?: string };
    if (!r.ok) return { ok: false, message: j.error ?? `查詢失敗（${r.status}）`, status: r.status };
    return { ok: true, data: j.hits ?? [] };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試' };
  }
}

/** 手機分享的 Google 地圖短連結是哪個地點（worker/src/mapLink.ts） */
export async function fetchMapLink(url: string): Promise<Result<MapSpot>> {
  try {
    const r = await fetch(`${API_BASE}/api/map-link`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
    const j = (await r.json().catch(() => ({}))) as { spot?: MapSpot; error?: string };
    return r.ok && j.spot ? { ok: true, data: j.spot } : { ok: false, message: j.error ?? `查詢失敗（${r.status}）`, status: r.status };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試' };
  }
}

/** 伴手禮貼上 Threads 貼文：AI 讀文字和照片抓重點（worker/src/giftPost.ts）；幾秒到十幾秒 */
export interface GiftPost {
  link: string;
  items: Array<{ text: string; place: string | null; note: string | null }>;
  /** Claude 連不上，只讀了文字 */
  textOnly?: boolean;
  /** 貼文是影片，看不到內容 */
  video?: boolean;
}
/** text：已經寫了要買什麼的，只抓那一樣的重點 */
export async function readGiftPost(url: string, text: string): Promise<Result<GiftPost>> {
  try {
    const r = await fetch(`${API_BASE}/api/gift-post`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, text }), signal: AbortSignal.timeout(90_000) });
    const j = (await r.json().catch(() => ({}))) as GiftPost & { error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, message: j.error ?? `讀取失敗（${r.status}），請再試一次`, status: r.status };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再按「AI 抓重點」' };
  }
}

// ---- 手機推播 ----

/** 推播用的伺服器公鑰；拿不到就是 null（推播先不開） */
export async function fetchPushKey(): Promise<string | null> {
  try {
    const r = await fetch(`${API_BASE}/api/push/key`);
    if (!r.ok) return null;
    return ((await r.json()) as { key?: string }).key ?? null;
  } catch {
    return null;
  }
}

/** 送出推播訂閱和約略位置（伺服器只存到小數點後 3 位）；換位置時再送一次 */
export function savePushSubscription(sub: PushSubscription, at: LatLng): Promise<Result<{ ok: true; created: boolean }>> {
  // 時區：深夜不推照這支手機的當地時間（國外的人）
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return undefined;
    }
  })();
  return postJson('/api/push/subscribe', { subscription: sub.toJSON(), lat: Number(at.lat.toFixed(3)), lng: Number(at.lng.toFixed(3)), tz });
}

export function deletePushSubscription(endpoint: string): Promise<Result<{ ok: true }>> {
  return postJson('/api/push/unsubscribe', { endpoint });
}

// ---- 漂流瓶：不用登入，用瀏覽器裡的隨機裝置代碼（x-device 標頭）認自己丟的、撿的 ----
const LS_DEVICE = 'dr.device';
let deviceMem = '';

/** 這個瀏覽器的裝置代碼；第一次用時產生。瀏覽器不能存資料時，這次開著的期間有效 */
export function deviceCode(): string {
  try {
    let v = localStorage.getItem(LS_DEVICE);
    if (!v || !/^[0-9a-f-]{36}$/i.test(v)) {
      v = crypto.randomUUID();
      localStorage.setItem(LS_DEVICE, v);
    }
    return v;
  } catch {
    if (!deviceMem) deviceMem = crypto.randomUUID();
    return deviceMem;
  }
}

// ---- 帳號（選用，passkey 登入）：登入的 token 存在這個瀏覽器，跟裝置代碼一起送（x-account 標頭）；伺服器就把收集卡、許願…認成帳號的 ----
const LS_ACCOUNT = 'dr.account';
let accountMem: string | null = null;

/** 這個瀏覽器登入的帳號 token；沒登入是 null */
export function accountToken(): string | null {
  try {
    return localStorage.getItem(LS_ACCOUNT) ?? accountMem;
  } catch {
    return accountMem;
  }
}

/** 登入：存 token；登出：null（暱稱也一起清掉） */
export function setAccountToken(token: string | null): void {
  accountMem = token;
  if (!token) cacheNickname(null);
  try {
    if (token) localStorage.setItem(LS_ACCOUNT, token);
    else localStorage.removeItem(LS_ACCOUNT);
  } catch {
    /* 不能存就這次開著的期間有效 */
  }
}

/**
 * 帳號的暱稱（這個瀏覽器存一份，卡片、許願、漂流瓶的署名直接拿來用；打開帳號、開網頁時跟伺服器對一次，account.ts）。
 * 沒登入、沒取暱稱是 null
 */
const LS_NICKNAME = 'dr.nickname';
export function cachedNickname(): string | null {
  if (!accountToken()) return null;
  try {
    return localStorage.getItem(LS_NICKNAME) || null;
  } catch {
    return null;
  }
}
export function cacheNickname(nickname: string | null): void {
  try {
    if (nickname) localStorage.setItem(LS_NICKNAME, nickname);
    else localStorage.removeItem(LS_NICKNAME);
  } catch {
    /* 不能存就算了 */
  }
}

function deviceHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'x-device': deviceCode() };
  const t = accountToken();
  if (t) h['x-account'] = t;
  return h;
}

async function deviceJson<T>(path: string, method = 'GET', body?: unknown, retried = false, extra: Record<string, string> = {}): Promise<Result<T>> {
  // 讀取的請求碰到暫時失敗（503、連線中斷）自動再試一次；寫入的不重送，伺服器那邊已經重試過
  const again = async (): Promise<Result<T> | null> => {
    if (method !== 'GET' || retried) return null;
    await new Promise((r) => setTimeout(r, 800));
    return deviceJson<T>(path, method, body, true, extra);
  };
  try {
    const headers = { ...deviceHeaders(), ...extra };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(`${API_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 503) {
      const a = await again();
      if (a) return a;
    }
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) return { ok: false, message: j.error ?? `暫時失敗，請再試一次（${r.status}）`, status: r.status };
    return { ok: true, data: j };
  } catch {
    return (await again()) ?? { ok: false, message: '連線失敗，請稍後再試' };
  }
}

/** 管理者還沒處理的回報（各區的編號；2026-12-24）；token 不對、連不上回 null */
export async function fetchAdminPending(adminToken: string): Promise<AdminPending | null> {
  try {
    const r = await fetch(`${API_BASE}/api/admin/pending`, { headers: { authorization: `Bearer ${adminToken}` } });
    return r.ok ? ((await r.json()) as AdminPending) : null;
  } catch {
    return null;
  }
}

/** 自己回報的那則或管理者（帶管理 token）直接改：移位置、改店家類型 */
async function directFix<T>(path: string, body: unknown, adminToken?: string): Promise<Result<T>> {
  try {
    const headers: Record<string, string> = { ...deviceHeaders(), 'content-type': 'application/json' };
    if (adminToken) headers.authorization = `Bearer ${adminToken}`;
    const r = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) return { ok: false, message: j.error ?? `暫時失敗，請再試一次（${r.status}）`, status: r.status };
    return { ok: true, data: j };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試' };
  }
}

/** 地點錯誤直接移位置（v1.808）：自己回報的那則，或管理者（帶管理 token） */
export const moveEvent = (id: number, at: LatLng, adminToken?: string): Promise<Result<{ ok: true; moved: number }>> =>
  directFix(`/api/events/${id}/move`, { lat: at.lat, lng: at.lng }, adminToken);

/** 店家類型錯誤直接改（type 是店家類型 key）：自己回報的那家，或管理者（帶管理 token） */
/** 管理者新增類型（2026-11-30）：{ scope, label, icon }，回傳新增的類型（顏色伺服器配） */
export const createCustomType = (body: { scope: CustomType['scope']; label: string; icon: string }, adminToken: string): Promise<Result<{ type: CustomType }>> =>
  directFix('/api/admin/types', body, adminToken);

/** 店家營業時間錯誤直接改（Google 地圖複製的格式也可以）：自己回報的那家，或管理者（帶管理 token） */
export const fixStoreHours = (id: number, hours: string, adminToken?: string): Promise<Result<{ ok: true; changed: number; hours: string }>> =>
  directFix(`/api/events/${id}/store-hours`, { hours }, adminToken);

/**
 * 美食品味手動新增店家（2026-11-30）：{ type, name, place, hours, link, tags }，名稱、地點必填，直接放上雷達；
 * 新增的人算這家店的回報人（我的回報、直接改類型、營業時間、位置）
 */
export interface ShopForm {
  type: string;
  name: string;
  place: string;
  hours: string;
  link: string;
  /** 關鍵字（不含 #），最多 8 個 */
  tags: string[];
}
export const addFoodShop = (body: ShopForm, adminToken?: string): Promise<Result<{ ok: true; eventId: number; postId: string; title: string; hours: string | null; approxArea: string | null }>> =>
  directFix('/api/food/shops', body, adminToken);

/** 景點雷達手動新增一個景點（2026-12-23）：跟店家一樣的欄位，多收在雷達上點好的位置 */
export const addSight = (body: ShopForm & { lat?: number; lng?: number }, adminToken?: string): ReturnType<typeof addFoodShop> => directFix('/api/sights/spots', body, adminToken);

// ---- 景點雷達自己排的規劃（2026-12-23，plans.ts）：不公開的只有拿到連結的人看得到 ----

async function planReq<T>(path: string, method: string, body: unknown, adminToken?: string): Promise<Result<T>> {
  try {
    const headers: Record<string, string> = { ...deviceHeaders(), ...(body ? { 'content-type': 'application/json' } : {}), ...(adminToken ? { authorization: `Bearer ${adminToken}` } : {}) };
    const r = await fetch(`${API_BASE}/api/plans${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) return { ok: false, message: j.error ?? `連線失敗（${r.status}）`, status: r.status };
    return { ok: true, data: j };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試' };
  }
}
/** 照順序的幾站 → 每兩站之間搭車（或走路）多久、沿路的線；查不到是 null */
export async function fetchLegs(pts: LatLng[], by: LegBy): Promise<LegReply[] | null> {
  try {
    const r = await fetch(`${API_BASE}/api/route-legs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ points: pts.map((p) => [p.lat, p.lng]), by }) });
    return r.ok ? ((await r.json()) as { legs: LegReply[] }).legs : null;
  } catch {
    return null;
  }
}
/** 規劃裡放一張照片（縮小過的 JPEG）：回傳代碼，存規劃時放進那一站的 photos */
export async function uploadPlanPhoto(photo: string): Promise<Result<{ id: string }>> {
  try {
    const r = await fetch(`${API_BASE}/api/plan-photos`, { method: 'POST', headers: { ...deviceHeaders(), 'content-type': 'application/json' }, body: JSON.stringify({ photo }) });
    const j = (await r.json().catch(() => ({}))) as { id: string; error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, message: j.error ?? `照片傳不上去（${r.status}）`, status: r.status };
  } catch {
    return { ok: false, message: '連線失敗，照片沒有傳上去，請再試一次' };
  }
}
export const planPhotoUrl = (id: string): string => `${API_BASE}/api/plan-photo/${id}`;
export const fetchMyPlans = (): Promise<Result<{ plans: PlanSummary[] }>> => planReq('', 'GET', null);
export const fetchPlan = (id: string, adminToken?: string): Promise<Result<Plan>> => planReq(`/${id}`, 'GET', null, adminToken);
/** 存規劃：id 是 null 就新增；note 是要跟使用者說的（例如沒公開的原因） */
export const savePlan = (id: string | null, body: PlanBody, adminToken?: string): Promise<Result<{ plan: Plan; note: string | null }>> => planReq(id ? `/${id}` : '', 'POST', body, adminToken);
/** 貼上的行程文字讀成每天每一站（worker/src/planText.ts）；半分鐘左右 */
export async function readPlanText(text: string): Promise<Result<TextPlan>> {
  try {
    const r = await fetch(`${API_BASE}/api/plan-text`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const j = (await r.json().catch(() => ({}))) as TextPlan & { error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, message: j.error ?? `讀取失敗（${r.status}），請再試一次`, status: r.status };
  } catch {
    return { ok: false, message: '連線失敗，請稍後再試（文字還在）' };
  }
}
/** 規劃「問 AI」（worker/src/planAsk.ts）：回答和建議怎麼改；大約 20 秒；一次 1 枚順幣，管理者也要 */
export async function askPlan(body: unknown, adminToken?: string): Promise<Result<PlanAnswer>> {
  try {
    const headers = { ...deviceHeaders(), 'content-type': 'application/json', ...(adminToken ? { authorization: `Bearer ${adminToken}` } : {}) };
    const r = await fetch(`${API_BASE}/api/plan-ask`, { method: 'POST', headers, body: JSON.stringify(body) });
    const j = (await r.json()) as PlanAnswer & { error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, message: j.error ?? `暫時失敗，請再試一次（${r.status}）`, status: r.status };
  } catch {
    return { ok: false, message: '連線斷了，沒收到回答。再按一次就好，不會多收順幣' };
  }
}
// ---- 小遊戲「滅鼠行動」（2026-12-28，worker/src/rat.ts；2026-12-29 開放給大家）----
const asAdmin = (t?: string): Record<string, string> => (t ? { authorization: `Bearer ${t}` } : {});
export const ratStart = (stage: string, adminToken?: string): Promise<Result<{ run: string; seed: number }>> => deviceJson('/api/rat/start', 'POST', { stage }, false, asAdmin(adminToken));
export const ratFinish = <T = RatFinish>(run: string, log: unknown, adminToken?: string): Promise<Result<T>> => deviceJson('/api/rat/finish', 'POST', { run, log }, false, asAdmin(adminToken));
export const ratBoard = (stage: string, adminToken?: string): Promise<Result<RatBoard>> => deviceJson(`/api/rat/board?stage=${encodeURIComponent(stage)}`, 'GET', undefined, false, asAdmin(adminToken));

/** 看規劃時打勾一件待辦 */
export const tickPlanTodo = (id: string, todo: string, done: boolean, adminToken?: string): Promise<Result<{ todos: PlanTodo[] }>> => planReq(`/${id}/todo`, 'POST', { id: todo, done }, adminToken);
/** 看規劃時打勾一樣伴手禮（買了） */
export const tickPlanGift = (id: string, gift: string, done: boolean, adminToken?: string): Promise<Result<{ gifts: PlanGift[] }>> => planReq(`/${id}/gift`, 'POST', { id: gift, done }, adminToken);
export const deletePlan = (id: string, adminToken?: string): Promise<Result<{ ok: true }>> => planReq(`/${id}`, 'DELETE', null, adminToken);

/** 管理者在回報問題直接改（2026-11-30）：標題／店名、活動類型（名稱）、時間（unix 秒，end null 是沒寫結束）、下架 */
/** 政黨雷達的市政問題結案、重新開啟（2026-12-10，只有管理者） */
export const closeIssue = (id: number, closed: boolean, adminToken: string): Promise<Result<{ changed: number; closed: boolean }>> => directFix(`/api/admin/events/${id}/close`, { closed }, adminToken);
export const fixEventTitle = (id: number, title: string, adminToken: string): Promise<Result<{ changed: number }>> => directFix(`/api/admin/events/${id}/title`, { title }, adminToken);
export const fixEventTopic = (id: number, topic: string, adminToken: string): Promise<Result<{ changed: number }>> => directFix(`/api/admin/events/${id}/topic`, { topic }, adminToken);
export const fixEventTime = (id: number, start: number, end: number | null, adminToken: string): Promise<Result<{ changed: number }>> =>
  directFix(`/api/admin/events/${id}/time`, { start, end }, adminToken);
export const takeDownEvent = (id: number, adminToken: string): Promise<Result<{ removed: number }>> => directFix(`/api/admin/events/${id}/takedown`, { scope: 'event' }, adminToken);

/**
 * 店家類型錯誤直接改：自己回報的那家，或管理者（帶管理 token）。sub 是細類（2026-12-03 使用者說餐廳、美容分細類）：
 * 細類的 key 是改成那個，null 是拿掉，沒給（undefined）伺服器留著原本的（不是新類型的細類就拿掉）
 */
export const fixStoreType = (id: number, type: string, adminToken?: string, sub?: string | null): Promise<Result<{ ok: true; changed: number }>> =>
  directFix(`/api/events/${id}/store-type`, { type, ...(sub !== undefined ? { sub } : {}) }, adminToken);

/**
 * 管理者把沒有貼文連結的店家直接複製到其他雷達（2026-12-03 使用者說台派、活動雷達加「複製到其他雷達」）：
 * added 放上去了、exists 之前複製過了、duplicate 那個雷達上已經有同一家
 */
export const copyStoreTo = (id: number, module: string, type: string, adminToken: string): Promise<Result<{ result: 'added' | 'exists' | 'duplicate'; eventId?: number; dupOf?: number }>> =>
  directFix(`/api/admin/events/${id}/copy`, { module, type }, adminToken);

/**
 * 市政問題加後續進度（2026-12-08）：Threads 貼文連結、標題（選填，沒寫 AI 摘一句）。
 * 管理者（帶管理 token）的直接顯示（approved），其他人的等管理頁審核（pending）
 */
export const addIssueUpdate = (id: number, url: string, title: string, adminToken?: string): Promise<Result<{ ok: true; status: 'approved' | 'pending'; titleAi: boolean; update: IssueUpdate }>> =>
  directFix(`/api/events/${id}/updates`, { url, title }, adminToken);
/** 管理者刪掉卡片上的一筆後續進度 */
export const deleteIssueUpdate = (updateId: number, adminToken: string): Promise<Result<{ ok: true }>> => directFix(`/api/admin/issue-updates/${updateId}`, { action: 'delete' }, adminToken);

/** 景點的照片不對直接拿掉（2026-12-02）：自己回報的那個，或管理者（帶管理 token） */
export const removeSightPhoto = (id: number, adminToken?: string): Promise<Result<{ ok: true }>> => directFix(`/api/events/${id}/no-photo`, {}, adminToken);

/** 店家的關鍵字直接改（改好的整組，2026-11-30）：自己回報的那家，或管理者（帶管理 token） */
export const fixStoreTags = (id: number, tags: string[], adminToken?: string): Promise<Result<{ ok: true; changed: number; tags: string[] }>> =>
  directFix(`/api/events/${id}/store-tags`, { tags }, adminToken);

/** 附近漂流中的瓶子；失敗回傳空陣列 */
export async function fetchBottles(origin: LatLng, radiusKm: number): Promise<BottleOut[]> {
  const r = await deviceJson<{ bottles?: BottleOut[] }>(`/api/bottles?lat=${origin.lat.toFixed(5)}&lng=${origin.lng.toFixed(5)}&radius_km=${radiusKm}`);
  return r.ok ? (r.data.bottles ?? []) : [];
}
/** 漂到汪星海上的瓶子（全部）；失敗回傳空陣列 */
export async function fetchWoofBottles(): Promise<BottleOut[]> {
  const r = await deviceJson<{ bottles?: BottleOut[] }>('/api/bottles?world=woof');
  return r.ok ? (r.data.bottles ?? []).filter((b) => b.world === 'woof') : [];
}
/**
 * 丟瓶子；photo 是瀏覽器縮小、重新存好的 JPEG（data URL），沒放是 null；land 是自己選的落點（at 的 1 km 內），沒選是 null（落在隨機位置）；
 * sign：署名（帳號的暱稱，伺服器自己查）
 */
export const dropBottle = (text: string, at: LatLng, photo: string | null = null, land: LatLng | null = null, sign = false): Promise<Result<PickedBottle>> =>
  deviceJson<PickedBottle>('/api/bottles', 'POST', { text, lat: at.lat, lng: at.lng, ...(land ? { land: { lat: land.lat, lng: land.lng } } : {}), ...(photo ? { photo } : {}), ...(sign ? { sign: true } : {}) });
/** 瓶子的照片（看得到內容的人才拿得到：丟的人、收藏的人、走到附近的人帶位置）：回傳可以放在 img 的網址，拿不到是 null；拿過的記起來 */
const photoUrls = new Map<number, Promise<string | null>>();
/**
 * 景點雷達的照片（回報貼文的第一張圖，伺服器存的，2026-12-02）：沒有照片的是 404。
 * ?v=3：v1.930 存到的是帳號的大頭貼、v1.932 的快取一天，改了網址才會重抓；v1.933 起伺服器每次用 ETag 確認（照片不對拿掉了馬上不見）
 */
export const sightPhotoUrl = (postId: string): string => `${API_BASE}/api/sight-photo/${encodeURIComponent(postId)}?v=3`;

export function fetchBottlePhoto(id: number, here?: BottleHere): Promise<string | null> {
  let p = photoUrls.get(id);
  if (!p) {
    const q = here?.at ? `?lat=${here.at.lat.toFixed(6)}&lng=${here.at.lng.toFixed(6)}&world=${here.world}` : '';
    p = fetch(`${API_BASE}/api/bottles/${id}/photo${q}`, { headers: deviceHeaders() })
      .then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : null))
      .catch(() => null);
    photoUrls.set(id, p);
    // 拿不到的不記，下次再試
    void p.then((u) => {
      if (!u) photoUrls.delete(id);
    });
  }
  return p;
}
/** 自己剛丟的瓶子：照片直接用手上的，不用再下載 */
export const rememberBottlePhoto = (id: number, url: string): void => void photoUrls.set(id, Promise.resolve(url));
/** 你在哪裡（打開來看、收藏、檢舉、看照片要帶）：at 是地球的 GPS 或你在汪星的位置，world 是你在哪一顆 */
export interface BottleHere {
  at: LatLng | null;
  world: 'earth' | 'woof';
}
const hereBody = (h?: BottleHere): Record<string, unknown> => (h?.at ? { lat: h.at.lat, lng: h.at.lng, world: h.world } : {});
/** 收藏（一個瓶子只有第一個人收藏得到）；自己丟的、收藏過的不用位置 */
export const pickBottle = (id: number, here?: BottleHere): Promise<Result<PickedBottle>> => deviceJson<PickedBottle>(`/api/bottles/${id}/pick`, 'POST', hereBody(here));
/** 打開來看（不收藏）：自己丟的、收藏過的隨時看得到，別人的要走到附近 */
export const readBottle = (id: number, here?: BottleHere): Promise<Result<PickedBottle>> => deviceJson<PickedBottle>(`/api/bottles/${id}/read`, 'POST', hereBody(here));
/** 分享出去的瓶子（沒有內容）：還在漂、被撿走了、不見了 */
/** 分享連結的瓶子還在不在（不給位置、時間，v1.669）：位置從附近的瓶子清單拿 */
export const fetchBottleInfo = (id: number): Promise<Result<{ id: number; state: 'active' | 'picked' | 'kept' | 'gone'; world?: 'earth' | 'woof'; yours?: boolean }>> => deviceJson(`/api/bottles/${id}`);
/** 瓶子證明（丟的人、撿到的人才拿得到） */
export const fetchBottleProof = (id: number): Promise<Result<BottleProof>> => deviceJson<BottleProof>(`/api/bottles/${id}/proof`);
export const verifyBottleProof = (p: BottleProof): Promise<Result<{ valid: boolean }>> => deviceJson<{ valid: boolean }>('/api/bottles/verify', 'POST', p);
export const fetchMyBottles = (): Promise<Result<MyBottles>> => deviceJson<MyBottles>('/api/bottles/mine');
/** 收回（就銷毀）：隨時都可以、不用走過去（v1.669） */
export const deleteBottle = (id: number): Promise<Result<{ ok: true }>> => deviceJson<{ ok: true }>(`/api/bottles/${id}`, 'DELETE', {});
/** 移出漂流瓶收藏（之後就看不到這封信了） */
export const uncollectLetter = (id: number): Promise<Result<{ collected: boolean }>> => deviceJson<{ collected: boolean }>(`/api/bottles/${id}/uncollect`, 'POST', {});
/** 回報問題（地點錯誤、時間錯誤…），只有管理者看得到；車掃可以指定哪一站（那一站的標題、預計經過時間） */
export type FeedbackKind = 'location' | 'time' | 'content' | 'topic' | 'tags' | 'photo' | 'not_event' | 'duplicate' | 'remove_stop' | 'other';
/** pin：地點錯誤時在小地圖上標的正確位置；topic：類型錯誤時選的正確類型（「講座」）；tags：店家改好的整組關鍵字 */
export const sendFeedback = (
  eventId: number,
  kind: FeedbackKind,
  note: string,
  stop?: { title: string; at: number | null },
  pin?: { lat: number; lng: number } | null,
  topic?: string | null,
  tags?: string[],
  /** 店家類型錯誤的細類（2026-12-03）：key 是應該是那個、null 是應該拿掉、沒給是不改 */
  sub?: string | null,
): Promise<Result<{ ok: true; duplicate: boolean }>> =>
  deviceJson<{ ok: true; duplicate: boolean }>(`/api/events/${eventId}/feedback`, 'POST', {
    kind,
    note,
    ...(stop ? { stop: stop.title, stopAt: stop.at } : {}),
    ...(pin ? { lat: pin.lat, lng: pin.lng } : {}),
    ...(topic ? { topic } : {}),
    ...(topic && sub !== undefined ? { sub } : {}),
    ...(tags ? { tags } : {}),
  });
/** 回報地點錯誤的「查地點」：查到的標在表單的小地圖上 */
export const locateFeedbackPlace = (eventId: number, place: string): Promise<Result<{ found: boolean; lat: number | null; lng: number | null; name: string | null; approxArea: string | null }>> =>
  deviceJson(`/api/events/${eventId}/locate`, 'POST', { place });
/** 檢舉：收藏的人不用位置，走到附近看的人帶位置 */
export const reportBottle = (id: number, here?: BottleHere): Promise<Result<{ hidden: boolean }>> => deviceJson<{ hidden: boolean }>(`/api/bottles/${id}/report`, 'POST', hereBody(here));

// 回報也帶裝置代碼：伺服器記下是哪個瀏覽器回報的，之後可以自己刪除
/** 貼上 Threads 貼文，或活動通、OPENTIX、Peatix、Luma、KKTIX 活動頁的連結，後端讀取並判讀，可能要十幾秒 */
/** adminToken：管理者帶管理 token，每小時可以回報 50 則（一般 20 則；v1.833） */
/** planOf：景點規劃的後續貼文，加到哪個規劃（規劃其中一站的編號；2026-12-08） */
export const submitLink = (url: string, module = 'current', adminToken?: string, planOf?: number): Promise<Result<SubmitResult>> =>
  deviceJson<SubmitResult>('/api/reports', 'POST', { url, module, ...(planOf ? { planOf } : {}) }, false, adminToken ? { authorization: `Bearer ${adminToken}` } : {});
/** 判讀結果對：放上雷達 */
/** adminToken：管理者確認看不出是台派的店家也直接放上雷達（2026-12-02） */
const adminAuth = (adminToken?: string): Record<string, string> => (adminToken ? { authorization: `Bearer ${adminToken}` } : {});
export const confirmReport = (c: { postId: string; token: string }, adminToken?: string): Promise<Result<SubmitResult>> => deviceJson<SubmitResult>('/api/reports/confirm', 'POST', c, false, adminAuth(adminToken));
/** 貼文沒寫地點或時間：補充後再判讀一次 */
export const supplementReport = (c: { postId: string; token: string }, note: string, adminToken?: string): Promise<Result<SubmitResult>> =>
  deviceJson<SubmitResult>('/api/reports/supplement', 'POST', { ...c, note }, false, adminAuth(adminToken));
/** 台派雷達：判成台派、雷達上已經有的店家，把這則補充到那家店（管理者直接算進台派分數，其他人送審核；2026-12-13） */
export const supportStore = (
  c: { postId: string; token: string },
  eventId: number,
  adminToken?: string,
  /** 留下的新標籤（回報結果列的，拿掉不適合的；沒給照全部） */
  tags?: string[],
): Promise<Result<{ ok: true; status: 'approved' | 'pending'; eventId: number; storeTitle: string; tagsAdded?: string[]; event: EventOut | null; reward?: SubmitResult['reward'] }>> =>
  deviceJson('/api/reports/support', 'POST', { ...c, eventId, ...(tags ? { tags } : {}) }, false, adminAuth(adminToken));
/** 洋流的活動：直接改每一場的標題、時間、地點、地圖位置，回傳新的預覽。時間是活動當地的（localTimes），伺服器看地點換算 */
export const editReport = (c: { postId: string; token: string }, items: EditInput[], adminToken?: string): Promise<Result<SubmitResult>> =>
  deviceJson<SubmitResult>('/api/reports/edit', 'POST', { ...c, items, localTimes: true }, false, adminAuth(adminToken));
/** 修改表單先查填的地點，在小地圖上標出來 */
export const locatePlace = (c: { postId: string; token: string }, place: string): Promise<Result<LocateResult>> =>
  deviceJson<LocateResult>('/api/reports/locate', 'POST', { ...c, place });
/** 台派雷達看不出是台派的店家：送給管理者判斷，note 寫為什麼是台派（選填） */
export const reviewReport = (c: { postId: string; token: string }, note: string): Promise<Result<SubmitResult>> => deviceJson<SubmitResult>('/api/reports/review', 'POST', { ...c, note });
/** 判讀錯了：不放，note 寫哪裡錯 */
export const rejectReport = (c: { postId: string; token: string }, note: string): Promise<Result<{ ok: true }>> => deviceJson<{ ok: true }>('/api/reports/reject', 'POST', { ...c, note });
/** 我的回報：30 天內用這個瀏覽器回報的 */
export const fetchMyReports = (): Promise<Result<{ reports: MyReport[] }>> => deviceJson<{ reports: MyReport[] }>('/api/reports/mine');
/** 刪除自己的回報：雷達上這則的發放、活動一起拿掉 */
export const withdrawReport = (postId: string): Promise<Result<{ ok: true; removed: number }>> =>
  deviceJson<{ ok: true; removed: number }>(`/api/reports/${encodeURIComponent(postId)}`, 'DELETE');

/**
 * 中山公園的標記（管理者在 3D 公園裡標的路燈、長椅等）：種類、經緯度、面向（度，0 是北、順時針，長椅坐的人面向哪）、備註；
 * 草地、地板是一塊長方形（w 寬、l 長，公尺，長的那邊朝 heading），樹的 w 是樹冠多寬、src 是從航照判讀的哪一棵移過來（2026-12-08）
 */
export type ParkMarkKind = 'lamp' | 'bench' | 'slab' | 'slablong' | 'vending' | 'bin' | 'stele' | 'grass' | 'floor' | 'ground' | 'tree' | 'other';
export interface ParkMarkIn {
  kind: ParkMarkKind;
  lat: number;
  lng: number;
  heading: number;
  note: string | null;
  w?: number | null;
  l?: number | null;
  src_lat?: number | null;
  src_lng?: number | null;
}
export interface ParkMark extends ParkMarkIn {
  id: number;
  created_at: number;
  updated_at: number;
}
async function adminJson<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API_BASE}${path}`, { ...init, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${token}` } });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(r.status === 401 ? '管理 token 不對或已經換了' : (j.error ?? `API ${r.status}`));
  return j;
}
/** 大家都看得到的公園標記（3D 國館畫出來；沒有備註），讀不到就當沒有 */
export async function fetchPublicParkMarks(): Promise<ParkMark[]> {
  try {
    const r = await fetch(`${API_BASE}/api/park-marks`);
    if (!r.ok) return [];
    const j = (await r.json()) as { marks?: Array<Omit<ParkMark, 'note' | 'created_at' | 'updated_at'>> };
    return (j.marks ?? []).map((m) => ({ ...m, note: null, created_at: 0, updated_at: 0 }));
  } catch {
    return [];
  }
}
/** 列出公園的標記（要管理 token） */
export async function fetchParkMarks(token: string): Promise<ParkMark[]> {
  return (await adminJson<{ marks: ParkMark[] }>(token, '/api/admin/park-marks')).marks;
}
/** 新增（沒有 id）或改一個標記（整個換掉） */
export async function saveParkMark(token: string, m: ParkMarkIn, id?: number): Promise<ParkMark> {
  return (await adminJson<{ mark: ParkMark }>(token, `/api/admin/park-marks${id ? `/${id}` : ''}`, { method: 'POST', body: JSON.stringify(m) })).mark;
}
export async function deleteParkMark(token: string, id: number): Promise<void> {
  await adminJson<{ ok: true }>(token, `/api/admin/park-marks/${id}`, { method: 'DELETE' });
}

/**
 * 3D 汪星的建造小幫手（2026-12-16；12-17 起大家都可以用順幣請他蓋）：
 * job 是自己最近一次（管理者看得到別人的）：think 在想、在蓋，photos 等 3D 拍照給他看
 */
export interface WoofBuilderJob {
  id: number;
  /** 汪星的作品，還是地球的市政提案（哪一則市政問題）（2026-12-22 起） */
  world?: 'woof' | 'earth';
  issue?: number | null;
  text: string;
  status: 'think' | 'photos' | 'done' | 'failed';
  reply: string;
  build: number | null;
  version: number | null;
  at: number;
  /** 花了多少美元、是不是別人用順幣請他蓋的（只給管理者） */
  usd?: number;
  asked?: boolean;
}
export interface WoofBuilderState {
  job: WoofBuilderJob | null;
  /** 在幫別人蓋 */
  others: boolean;
  /** 這個月的額度用完了 */
  full: boolean;
  /** 這個月花了多少、最多多少美元（只給管理者） */
  spent?: number;
  cap?: number;
  /** 蓋一次幾枚順幣、你有幾枚（管理者不用順幣） */
  cost?: number;
  coins?: number;
  /** 一般人一週一個市政提案：下一次什麼時候可以提（秒；現在就可以是沒有） */
  nextProposal?: number;
}
export interface WoofBuilderApi {
  admin: boolean;
  state(): Promise<WoofBuilderState>;
  /** 請他蓋（build：改看著的那一個；photo：現在看到的樣子，JPEG 的 data:） */
  ask(q: { text: string; lat: number; lng: number; heading: number; build?: number; photo?: string; world?: 'earth'; issue?: number }): Promise<WoofBuilderState>;
  photos(q: { job: number; version: number | null; photos: Array<{ name: string; data: string }> }): Promise<WoofBuilderState>;
  /** 拆掉、還原成上一版（沒有上一版丟出錯誤） */
  remove(id: number): Promise<unknown>;
  undo(id: number): Promise<unknown>;
  /** 叫他停、作品公開／收回（只有管理者） */
  stop(): Promise<WoofBuilderState>;
  setPublic(id: number, on: boolean): Promise<unknown>;
}
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
/** 有管理 token 的走管理 API（不用順幣），其他人用裝置代碼認人 */
export function woofBuilderApi(token?: string): WoofBuilderApi {
  if (token) {
    const at = '/api/admin/woof-builder';
    const of = (id: number): string => `/api/admin/woof-builds/${id}`;
    return {
      admin: true,
      state: () => adminJson(token, at),
      ask: (q) => adminJson(token, at, post(q)),
      photos: (q) => adminJson(token, `${at}/photos`, post(q)),
      stop: () => adminJson(token, `${at}/stop`, post({})),
      setPublic: (id, on) => adminJson(token, `${of(id)}/public`, post({ public: on })),
      remove: (id) => adminJson(token, of(id), { method: 'DELETE' }),
      undo: async (id) => {
        const { versions } = await adminJson<{ versions: Array<{ version: number }> }>(token, `${of(id)}/versions`);
        if (!versions.length) throw new Error('沒有上一版');
        return adminJson(token, `${of(id)}/restore`, post({ version: versions[0].version }));
      },
    };
  }
  const call = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    const r = await deviceJson<T>(path, method, body);
    if (!r.ok) throw new Error(r.message);
    return r.data;
  };
  const no = (): Promise<never> => Promise.reject(new Error('只有管理者可以'));
  return {
    admin: false,
    state: () => call('/api/woof-builder'),
    ask: (q) => call('/api/woof-builder', 'POST', q),
    photos: (q) => call('/api/woof-builder/photos', 'POST', q),
    stop: no,
    setPublic: no,
    remove: (id) => call(`/api/woof-builds/${id}`, 'DELETE'),
    undo: (id) => call(`/api/woof-builds/${id}/undo`, 'POST', {}),
  };
}

/** 汪星的作品（2026-12-16 Claude 在國館外面蓋的）：公開的、自己請小幫手蓋的；有管理 token 的全部都有。讀不到就當成沒有 */
export async function fetchWoofBuilds(token?: string): Promise<WoofBuild[]> {
  // token 過期的照一般人看
  const all = token ? await adminJson<{ builds: WoofBuild[] }>(token, '/api/admin/woof-builds').catch(() => null) : null;
  if (all) return all.builds ?? [];
  const r = await deviceJson<{ builds?: WoofBuild[] }>('/api/woof-builds');
  return r.ok ? (r.data.builds ?? []) : [];
}

/**
 * 地球 3D 的市政提案（2026-12-22 使用者說小幫手替市政問題想辦法、大家評分、管理員決定）：公開的、沒被說不採用的、自己請他提的，
 * 有管理 token 的全部都有（連草稿、不採用的）。都帶評分。讀不到就當成沒有
 */
export async function fetchCivicProposals(token?: string): Promise<WoofBuild[]> {
  const all = token ? await adminJson<{ proposals: WoofBuild[] }>(token, '/api/admin/civic-proposals').catch(() => null) : null;
  if (all) return all.proposals ?? [];
  const r = await deviceJson<{ proposals?: WoofBuild[] }>('/api/civic-proposals');
  return r.ok ? (r.data.proposals ?? []) : [];
}
/** 給市政提案打分數（1～5 顆星，再打一次是改） */
export async function rateCivicProposal(id: number, stars: number): Promise<WoofBuild> {
  const r = await deviceJson<{ proposal: WoofBuild }>(`/api/civic-proposals/${id}/rate`, 'POST', { stars });
  if (!r.ok) throw new Error(r.message);
  return r.data.proposal;
}
/** 管理員決定採不採用（null 改回還沒決定）；回傳這次給了請他提的人幾枚順幣（第一次採用別人請他提的給 100 枚） */
export async function decideCivicProposal(token: string, id: number, decision: 'adopted' | 'rejected' | null): Promise<number> {
  return (await adminJson<{ ok: true; reward?: number }>(token, `/api/admin/civic-proposals/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) })).reward ?? 0;
}

// ---- 市政小幫手的建議（2026-12-22，worker/src/civicAdvice.ts）：打字問一則市政問題有什麼建議，文字回答，大家評分，管理員決定 ----
export interface CivicAdviceItem {
  title: string;
  detail: string;
  /** 能在 3D 街道上蓋出來看的（可以接著請小幫手蓋提案） */
  build: boolean;
}
export interface CivicAdvice {
  id: number;
  issue: number;
  question: string;
  /** think：他還在想 */
  status: 'think' | 'done';
  items: CivicAdviceItem[];
  note: string;
  public: boolean;
  decision: 'adopted' | 'rejected' | null;
  stars: number;
  votes: number;
  myStars?: number;
  /** 自己問的（管理員：管理員問的） */
  mine?: true;
  /** 只有管理員：別人用順幣問的、花了多少美元 */
  asked?: true;
  usd?: number;
  at: number;
}
/** 問一次幾枚順幣、採用給幾枚（跟伺服器的 ADVICE_COINS、ADOPT_COINS 一樣） */
export const ADVICE_COINS = 1;
export const ADOPT_COINS = 100;
/** 一般人每個市政提案可以請小幫手改幾次（worker/src/civicProposals.ts PROPOSAL_EDITS，2026-12-22 使用者說一週一次、2 次修改） */
export const PROPOSAL_EDITS = 2;
/** 一則市政問題的建議（新的在前）：管理員全部都有，其他人是公開的和自己問的 */
export async function fetchCivicAdvice(issue: number, token?: string): Promise<CivicAdvice[]> {
  const all = token ? await adminJson<{ advice: CivicAdvice[] }>(token, `/api/admin/civic-advice?issue=${issue}`).catch(() => null) : null;
  if (all) return all.advice ?? [];
  const r = await deviceJson<{ advice?: CivicAdvice[] }>(`/api/civic-advice?issue=${issue}`);
  return r.ok ? (r.data.advice ?? []) : [];
}
/** 問市政小幫手（管理員不用順幣）：等他回答完（大約半分鐘），失敗丟出伺服器說的原因 */
export async function askCivicAdvice(issue: number, question: string, token?: string): Promise<CivicAdvice> {
  if (token) return (await adminJson<{ advice: CivicAdvice }>(token, '/api/admin/civic-advice', { method: 'POST', body: JSON.stringify({ issue, question }) })).advice;
  const r = await deviceJson<{ advice: CivicAdvice }>('/api/civic-advice', 'POST', { issue, question });
  if (!r.ok) throw new Error(r.message);
  return r.data.advice;
}
export async function rateCivicAdvice(id: number, stars: number): Promise<CivicAdvice> {
  const r = await deviceJson<{ advice: CivicAdvice }>(`/api/civic-advice/${id}/rate`, 'POST', { stars });
  if (!r.ok) throw new Error(r.message);
  return r.data.advice;
}
/** 管理員決定採不採用；回傳這次給了問的人幾枚順幣 */
export async function decideCivicAdvice(token: string, id: number, decision: 'adopted' | 'rejected' | null): Promise<number> {
  return (await adminJson<{ ok: true; reward?: number }>(token, `/api/admin/civic-advice/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) })).reward ?? 0;
}
export async function removeCivicAdvice(token: string, id: number): Promise<void> {
  await adminJson<{ ok: true }>(token, `/api/admin/civic-advice/${id}`, { method: 'DELETE' });
}

// ---- 收集卡（尋找小法）：一樣用裝置代碼認人，不用登入 ----
export interface CardClaim {
  card: string;
  /** 在公園哪裡找到的（碑林、翠湖…）；肉乾卡是「回報」 */
  place: string;
  /** 拿到的時間（秒） */
  at: number;
  /** 第幾位拿到這張卡 */
  serial: number;
}

/** 拿一張卡（拿過的回傳原本那張，fresh = false） */
export function claimCard(card: string, place: string): Promise<Result<{ claim: CardClaim; fresh: boolean }>> {
  return deviceJson('/api/cards/claim', 'POST', { card, place });
}

/** 這個瀏覽器拿到的卡 */
/** 道具有幾個（還沒用掉的） */
export interface ItemCount {
  item: string;
  count: number;
}

/** picks：回報滿 5 則還沒選的獎勵有幾份（肉乾或順幣） */
export function fetchMyCards(): Promise<Result<{ cards: CardClaim[]; items?: ItemCount[]; picks?: number }>> {
  return deviceJson('/api/cards/mine');
}

/** 選一份獎勵（最早的那份）：jerky 一包肉乾、coin 一枚順幣；回傳這台現在的道具、還有幾份沒選 */
export function pickReward(item: string): Promise<Result<{ item: string; items: ItemCount[]; picks: number }>> {
  return deviceJson('/api/cards/pick', 'POST', { item });
}

/** 瞬間移動（v1.816）：花 cost 枚順幣（畫面上寫的價錢，跟伺服器的不一樣就不扣），回傳去哪裡、這台現在的道具（換到哪一顆是瀏覽器自己記的） */
export function spendTeleport(to: 'woof' | 'earth' | 'kepler22b', cost: number): Promise<Result<{ to: string; items: ItemCount[] }>> {
  return deviceJson('/api/cards/teleport', 'POST', { to, cost });
}

/** 地球的 3D 在馬路邊叫車（2026-12-22）：花一枚順幣，回傳這台現在的道具 */
export function spendTaxi(): Promise<Result<{ items: ItemCount[] }>> {
  return deviceJson('/api/cards/taxi', 'POST', {});
}

/** 餵小法一根雞肉乾（2026-12-17；2026-12-18 起一次一根），回傳這台現在的道具 */
export function feedDog(): Promise<Result<{ items: ItemCount[] }>> {
  return deviceJson('/api/cards/feed', 'POST', {});
}

/** 帶小法出門一次（2026-12-29）：記一次，滿 need 次拿到牽繩和 No.006 卡（reward：這次新拿到的） */
export function walkDog(): Promise<Result<{ walks: number; need: number; reward: { card?: CardClaim; items: ItemCount[] } }>> {
  return deviceJson('/api/cards/walk', 'POST', {});
}

/** 用順幣買道具（2026-12-17；目前只有 jerky，一包雞肉乾 5 枚），回傳這台現在的道具 */
export function buyItem(item: 'jerky'): Promise<Result<{ item: string; items: ItemCount[] }>> {
  return deviceJson('/api/cards/buy', 'POST', { item });
}

/** 引繼碼（換裝置）：舊裝置產生，24 小時內在新裝置輸入（卡、道具、漂流瓶收藏一起搬） */
export function makeTransferCode(): Promise<Result<{ code: string; expiresAt: number }>> {
  return deviceJson('/api/cards/transfer', 'POST', {});
}

/** 新裝置輸入引繼碼：舊裝置的卡、道具、漂流瓶收藏搬過來，回傳這台現在的卡、道具、收藏了幾封 */
export function redeemTransferCode(code: string): Promise<Result<{ cards: CardClaim[]; items?: ItemCount[]; picks?: number; moved: number; letters?: number }>> {
  return deviceJson('/api/cards/redeem', 'POST', { code });
}

// ---- 帳號（passkey）----
export interface AccountInfo {
  name: string;
  /** 自己設的暱稱（沒設是 null） */
  nickname: string | null;
  createdAt: number;
  passkeys: Array<{ id: string; label: string; createdAt: number; lastUsedAt: number | null; synced: boolean }>;
  /** id：要單獨登出哪一台時送的代號 */
  devices: Array<{ id: string; label: string; createdAt: number; lastUsedAt: number; current: boolean }>;
}
/** passkey 的設定（給 @simplewebauthn/browser）和這一輪的代號 */
export interface PasskeyFlow<O> {
  flow: string;
  options: O;
}
export const fetchAccount = (): Promise<Result<{ account: AccountInfo | null }>> => deviceJson('/api/account');
export const accountRegisterOptions = <O>(): Promise<Result<PasskeyFlow<O>>> => deviceJson('/api/account/register/options', 'POST', {});
export const accountRegisterVerify = (flow: string, response: unknown): Promise<Result<{ token?: string; account: AccountInfo | null }>> =>
  deviceJson('/api/account/register/verify', 'POST', { flow, response });
export const accountLoginOptions = <O>(): Promise<Result<PasskeyFlow<O>>> => deviceJson('/api/account/login/options', 'POST', {});
export const accountLoginVerify = (flow: string, response: unknown): Promise<Result<{ token: string; account: AccountInfo | null }>> =>
  deviceJson('/api/account/login/verify', 'POST', { flow, response });
export const accountSetNickname = (nickname: string): Promise<Result<{ account: AccountInfo | null }>> => deviceJson('/api/account/nickname', 'POST', { nickname });
export const accountLogout = (others = false): Promise<Result<{ account: AccountInfo | null }>> => deviceJson('/api/account/logout', 'POST', others ? { others: true } : {});
/** 只登出其中一台（不是這台） */
export const accountLogoutDevice = (device: string): Promise<Result<{ account: AccountInfo | null }>> => deviceJson('/api/account/logout', 'POST', { device });
export const accountDeletePasskey = (id: string): Promise<Result<{ account: AccountInfo | null }>> => deviceJson(`/api/account/passkeys/${encodeURIComponent(id)}`, 'DELETE');
export const accountDelete = (flow: string, response: unknown): Promise<Result<{ passkeys: string[]; rpID: string }>> => deviceJson('/api/account/delete', 'POST', { flow, response });

// ---- 許願（投順幣送想法，管理者審核，通過才做；一樣用裝置代碼認人）----
export type WishStatus = 'pending' | 'approved' | 'building' | 'live' | 'rejected' | 'dropped' | 'withdrawn';
export interface WishTweak {
  id: number;
  body: string;
  status: WishStatus;
  /** 投了幾枚順幣（免費的調整是 0） */
  cost: number;
  /** 管理者的回覆（不通過的原因、上線在哪裡看） */
  reply: string | null;
  /** 最新的進度看過了沒 */
  seen: boolean;
  createdAt: number;
  updatedAt: number;
}
export interface Wish extends WishTweak {
  nickname: string | null;
  links: string[];
  /** 免費調整還剩幾次、下一次調整要幾枚順幣、有沒有調整還在處理 */
  freeLeft: number;
  tweakCost: number;
  tweaking: boolean;
  tweaks: WishTweak[];
}
export interface MyWishes {
  wishes: Wish[];
  /** 有新進度還沒看的幾筆（道具按鈕的小紅點） */
  unseen?: number;
  /** 現在有幾枚順幣（暫扣的不算） */
  coins: number;
}

export const fetchMyWishes = (): Promise<Result<MyWishes>> => deviceJson<MyWishes>('/api/wishes/mine');
export const sendWish = (w: { body: string; nickname: string; links: string; agree: boolean }): Promise<Result<MyWishes & { id: number }>> => deviceJson('/api/wishes', 'POST', w);
export const sendTweak = (id: number, body: string): Promise<Result<MyWishes & { id: number }>> => deviceJson(`/api/wishes/${id}/tweak`, 'POST', { body });
export const withdrawWish = (id: number): Promise<Result<MyWishes>> => deviceJson(`/api/wishes/${id}/withdraw`, 'POST', {});
export const markWishesSeen = (): Promise<Result<{ unseen: 0 }>> => deviceJson('/api/wishes/seen', 'POST', {});
