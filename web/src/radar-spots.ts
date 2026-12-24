/**
 * 地球 3D 裡雷達上的點（2026-12-24 使用者說「幫我把大安跟信義區的雷達上的點 標註進3D裡面」）：
 * 各個雷達的店家、活動在大安區、信義區裡的，招牌掛在最近那條馬路的店面前面。公民雷達的市政問題另外畫（civic3d.ts）。
 * 這裡只算（不碰畫面），畫在 radar-spots3d.ts
 */
import { storeWindow, type OpenSlot } from './open-days';
import { subGlyph, topicGlyph, typeColor } from './topic-icons';
import type { EventOut } from './types';
import type { ModuleId } from './modules';
import { hashAt, toEN, type Pt } from './woof-land';

/** 哪些雷達的點放進 3D（同一家店好幾個雷達都有的，圖示照排前面的） */
export const SPOT_MODULES: readonly ModuleId[] = ['taipai', 'current', 'sights', 'dog', 'books', 'food', 'work', 'badminton'];

export interface RadarSpot {
  key: string;
  /** 現在顯示的那一場（同一個地方、同一個標題的好幾天合成一個） */
  ev: EventOut;
  /** 所有場次，照時間排 */
  all: EventOut[];
  radars: ModuleId[];
  /** 雷達上的位置 */
  home: Pt;
}
export interface SpotRoad {
  cls: string;
  w: number;
  pts: readonly Pt[];
  /** 穿過房子的那幾段 */
  no?: readonly number[];
}

const online = (ev: EventOut): boolean => ev.extra?.online === true || !Number.isFinite(ev.lat) || !Number.isFinite(ev.lng) || ev.lat === null || ev.lng === null;

/**
 * 各雷達抓到的點 → 3D 要標的：結束的、線上的、只知道在哪一區的（標了會在錯的地方）、範圍外的不標；
 * 同一個標題、同一個位置的合成一個（複製到別的雷達的店家、同一個活動的好幾場）
 */
export function mergeSpots(lists: ReadonlyArray<readonly [ModuleId, readonly EventOut[]]>, now: number, ok: (p: Pt) => boolean): RadarSpot[] {
  const out = new Map<string, RadarSpot>();
  for (const [m, list] of lists)
    for (const ev of list) {
      if (ev.endAt <= now || online(ev) || ev.approxArea) continue;
      const home = toEN(ev.lat, ev.lng);
      if (!ok(home)) continue;
      const key = `${ev.title.trim()}|${ev.lat.toFixed(4)},${ev.lng.toFixed(4)}`;
      const s = out.get(key);
      if (!s) out.set(key, { key, ev, all: [ev], radars: [m], home });
      else {
        if (!s.radars.includes(m)) s.radars.push(m);
        // 另一個雷達複製過去的那一份是同一家店，不是另一場
        if (s.radars[0] === m && !s.all.some((x) => x.id === ev.id)) s.all.push(ev);
      }
    }
  for (const s of out.values()) {
    s.all.sort((a, b) => a.startAt - b.startAt);
    pickSession(s, now);
  }
  return [...out.values()];
}
/** 顯示哪一場：還沒結束的第一場；都結束了回傳 false（不標了） */
export function pickSession(s: RadarSpot, now: number): boolean {
  const ev = s.all.find((x) => x.endAt > now);
  if (ev) s.ev = ev;
  return !!ev;
}

/** 圖示、顏色：跟雷達一樣（店家照類型和細類，活動照主題） */
export function spotIcon(ev: EventOut): { glyph: string | null; color: string } {
  const x = ev.extra ?? {};
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  let type: string | null;
  if (ev.kind === 'store') type = topicGlyph(str(x.type) ?? 'other');
  else if (ev.kind === 'activity') type = topicGlyph(str(x.topic)) ?? topicGlyph(ev.title);
  else if (ev.kind === 'session') type = x.role === 'transfer' ? 'court' : 'shuttle';
  else if (ev.kind === 'notice') type = x.role === 'found' || x.role === 'adopt' ? (x.role as string) : 'lost';
  else type = ev.kind === 'giveaway' ? topicGlyph('發放') : null;
  const color = typeColor(type) ?? '#1f7a8c';
  return { glyph: (ev.kind === 'store' ? subGlyph(str(x.sub)) : null) ?? type, color };
}

