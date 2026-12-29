/**
 * 景點雷達自己排的規劃（2026-12-23 使用者說景點雷達新增手動增加、想手動新增清邁的活動規劃，可以決定要不要公開）：
 * 這裡是不碰畫面的部分（型別、每天的顏色、排順序、草稿）；編輯、檢視畫面在 plan-sheet.ts，伺服器在 worker/src/plans.ts
 */
import { haversineKm, type LatLng } from './geo';

/** 跟伺服器一樣的上限（worker/src/plans.ts） */
export const PLAN_DAYS_MAX = 7;
export const PLAN_DAY_STOPS = 10;
export const STOP_PHOTOS_MAX = 3;
export const PLAN_NOTE_MAX = 500;
export const DAY_NOTE_MAX = 300;
export const TODOS_MAX = 30;
export const TODO_MAX = 80;
export const GIFTS_MAX = 30;
export const GIFT_MAX = 60;
export const GIFT_PLACE_MAX = 100;
export const GIFT_NOTE_MAX = 200;

export interface PlanStop {
  id: string;
  /** 第幾天（1 開始） */
  day: number;
  name: string;
  type: string;
  lat: number;
  lng: number;
  place: string;
  /** 幾點到「HH:MM」 */
  time: string | null;
  /** 停留幾分鐘 */
  stay: number | null;
  what: string | null;
  note: string | null;
  /** 從同一天的上一站怎麼來：手動選的；null 是沒選過（走路 15 分鐘以內走路，不然搭車，legs.ts legBy） */
  by: 'car' | 'walk' | null;
  /** 照片的代碼（api.ts planPhotoUrl） */
  photos: string[];
}
/** 待辦清單的一件（預訂、填入境卡…；2026-12-24 使用者說四個功能都做） */
export interface PlanTodo {
  id: string;
  text: string;
  /** 什麼時候要做 YYYY-MM-DD；沒寫是 null */
  due: string | null;
  done: boolean;
}
/** 伴手禮清單的一樣（2026-12-29 使用者說「幫我新增一個伴手禮的清單」） */
export interface PlanGift {
  id: string;
  text: string;
  /** 去哪買 */
  place: string | null;
  /** 多少錢、營業時間、貼文連結… */
  note: string | null;
  /** 買了 */
  done: boolean;
}
export interface PlanBody {
  title: string;
  days: number;
  /** 出發日期 YYYY-MM-DD；沒定是 null */
  startDate: string | null;
  /** 整個行程的備註；以前存的草稿沒有 */
  note?: string | null;
  /** 每一天的備註（第 1 天在最前面）；以前存的草稿沒有 */
  dayNotes?: Array<string | null>;
  /** 待辦清單（公開的不顯示）；以前存的草稿沒有：不送，伺服器留著原本的 */
  todos?: PlanTodo[];
  /** 伴手禮清單（公開的不顯示）；跟待辦一樣，沒有就不送 */
  gifts?: PlanGift[];
  public: boolean;
  stops: PlanStop[];
}
/** 照片來源（開放授權的才有）：作者、授權，原本的頁面 */
export interface PhotoCredit {
  text: string;
  url: string;
}
export interface Plan extends PlanBody {
  credits?: Record<string, PhotoCredit>;
  id: string;
  postId: string | null;
  mine: boolean;
  updatedAt: number;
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

/** 停留多久可以選的（分鐘） */
export const STAY_MINS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];
/** 「45 分」「1 小時」「1 小時 30 分」 */
export const spanText = (min: number): string => (min < 60 ? `${min} 分` : `${Math.floor(min / 60)} 小時${min % 60 ? ` ${min % 60} 分` : ''}`);

/** 每一天的顏色（線、編號）：深色、淺色的雷達上都看得清楚，前三天差最多 */
const DAY_COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#e03131', '#0c8599', '#9c6b1c'];
/** 在地圖上點路線要切到哪一天（2026-12-25）：hits 是點到的幾天、近的在前面，cur 是正在看的（0 是全部）。好幾天的路線疊在一起，再點一次換下一天；只點到正在看的那天是 null */
export function dayTapped(hits: number[], cur: number): number | null {
  if (!hits.includes(cur)) return hits[0] ?? null;
  const rest = hits.filter((d) => d !== cur).sort((a, b) => a - b);
  return rest.find((d) => d > cur) ?? rest[0] ?? null;
}
export const dayColor = (day: number): string => DAY_COLORS[(day - 1) % DAY_COLORS.length];

/** 雷達上的編號：好幾天的寫「2-1」（第 2 天第 1 站），只有一天的寫「1」；顏色之外也用字分得出是哪一天 */
export const dayMark = (day: number, i: number, days: number): string => (days > 1 ? `${day}-${i}` : String(i));

