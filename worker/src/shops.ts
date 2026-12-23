/**
 * 美食品味手動新增店家（2026-11-30 使用者說「美食品味 新增手動輸入 類型 名稱 地點 營業時間 ig/fb/threads連結」，之後加了關鍵字）：
 * 不用貼文、不經過 AI 判讀，填的就是放上雷達的。使用者選的：任何人都能新增、直接上雷達；只有名稱、地點必填；
 * 跟台派雷達的店家一樣一直顯示（STORE_DAYS），照營業時間標營業中。
 *
 * 新增的人算這家店的回報人（submissions 記裝置）：「我的回報」看得到、可以刪，類型、營業時間、位置可以直接改。
 * 貼文 id 是 shop-<亂數>、source shop、原文連結是填的 Instagram／Facebook／Threads（沒填是 null）。
 * 沒有原貼文可以重讀，排程不會下架；不對的靠回報問題、管理者下架。手動新增的不給順幣（不是判讀確認過的回報）
 *
 * 景點雷達也可以手動新增一個景點（2026-12-23 使用者說的）：一樣的欄位、一樣的規則，多收在雷達上點好的位置（lat、lng，有的話不用查地點）
 */
import { loadCustomTypes } from './customTypes';
import type { Env } from './env';
import { findSameStore, insertPlanned, locateOrCity, storePost } from './events';
import { cleanTags, storeAbroad } from './extract';
import { foodShopTypes } from './food';
import { countryOfPlace } from './geocode';
import { formatHours, HOURS_TEXT_MAX, parseHours } from './hours';
import { sightTypes } from './sights';
import { checkSubmitLimits, ReportError } from './reports';
import { isStoreTypeOf } from './stores';
import { STORE_DAYS, storeExtra } from './taipai';

export const SHOP_NAME_MAX = 40;
export const SHOP_PLACE_MAX = 100;
const LINK_MAX = 300;
/** 定位最多等多久 */
const LOCATE_MS = 12_000;

/** 收的連結：Instagram、Facebook、Threads（網站名稱，卡片上寫「在 Instagram 查看」） */
const LINK_SITES: Array<[RegExp, string]> = [
  [/^(?:www\.|m\.)?instagram\.com$|^instagr\.am$/, 'Instagram'],
  [/^(?:www\.|m\.|web\.|mbasic\.)?facebook\.com$|^fb\.(?:com|me|watch)$/, 'Facebook'],
  [/^(?:www\.)?threads\.(?:net|com)$/, 'Threads'],
];
/** 分享連結常帶的追蹤參數：拿掉（Facebook 的 profile.php?id= 要留） */
const TRACKING_PARAM = /^(?:igsh|igshid|utm_\w+|mibextid|fbclid|xmt|slof|rdid|share_url|sfnsn|ref|__\w+)$/i;

/** 連結的網站名稱；不是 Instagram、Facebook、Threads 是 null */
export function shopLinkSite(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return LINK_SITES.find(([re]) => re.test(host))?.[1] ?? null;
  } catch {
    return null;
  }
}

/** 整理連結：沒寫 https:// 補上、拿掉追蹤參數和 #；空的是 null，不是 IG／FB／Threads 的丟錯 */
export function cleanShopLink(v: unknown): string | null {
  const raw = typeof v === 'string' ? v.trim() : '';
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new ReportError(400, '連結看不懂，請貼 Instagram、Facebook 或 Threads 的網址');
  }
  if (!shopLinkSite(u.toString())) throw new ReportError(400, '連結只收 Instagram、Facebook 或 Threads 的網址');
  u.protocol = 'https:';
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAM.test(k)) u.searchParams.delete(k);
  const out = u.toString();
  if (out.length > LINK_MAX) throw new ReportError(400, '連結太長了，請貼店家的頁面或貼文網址');
  return out;
}