const DAY = 86400;
const TPE = 8 * 3600;
const dateFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short' });
const dayOf = (t: number): number => Math.floor((t + TPE) / DAY);
const day = (t: number, now: number): string => {
  const d = dayOf(t) - dayOf(now);
  return d === 0 ? '' : d === 1 ? '明天 ' : `${dateFmt.format(new Date(t * 1000))} `;
};
const hm = (t: number): string => {
  const m = Math.floor((((t + TPE) % DAY) + DAY) % DAY / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** 剛好半夜 12 點的寫前一天的 24:00 */
const clock = (t: number, now: number): string => ((t + TPE) % DAY === 0 ? `${day(t - 60, now)}24:00` : `${day(t, now)}${hm(t)}`);

export interface SpotState {
  /** 招牌要不要變淡（休息中、還沒開始、沒寫營業時間），跟雷達一樣 */
  pale: boolean;
  /** 招牌上店名下面的小字；沒寫營業時間的是空的 */
  short: string;
  /** 卡片上寫的 */
  line: string;
}
/** 現在開著嗎：店家照營業時段，活動照開始、結束的時間（大安區、信義區，都是台灣時間） */
export function spotState(s: RadarSpot, now: number): SpotState {
  const { ev } = s;
  if (ev.kind === 'store') {
    const sight = s.radars[0] === 'sights';
    const slots = Array.isArray(ev.extra?.open) && (ev.extra.open as unknown[]).length ? (ev.extra.open as OpenSlot[]) : null;
    if (!slots) {
      // 景點、寵物友善的戶外場地沒寫開放時間照常顯示（雷達也是）
      const always = sight || (s.radars[0] === 'dog' && ev.extra?.type === 'outdoor');
      return { pale: !always, short: '', line: sight ? '沒寫開放時間' : '沒寫營業時間' };
    }
    const [on, opens] = sight ? ['開放中', '開放'] : ['營業中', '開門'];
    const w = storeWindow(slots, now);
    if (!w) return { pale: true, short: '休息中', line: '休息中' };
    if (w.start > now) return { pale: true, short: `休息中・${clock(w.start, now)} ${opens}`, line: `休息中・${clock(w.start, now)} ${opens}` };
    // 一直開著（24 小時）的不寫開到幾點
    return { pale: false, short: on, line: w.end - now > 2 * DAY ? `${on}・24 小時` : `${on}・開到 ${clock(w.end, now)}` };
  }
  const more = s.all.filter((x) => x.endAt > now).length;
  const n = more > 1 ? `（共 ${more} 場）` : '';
  const date = dayOf(ev.startAt) === dayOf(now) ? '今天' : day(ev.startAt, now).trim();
  if (ev.allDay) return ev.startAt <= now ? { pale: false, short: '今天', line: `今天${n}` } : { pale: true, short: date, line: `${date}${n}` };
  if (ev.startAt <= now) return { pale: false, short: '進行中', line: `進行中${ev.endOpen ? '' : `・到 ${clock(ev.endAt, now)}`}${n}` };
  const at = `${date} ${hm(ev.startAt)}`;
  const end = ev.endOpen ? ' 開始' : dayOf(ev.endAt - 60) === dayOf(ev.startAt) ? `–${(ev.endAt + TPE) % DAY === 0 ? '24:00' : hm(ev.endAt)}` : ` 到 ${clock(ev.endAt, now)}`;
  return { pale: true, short: at, line: `${at}${end}${n}` };
}

/** 離店家最近的馬路：線上最近的一點、半寬、往店家那邊的方向 */
export interface Curb {
  q: Pt;
  hw: number;
  u: Pt;
  /** 店家離路中間多遠 */
  d: number;
}
/** 最遠找到多遠的馬路（公尺，離馬路邊） */
const CURB_M = 60;
/** 停車場、社區通道比旁邊的馬路近多少才算（公尺）：招牌掛在大家走得到的馬路那一面 */
const SERVICE_M = 14;
export function curbOf(p: Pt, roads: readonly SpotRoad[]): Curb | null {
  let best: Curb | null = null;
  let score = Infinity;
  for (const r of roads) {
    const hw = r.w / 2;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [a, b] = [r.pts[i], r.pts[i + 1]];
      const m = CURB_M + hw;
      if ((a[0] < p[0] - m && b[0] < p[0] - m) || (a[0] > p[0] + m && b[0] > p[0] + m) || (a[1] < p[1] - m && b[1] < p[1] - m) || (a[1] > p[1] + m && b[1] > p[1] + m)) continue;
      if (r.no?.includes(i)) continue;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const L2 = dx * dx + dy * dy;
      if (L2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
      const q: Pt = [a[0] + dx * t, a[1] + dy * t];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const s = Math.max(0, d - hw) + (r.cls === 'v' ? SERVICE_M : 0);
      if (d - hw > CURB_M || s >= score) continue;
      score = s;
      // 定位在路中間的（只查得到路名）：左右都有可能，固定挑一邊
      const L = Math.sqrt(L2);
      const side = hashAt(p[0], p[1]) < 0.5 ? 1 : -1;
      best = { q, hw, d, u: d > 0.5 ? [(p[0] - q[0]) / d, (p[1] - q[1]) / d] : [(-dy / L) * side, (dx / L) * side] };
    }
  }
  return best;
}
/** 招牌離牆多遠 */
const SIGN_OUT = 0.7;
/**
 * 招牌掛在哪裡：從馬路往店家走，碰到第一面牆就掛在牆外面；一路都沒有房子（公園、廣場）就在原本的位置。
 * inHouse 沒給（那裡的房子還沒讀到）先放在路邊
 */
export function signAt(home: Pt, c: Curb | null, inHouse?: (p: Pt) => boolean): Pt {
  if (!c) return home;
  const at = (s: number): Pt => [c.q[0] + c.u[0] * s, c.q[1] + c.u[1] * s];
  if (!inHouse) return at(Math.max(c.hw + 0.9, 0));
  const far = Math.max(c.d, c.hw + 12);
  for (let s = Math.min(c.hw, 2); s <= far; s += 0.35) if (inHouse(at(s))) return at(Math.max(0.5, s - SIGN_OUT));
  return c.d > c.hw ? home : at(c.hw + 0.9);
}

/** 招牌上的字太長的截掉（中文算一個字、英文數字算半個） */
export function clip(s: string, max: number): string {
  let n = 0;
  let out = '';
  for (const c of s.replace(/\s+/g, ' ').trim()) {
    n += /[\u0000-\u00ff]/.test(c) ? 0.55 : 1;
    if (n > max) return `${out.trimEnd()}…`;
    out += c;
  }
  return out;
}