export const stopsOfDay = (stops: PlanStop[], day: number): PlanStop[] => stops.filter((s) => s.day === day);

/** 照第幾天排好（同一天照原本的順序）；以前存的草稿沒有 by、photos、stay，補上 */
export const sorted = (stops: PlanStop[]): PlanStop[] => stops.map((s) => ({ ...s, by: s.by ?? null, photos: s.photos ?? [], stay: s.stay ?? null })).sort((a, b) => a.day - b.day);

/** 往上、往下移一格：到那天的頭尾再移就換到前一天的最後、後一天的最前面（那天滿了就不動） */
export function moveStop(stops: PlanStop[], id: string, dir: -1 | 1, days: number): PlanStop[] {
  const s = stops.find((x) => x.id === id);
  if (!s) return stops;
  const list = stopsOfDay(stops, s.day);
  const at = list.indexOf(s);
  const to = at + dir;
  if (to >= 0 && to < list.length) {
    const other = list[to];
    return stops.map((x) => (x === s ? other : x === other ? s : x));
  }
  const day = s.day + dir;
  if (day < 1 || day > days || stopsOfDay(stops, day).length >= PLAN_DAY_STOPS) return stops;
  return toDay(stops, id, day, dir === 1 ? 'first' : 'last');
}
/** 移到別天（預設接在那天最後） */
export function toDay(stops: PlanStop[], id: string, day: number, at: 'first' | 'last' = 'last'): PlanStop[] {
  const s = stops.find((x) => x.id === id);
  if (!s) return stops;
  const rest = stops.filter((x) => x !== s);
  const moved = { ...s, day };
  return sorted(at === 'first' ? [moved, ...rest] : [...rest, moved]);
}
/** 天數改少：後面幾天的併到最後一天；併起來超過一天的上限就不能改（null） */
export function setDays(stops: PlanStop[], days: number): PlanStop[] | null {
  const out = stops.map((s) => (s.day > days ? { ...s, day: days } : s));
  return stopsOfDay(out, days).length > PLAN_DAY_STOPS ? null : out;
}

/** 天數改少：後面幾天的備註接到最後一天的下面；太長是 null（跟站一樣不能改） */
export function mergeDayNotes(notes: Array<string | null> | undefined, days: number): Array<string | null> | null {
  const list = notes ?? [];
  if (list.length <= days) return list;
  const last = list.slice(days - 1).filter((n) => n?.trim()).join('\n');
  return [...last].length > DAY_NOTE_MAX ? null : [...list.slice(0, days - 1), last || null];
}

// ---- 住宿：每天從飯店出發、回飯店（2026-12-24） ----

export interface Hotel extends LatLng {
  name: string;
  place: string;
}
/** 名稱一樣，或位置幾乎一樣（同一間在雷達上點了兩次） */
const HOTEL_KM = 0.03;
export const HOTEL_BACK = '回飯店';
export const HOTEL_OUT = '從飯店出發';
const sameHotel = (s: PlanStop, h: Hotel): boolean => s.type === 'hotel' && (s.name === h.name || haversineKm(s, h) < HOTEL_KM);
/** 規劃裡已經有的飯店（同一間只列一次） */
export function hotelsIn(stops: PlanStop[]): Hotel[] {
  const out: Hotel[] = [];
  for (const s of stops) if (s.type === 'hotel' && s.name && !out.some((h) => sameHotel(s, h))) out.push({ name: s.name, place: s.place, lat: s.lat, lng: s.lng });
  return out;
}
/**
 * 第 from～to 晚住這間：那天最後一站是它、隔天第一站也是它。已經是的不動；原本住別間的換成這間（時間、寫的字、照片留著）。
 * full 是滿 10 站加不進去的那幾天
 */