/** 一行文字：去掉頭尾、連續空白，最多 max 字 */
const line = (v: unknown, max: number): string => [...(typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')].slice(0, max).join('');

export interface ShopBody {
  type?: unknown;
  name?: unknown;
  place?: unknown;
  hours?: unknown;
  link?: unknown;
  tags?: unknown;
  /** 景點雷達：在雷達上點好、從搜尋結果選的位置 */
  lat?: unknown;
  lng?: unknown;
}
/** 可以手動新增的雷達 */
export type ManualModule = 'food' | 'sights';

/** 檢查好的欄位（還沒定位） */
export interface ShopInput {
  type: string;
  name: string;
  place: string;
  /** 整理好的營業時間（formatHours）；沒寫是 null */
  hours: string | null;
  link: string | null;
  /** 關鍵字（2026-11-30 使用者說 hashtag 手動加入）：清過、不重複，最多 MAX_TAGS 個 */
  tags: string[];
  /** 選好的位置（景點雷達）；沒有就照地點去查 */
  at?: { lat: number; lng: number } | null;
}

const typesOf = (module: ManualModule): Record<string, string> => (module === 'sights' ? sightTypes() : foodShopTypes());

/** 檢查、整理填的欄位：名稱、地點必填（景點選好位置的可以不寫地點）；營業時間寫了要讀得懂；類型沒選是「其他」 */
export async function readShopInput(env: Env, body: unknown, module: ManualModule = 'food'): Promise<ShopInput> {
  const b = (body ?? {}) as ShopBody;
  const sight = module === 'sights';
  const nameWord = sight ? '景點名稱' : '店名';
  const name = line(b.name, SHOP_NAME_MAX + 1);
  if (!name) throw new ReportError(400, `請寫${nameWord}`);
  if ([...name].length > SHOP_NAME_MAX) throw new ReportError(400, `${nameWord}最多 ${SHOP_NAME_MAX} 個字`);
  const ok = typeof b.lat === 'number' && typeof b.lng === 'number' && Math.abs(b.lat) <= 85 && Math.abs(b.lng) <= 180;
  const at = sight && ok ? { lat: Math.round((b.lat as number) * 1e6) / 1e6, lng: Math.round((b.lng as number) * 1e6) / 1e6 } : null;
  let place = line(b.place, SHOP_PLACE_MAX + 1);
  if (!place && at) place = name;
  if (!at && [...place].length < 2) throw new ReportError(400, sight ? '請寫地點，或在雷達上點位置' : '請寫地點（地址，或店名加路名）');
  if ([...place].length > SHOP_PLACE_MAX) throw new ReportError(400, `地點最多 ${SHOP_PLACE_MAX} 個字`);
  let type = typeof b.type === 'string' && b.type ? b.type : 'other';
  // 管理者剛新增的類型：這個 isolate 可能還沒讀到
  if (!isStoreTypeOf(module, type)) await loadCustomTypes(env, true);
  if (!isStoreTypeOf(module, type)) throw new ReportError(400, `類型要是 ${Object.values(typesOf(module)).join('、')} 其中一個`);
  const rawHours = typeof b.hours === 'string' ? b.hours.trim() : '';
  if ([...rawHours].length > HOURS_TEXT_MAX) throw new ReportError(400, `${sight ? '開放' : '營業'}時間最多 ${HOURS_TEXT_MAX} 個字`);
  let hours: string | null = null;
  if (rawHours) {
    const open = parseHours(rawHours);
    if (!open) throw new ReportError(400, '看不懂這個時間，可以寫成「週二至週日 11:00–20:00，週一公休」，或直接貼 Google 地圖的營業時間；不知道可以不寫');
    hours = formatHours(open);
  }
  return { type, name, place, hours, link: cleanShopLink(b.link), tags: cleanTags(Array.isArray(b.tags) ? b.tags : []), ...(at ? { at } : {}) };
}

/** 貼文內容（卡片不顯示，管理頁、搜尋看得到）：填了什麼 */
export function shopPostText(s: ShopInput, module: ManualModule = 'food'): string {
  const label = typesOf(module)[s.type] ?? '其他';
  return [`${s.name}（${label}）`, `地點：${s.place}`, `營業時間：${s.hours ?? '沒寫'}`, ...(s.tags.length ? [`關鍵字：${s.tags.map((t) => `#${t}`).join(' ')}`] : []), ...(s.link ? [`連結：${s.link}`] : []), '（網友在美食雷達手動新增）'].join('\n');
}

/** 手動填的地點在哪一國、當地時區：完整地址照 storeAbroad；「泰國 清邁」這種寫法看開頭的國名（2026-12-23） */
export function abroadOf(place: string, loc: { country?: string | null; region?: string | null } = {}): { country: string | null; tz: string | null } {
  return storeAbroad({ ...loc, country: loc.country ?? countryOfPlace(place.split(/[\s,，]/)[0]) }, place);
}

const randomId = (): string => {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return [...b].map((x) => (x % 36).toString(36)).join('');
};

/**
 * 手動新增一家店：檢查欄位、定位（地點查不到再用「店名 地點」查；只查到縣市的放在縣市中心、標約略位置）、
 * 雷達上附近已經有同名的店就不放（回 409 和那一家），放上雷達、記成這個裝置回報的。module：美食雷達的店家、景點雷達的景點
 */
export async function addFoodShop(env: Env, body: unknown, ip: string, device: string | null, admin: boolean, now: number, module: ManualModule = 'food'): Promise<{ ok: true; eventId: number; postId: string; title: string; hours: string | null; approxArea: string | null }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const s = await readShopInput(env, body, module);
  await checkSubmitLimits(env, ip, now, device, admin);
  const deadline = Date.now() + LOCATE_MS;
  let loc: { point: { lat: number; lng: number } | null; approxArea: string | null; country?: string | null; region?: string | null } = s.at ? { point: s.at, approxArea: null } : await locateOrCity(env, s.place, s.place, s.place, deadline);
  if (!loc.point || loc.approxArea) {
    const byName = await locateOrCity(env, `${s.name} ${s.place}`, s.place, s.place, deadline);
    if (byName.point && (!byName.approxArea || !loc.point)) loc = byName;
  }
  if (!loc.point) throw new ReportError(400, '查不到這個地點，請寫完整一點的地址，例如「台北市大安區復興南路一段 1 號」，或名稱加路名');
  const postId = `shop-${randomId()}`;
  if (!loc.approxArea) {
    const dup = await findSameStore(env, s.name, loc.point.lat, loc.point.lng, postId, module);
    if (dup !== null) throw new ReportError(409, `雷達上附近已經有「${s.name}」了`);
  }
  await storePost(env, { id: postId, username: null, text: shopPostText(s, module), permalink: s.link, posted_at: now, keyword: null, source: 'shop', module }, now);
  // 標成判讀過、確認過：排程不會拿去給 AI 判讀，「我的回報」列得出來
  await env.DB.batch([
    env.DB.prepare("UPDATE posts SET processed_at = ?, checked_at = ?, confirm_state = 'confirmed' WHERE id = ?").bind(now, now, postId),
    env.DB.prepare('INSERT INTO submissions (post_id, ip_hash, device, created_at) VALUES (?, ?, ?, ?)').bind(postId, ip, device, now),
  ]);
  const r = await insertPlanned(
    env,
    postId,
    {
      kind: 'store',
      title: s.name,
      item: null,
      start_at: now,
      end_at: now + STORE_DAYS * 86400,
      place_text: s.place,
      place_query: s.place,
      lat: loc.point.lat,
      lng: loc.point.lng,
      confidence: 1,
      all_day: false,
      spot: false,
      approx_area: loc.approxArea,
      end_open: true,
      until_open: false,
      weekdays: null,
      ...(module === 'sights' ? abroadOf(s.place, loc) : storeAbroad(loc, s.place)),
      extra: JSON.stringify({ ...storeExtra(s.type, s.hours, typesOf(module)), ...(s.tags.length ? { tags: s.tags } : {}) }),
    },
    now,
  );
  if (!r.event) {
    // 剛好同時有人新增同一家：這則不留
    await env.DB.batch([env.DB.prepare('DELETE FROM submissions WHERE post_id = ?').bind(postId), env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postId)]);
    throw new ReportError(409, `雷達上附近已經有「${s.name}」了`);
  }
  return { ok: true, eventId: r.event.id, postId, title: s.name, hours: s.hours, approxArea: loc.approxArea };
}
