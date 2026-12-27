/**
 * 好幾天的活動、每天同一個時段（2026-12-28 使用者說「活動如果好幾天，補充資料出現一場就好，有開始跟結束日期可以用」）：
 * 判讀結果、雷達上照舊一天一場（晚上休息時才不會寫進行中），補充資料的表單、預覽合成一場，寫第一天到最後一天；送出時伺服器再拆回每一天。
 * worker 也用這個檔案（worker/src/reports.ts）：不要放 DOM 的東西。
 */
const DAY = 86400;
const TPE = 8 * 3600;
/** 最多連續幾天（1 個月） */
export const MAX_DAYS = 31;

export interface Dayed {
  /** 第一天那一場的開始、結束（unix 秒） */
  startAt?: number | null;
  endAt?: number | null;
  /** 最後一天那一場的開始；只有一天的沒有 */
  lastAt?: number | null;
  lat?: number | null;
  lng?: number | null;
  /** 國外活動的當地時區；台灣是 null */
  tz?: string | null;
}

const fmts = new Map<string, Intl.DateTimeFormat>();
/** 當地的第幾天、那天的第幾秒 */
function wall(t: number, tz: string | null): { day: number; sec: number } {
  let local = t + TPE;
  if (tz && tz !== 'Asia/Taipei') {
    let f = fmts.get(tz);
    if (!f) fmts.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })));
    const p = Object.fromEntries(f.formatToParts(new Date(t * 1000)).map((x) => [x.type, Number(x.value)]));
    local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  }
  const day = Math.floor(local / DAY);
  return { day, sec: local - day * DAY };
}

/** 沒有位置的那一天（已經結束、還沒查到）不算不一樣 */
function samePlace(a: Dayed, b: Dayed): boolean {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return true;
  return Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;
}

/**
 * 哪幾筆是同一場的連續幾天（回傳每一組的索引，照原本的順序）：keyOf 一樣（名稱、地點這些）、當地的開始時刻和長度一樣、一天接一天。
 * keyOf 回 null 的不合；一場就超過一天的（連續好幾天的營隊）、中間隔天的不合
 */
export function groupDays<T extends Dayed>(items: readonly T[], keyOf: (it: T) => string | null): number[][] {
  const out: number[][] = [];
  const open = new Map<string, { group: number[]; day: number; at: Dayed }>();
  items.forEach((it, i) => {
    const k = it.startAt == null ? null : keyOf(it);
    const len = it.endAt == null ? null : it.endAt - it.startAt!;
    if (k === null || (len !== null && (len <= 0 || len >= DAY))) {
      out.push([i]);
      return;
    }
    const first = wall(it.startAt!, it.tz ?? null);
    const last = it.lastAt == null ? first : wall(it.lastAt, it.tz ?? null);
    const key = `${k}|${first.sec}|${len}|${it.tz ?? ''}`;
    const g = open.get(key);
    if (g && first.day === g.day + 1 && samePlace(g.at, it)) {
      g.group.push(i);
      g.day = last.day;
      if (g.at.lat == null) g.at = it;
      return;
    }
    const group = [i];
    out.push(group);
    open.set(key, { group, day: last.day, at: it });
  });
  return out;
}

/** 連續幾天的合成一筆：其他欄位照第一天的，lastAt 是最後一天那一場的開始；位置取有查到的那一天 */
export function mergeDays<T extends Dayed>(items: readonly T[], keyOf: (it: T) => string | null): T[] {
  return groupDays(items, keyOf).map((g) => {
    const first = items[g[0]];
    if (g.length === 1) return first;
    const last = items[g[g.length - 1]];
    const at = g.map((i) => items[i]).find((it) => it.lat != null && it.lng != null);
    return { ...first, lastAt: last.lastAt ?? last.startAt, ...(at ? { lat: at.lat, lng: at.lng } : {}) };
  });
}

/** 有 lastAt 的拆回一天一場（時間是照台北時間寫的當地時間，每天剛好差 24 小時；國外的之後再換成時間點） */
export function expandDays<T extends { startAt: number; endAt: number | null; lastAt?: number | null }>(items: readonly T[]): T[] {
  return items.flatMap((it) => {
    const { lastAt, ...one } = it;
    if (lastAt == null || lastAt <= it.startAt) return [one as T];
    const n = Math.min(MAX_DAYS, Math.round((lastAt - it.startAt) / DAY) + 1);
    return Array.from({ length: n }, (_, d) => ({ ...one, startAt: it.startAt + d * DAY, endAt: it.endAt === null ? null : it.endAt + d * DAY }) as T);
  });
}

/** 補充資料的一場活動拿來比是不是同一場的欄位；店家、工作日期、協尋送養的不合（null） */
export function activityKey(it: { title: string; topic?: string | null; tags?: string[]; place: string; dateOnly?: boolean; storeType?: string; days?: boolean; notice?: boolean }): string | null {
  if (it.storeType !== undefined || it.days || it.notice) return null;
  return JSON.stringify([it.title, it.topic ?? '', it.place.replace(/\s+/g, ''), !!it.dateOnly, it.tags ?? []]);
}