export function setHotel(stops: PlanStop[], h: Hotel, from: number, to: number, days: number): { stops: PlanStop[]; changed: number; full: number[] } {
  const byDay = Array.from({ length: days }, (_, i) => stopsOfDay(stops, i + 1));
  const full = new Set<number>();
  let changed = 0;
  const add = (day: number, end: 'first' | 'last'): void => {
    const list = byDay[day - 1];
    if (list.length >= PLAN_DAY_STOPS) {
      full.add(day);
      return;
    }
    const s: PlanStop = { id: newStopId(), day, name: h.name, type: 'hotel', lat: h.lat, lng: h.lng, place: h.place, time: null, stay: null, what: end === 'first' ? HOTEL_OUT : HOTEL_BACK, note: null, by: null, photos: [] };
    if (end === 'first') list.unshift(s);
    else list.push(s);
    changed++;
  };
  /** 那天從第 i 站開始，跟 old 同一間的都換成這間 */
  const swap = (day: number, i: number, end: number, old: PlanStop): void => {
    const was: Hotel = { name: old.name, place: old.place, lat: old.lat, lng: old.lng };
    byDay[day - 1] = byDay[day - 1].map((s, k) => {
      if (k < i || k > end || !sameHotel(s, was)) return s;
      changed++;
      return { ...s, name: h.name, place: h.place, lat: h.lat, lng: h.lng };
    });
  };
  const last = Math.min(to, days - 1);
  for (let n = from; n <= last; n++) {
    // 晚上回來。早上也是從這間出發的那天要有兩站（出發、回來）
    const list = byDay[n - 1];
    const end = list[list.length - 1];
    const out = n > from ? 1 : 0;
    if (!end || end.type !== 'hotel' || list.length <= out) add(n, 'last');
    else if (!sameHotel(end, h)) swap(n, n > 1 && list.length > 1 ? 1 : 0, list.length - 1, end);
    // 隔天早上出發
    const next = byDay[n][0];
    if (next?.type !== 'hotel') add(n + 1, 'first');
    else if (!sameHotel(next, h)) swap(n + 1, 0, 0, next);
  }
  return { stops: byDay.flat(), changed, full: [...full] };
}
/** 新的一站接在那天最後；那天最後是「回飯店」的放在它前面 */
export function addStop(stops: PlanStop[], s: PlanStop): PlanStop[] {
  const list = stopsOfDay(stops, s.day);
  const last = list[list.length - 1];
  if (s.type === 'hotel' || list.length < 2 || last.type !== 'hotel' || !(last.what?.includes('回') || sameHotel(list[0], last))) return sorted([...stops, s]);
  return sorted(stops.flatMap((x) => (x === last ? [s, x] : [x])));
}

/** 裝置的今天（在清邁就是清邁的日期）YYYY-MM-DD */
export const localDate = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const dayNo = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
/** 今天是第幾天；沒寫出發日期、還沒出發、已經結束是 null */
export function todayOf(p: Pick<PlanBody, 'startDate' | 'days'>, now: Date): number | null {
  if (!p.startDate) return null;
  const d = dayNo(localDate(now)) - dayNo(p.startDate) + 1;
  return d >= 1 && d <= p.days ? d : null;
}
/** 待辦的日期：「12/31（週四）」，今天的、過了的另外說；沒寫日期是空字串 */
export function dueText(due: string | null, now: Date): { text: string; late: boolean } {
  if (!due) return { text: '', late: false };
  const left = dayNo(due) - dayNo(localDate(now));
  return { text: `${dateOfDay(due, 1)}${left === 0 ? '・今天' : left < 0 ? '・過了' : ''}`, late: left <= 0 };
}
/** 第幾天是幾月幾號「1/15（週五）」；沒寫出發日期是空字串 */
export function dateOfDay(startDate: string | null, day: number): string {
  if (!startDate) return '';
  const at = new Date((dayNo(startDate) + day - 1) * 86_400_000);
  return `${at.getUTCMonth() + 1}/${at.getUTCDate()}（週${'日一二三四五六'[at.getUTCDay()]}）`;
}

/** 搜尋結果的種類（find.ts、worker geo-search.ts 的中文） → 景點類型；猜不出來是其他 */
const KIND_TYPE: Record<string, string> = {
  寺廟: 'temple',
  宗教: 'temple',
  古蹟: 'history',
  公園: 'park',
  遊樂園: 'park',
  動物園: 'park',
  文化: 'museum',
  博物館: 'museum',
  美術館: 'museum',
  展演: 'museum',
  山: 'nature',
  海灘: 'nature',
  湖: 'nature',
  河: 'nature',
  市場: 'street',
  車站: 'rail',
  餐廳: 'eat',
  酒吧: 'eat',
  咖啡店: 'cafe',
  旅館: 'hotel',
  民宿: 'hotel',
  機場: 'airport',
};
export function typeOfKind(kind: string, name = ''): string {
  // 名稱有夜市的飯店（Night Bazaar Inn）還是飯店
  if (KIND_TYPE[kind] === 'hotel') return 'hotel';
  if (/夜市|市集|老街|walking street|night (?:market|bazaar)/i.test(name)) return 'street';
  if (KIND_TYPE[kind]) return KIND_TYPE[kind];
  // 自己打的、種類分不出來的照名稱
  return kind !== '路' && /飯店|酒店|旅館|旅店|民宿|青旅|hotel|hometel|hostel|resort|guest ?house/i.test(name) ? 'hotel' : 'other';
}

export const newStopId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map((x) => (x % 36).toString(36)).join('');
};

