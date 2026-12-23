/**
 * 景點雷達自己排的規劃（2026-12-23 使用者說景點雷達新增手動增加、想手動新增清邁的活動規劃，可以決定要不要公開）：
 * 這裡是不碰畫面的部分（型別、每天的顏色、排順序、直線距離、草稿）；編輯、檢視畫面在 plan-sheet.ts，伺服器在 worker/src/plans.ts
 */
import { haversineKm, type LatLng } from './geo';

/** 跟伺服器一樣的上限（worker/src/plans.ts） */
export const PLAN_DAYS_MAX = 7;
export const PLAN_DAY_STOPS = 10;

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
  what: string | null;
  note: string | null;
}
export interface PlanBody {
  title: string;
  days: number;
  /** 出發日期 YYYY-MM-DD；沒定是 null */
  startDate: string | null;
  public: boolean;
  stops: PlanStop[];
}
export interface Plan extends PlanBody {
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

/** 每一天的顏色（線、編號）：深色、淺色的雷達上都看得清楚，前三天差最多 */
const DAY_COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#e03131', '#0c8599', '#9c6b1c'];
export const dayColor = (day: number): string => DAY_COLORS[(day - 1) % DAY_COLORS.length];

/** 雷達上的編號：好幾天的寫「2-1」（第 2 天第 1 站），只有一天的寫「1」；顏色之外也用字分得出是哪一天 */
export const dayMark = (day: number, i: number, days: number): string => (days > 1 ? `${day}-${i}` : String(i));

export const stopsOfDay = (stops: PlanStop[], day: number): PlanStop[] => stops.filter((s) => s.day === day);

/** 照第幾天排好（同一天照原本的順序） */
export const sorted = (stops: PlanStop[]): PlanStop[] => [...stops].sort((a, b) => a.day - b.day);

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

/** 同一天的下一站直線多遠（公里）；那天的最後一站是 null */
export function legKm(stops: PlanStop[], i: number): number | null {
  const a = stops[i];
  const b = stops[i + 1];
  return a && b && a.day === b.day ? haversineKm(a, b) : null;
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
/** 第幾天是幾月幾號「1/15（週五）」；沒寫出發日期是空字串 */
export function dateOfDay(startDate: string | null, day: number): string {
  if (!startDate) return '';
  const at = new Date((dayNo(startDate) + day - 1) * 86_400_000);
  return `${at.getUTCMonth() + 1}/${at.getUTCDate()}（週${'日一二三四五六'[at.getUTCDay()]}）`;
}

/** 在 Google 地圖查看這一點 */
export const stopMapsHref = (s: LatLng): string => `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`;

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
  return kind !== '路' && /飯店|酒店|旅館|旅店|民宿|青旅|hotel|hostel|resort|guest ?house/i.test(name) ? 'hotel' : 'other';
}

export const newStopId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map((x) => (x % 36).toString(36)).join('');
};

export const emptyPlan = (): PlanBody => ({ title: '', days: 1, startDate: null, public: false, stops: [] });

/** 還沒存的規劃（只留在這個瀏覽器）：base 是在改哪一個（新的是 null） */
export interface PlanDraft {
  base: string | null;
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
export const draftWorth = (p: PlanBody): boolean => p.title.trim() !== '' || p.stops.length > 0;