export const emptyPlan = (): PlanBody => ({ title: '', days: 1, startDate: null, note: null, dayNotes: [], todos: [], gifts: [], public: false, stops: [] });

/** 還沒存的規劃（只留在這個瀏覽器）：base 是在改哪一個（新的是 null） */
/** 照片來源放在 <img> 上，放大時顯示（main.ts showPhotosOf） */
export function creditAttrs(c: PhotoCredit | undefined): string {
  if (!c) return '';
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return ` data-credit="${esc(c.text)}" data-credit-url="${esc(c.url)}"`;
}

export interface PlanDraft {
  base: string | null;
  /** 開始改的時候，存好的那份是什麼時候存的（updatedAt）：存檔前看有沒有在別的地方改過 */
  rev?: number;
  plan: PlanBody;
}
const LS_DRAFT = 'dr.planDraft';
export function readDraft(): PlanDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(LS_DRAFT) ?? 'null') as PlanDraft | null;
    return d && typeof d === 'object' && d.plan && Array.isArray(d.plan.stops) ? d : null;
  } catch {
    return null;
  }
}
export function writeDraft(d: PlanDraft | null): void {
  try {
    if (d) localStorage.setItem(LS_DRAFT, JSON.stringify(d));
    else localStorage.removeItem(LS_DRAFT);
  } catch {
    /* 存不了就算了 */
  }
}
/** 空白的（沒寫名稱、沒有站）不用留 */
export const draftWorth = (p: PlanBody): boolean => p.title.trim() !== '' || !!p.note?.trim() || !!p.dayNotes?.some((n) => n?.trim()) || !!p.todos?.some((t) => t.text.trim()) || !!p.gifts?.some((g) => g.text.trim() || g.place?.trim()) || p.stops.length > 0;

/** 匯出的檔名：不能用的字換掉 */
export const planFile = (title: string, ext: 'pdf' | 'txt'): string => `${title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 60) || '行程'}.${ext}`;

/** 每一站的 Google 地圖連結（2026-12-25 使用者說的）：用座標，開的就是雷達上標的那一點（用名稱找會開到同名的，「A -> B」這種也找不到） */
/** 伴手禮寫的字裡有沒有 Threads 貼文連結（貼了 AI 會讀，giftPost.ts） */
export const threadsLink = (s: string): string | null => /https?:\/\/(?:www\.)?threads\.(?:com|net)\/(?:share|t|@[\w.]{1,30}\/post)\/[\w-]{6,}[^\s<>"（）]*/i.exec(s)?.[0] ?? null;
/** 一樣伴手禮的貼文連結移到備註最後；item 是 AI 讀出來的：只補空白的，備註接在自己寫的後面，連結換成完整的 */
export function giftWithPost(g: PlanGift, link: string, item?: Omit<PlanGift, 'id' | 'done'>, full = link): PlanGift {
  const own = (s: string | null | undefined): string => (s ?? '').replace(link, ' ').replace(/\s+/g, ' ').trim();
  const mine = own(g.note);
  const place = own(g.place);
  // 自己寫了去哪買、貼文寫得更清楚的（「清邁機場」→「國內線一樓」）：寫在備註
  const where = place && item?.place && !place.includes(item.place) ? `貼文寫在${item.place}` : '';
  const more = [where, item?.note].filter((x) => x && !mine.includes(x)).join('，');
  const room = GIFT_NOTE_MAX - [...full].length - 1;
  const note = [...[mine, more].filter(Boolean).join(/[。！？；，]$/.test(mine) ? '' : '；')].slice(0, Math.max(0, room)).join('');
  return { ...g, text: own(g.text) || (item?.text ?? ''), place: place || (item?.place ?? null), note: `${note} ${full}`.trim() };
}
/** 伴手禮去哪買：在 Google 地圖找那家店（「7-11」這種連鎖的會列出附近的） */
export const placeMapUrl = (place: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
/** 備註裡的連結另外變成按鈕：文字、連結（按鈕上寫什麼） */
export function splitLinks(note: string): { text: string; links: Array<{ url: string; label: string }> } {
  const links: Array<{ url: string; label: string }> = [];
  const text = note.replace(/https?:\/\/[^\s<>"（）]+/g, (m) => {
    try {
      const u = new URL(m);
      links.push({ url: u.href, label: /(?:^|\.)(?:threads\.(?:com|net)|instagram\.com|facebook\.com|youtube\.com|youtu\.be)$/.test(u.hostname) ? '看貼文' : '看連結' });
      return ' ';
    } catch {
      return m;
    }
  });
  return { text: text.replace(/\s+/g, ' ').trim(), links };
}
export const stopMapUrl = (s: LatLng): string => `https://www.google.com/maps/search/?api=1&query=${s.lat}%2C${s.lng}`;
