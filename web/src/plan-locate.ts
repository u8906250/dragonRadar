/**
 * 貼上文字變成行程（2026-12-24）：AI 讀出來的每一站（worker/src/planText.ts）找位置、放進規劃。不碰畫面，畫面在 plan-paste.ts。
 *
 * 找位置：規劃裡已經有的同一個地方 → 網頁裡的地標 → 伺服器查（英文名、當地文字輪流問）。查到的名稱要對得上才算：
 * 搜尋常常回一個只是有點像的（「Khao Soi Mae Sai」回清萊的一條路），放錯地方比沒有位置更糟。
 * 日本的地點常回簡體（「伏见稻荷大社」）：簡體、日文、繁體當成同一個字比（han-variants.ts，2026-12-28）
 */
import { AIRPORT_ALIASES, CM_ALIASES, fold, type FoundPlace, type LocalData } from './find';
import { haversineKm, type LatLng } from './geo';
import { sameHan } from './han-variants';
import { addStop, DAY_NOTE_MAX, GIFTS_MAX, newStopId, PLAN_DAY_STOPS, PLAN_NOTE_MAX, type PlanBody, type PlanStop, sorted, stopsOfDay, TODOS_MAX } from './plans';

export interface TextStop {
  day: number;
  time: string | null;
  stay: number | null;
  name: string;
  type: string;
  what: string | null;
  note: string | null;
  find: string[];
  /** 從「匯出文字」貼回來的才有（plan-text.ts）：位置、怎麼來 */
  at?: Spot | null;
  by?: PlanStop['by'];
}
export interface TextPlan {
  title: string | null;
  days: number;
  startDate: string | null;
  note: string | null;
  dayNotes: Array<string | null>;
  todos: Array<{ text: string; due: string | null; done?: boolean }>;
  /** 伴手禮清單：匯出的文字裡有才有 */
  gifts?: Array<{ text: string; place: string | null; note: string | null; done: boolean }>;
  stops: TextStop[];
  near: Array<LatLng | null>;
}
export interface Spot extends LatLng {
  place: string;
  /** 名稱對不太上、只是可能：請使用者看一下 */
  unsure?: boolean;
}

const FAR_KM = 150;
/** 名稱一樣、離那天的城市這麼遠：可能是別的縣市同名的（「孔廟」），請使用者看一下 */
const NEAR_KM = 40;
/** 只留字和數字（「Wat Pha Lat」「wat-phalat」一樣；「锦市场」「錦市場」一樣） */
export const squash = (s: string): string => sameHan(fold(s)).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const latin = (s: string): boolean => /^[a-z0-9]+$/.test(s);
/** 差幾個字 */
function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
/**
 * 查到的名稱是不是要找的：一樣、包含、拼法差一點點（Soi／Soy、Tong／Thong）→ 2；
 * 名字太短、只是裡面有（「孔廟」查到「嘉義孔廟」）→ 1，可能是別的；0 不是
 */
export function alike(hit: string, want: string): 0 | 1 | 2 {
  const [h, w] = [squash(hit), squash(want)];
  if (!h || !w) return 0;
  if (h === w) return 2;
  const [min, clear] = latin(w) ? [5, 8] : [2, 4];
  if (w.length >= min && h.includes(w)) return w.length >= clear || w.length >= h.length * 0.7 ? 2 : 1;
  // 查到的比較短：只差一點的才算（「Chiang Mai」不是「Chiang Mai Night Bazaar」）
  if (h.length >= min && w.includes(h) && h.length >= w.length * 0.6) return 2;
  // 中間多一個字（「台南孔廟」和「台南孔子廟」）
  if (!latin(w) && w.length >= 4 && h.length === w.length + 1 && [...h].some((_, i) => h.slice(0, i) + h.slice(i + 1) === w)) return 1;
  return latin(h) && latin(w) && Math.min(h.length, w.length) >= 8 && edits(h, w) <= Math.max(h.length, w.length) * 0.15 ? 2 : 0;
}

/** 名稱括號外面的、裡面的：「週六夜市（Wualai Walking Street）」 */
const parts = (s: string): string[] => s.split(/[（）()]/).map((x) => x.trim()).filter((x) => x.length > 1);
/** 不是哪一家：查了也只會查到別人 */
const GENERIC = /^(?:吃?(?:早|午|晚|早午|中)[餐飯]|宵夜|用餐|吃飯|休息|自由(?:活動|時間)|(?:腳底|泰式)?按摩|逛街|購物|飯店|酒店|民宿|住宿|機場|包車|集合|回家)$/;
const inTaiwan = (p: LatLng): boolean => p.lat > 21.5 && p.lat < 26.5 && p.lng > 118 && p.lng < 122.6;
/** 照什麼名稱查：台灣的、本來就是英文的先用文字寫的那個；其他先用 AI 給的英文、當地文字 */
export function queriesOf(s: TextStop, near: LatLng): string[] {
  const own = parts(s.name).filter((x) => !GENERIC.test(x)).slice(0, 2);
  const list = inTaiwan(near) || latin(squash(own[0] ?? '')) ? [...own, ...s.find] : [...s.find, ...own];
  return list.filter((q, i) => list.findIndex((x) => squash(x) === squash(q)) === i).slice(0, 3);
}

/** 網頁裡的地標（台灣、清邁）名稱或別名一樣的，離那一天的城市最近的 */
export function landmark(names: string[], d: LocalData, near: LatLng | null): Spot | null {
  const want = new Set(names.map(fold));
  let best: Spot | null = null;
  let km = near ? FAR_KM : Infinity;
  for (const [name, lat, lng, kind] of d.pois) {
    const also = (kind === 'airport' ? AIRPORT_ALIASES[name] : undefined) ?? (lat < 20 ? CM_ALIASES[name] : undefined) ?? [];
    // 「素帖寺（雙龍寺）」：括號前面、裡面的也算
    if (![name, ...parts(name), ...also].some((x) => want.has(fold(x)))) continue;
    const k = near ? haversineKm(near, { lat, lng }) : 0;
    if (k < km || !best) {
      if (near && k >= FAR_KM) continue;
      km = k;
      best = { lat, lng, place: lat < 20 ? '泰國 清邁' : '' };
    }
  }
  return best;
}

/** 這種結果的名稱要一模一樣才算：路、行政區常常只是名字裡有 */
const LOOSE = new Set(['路', '地名', '行政區', '公司', '縣市', '鄉鎮市區', '城市']);
export type Search = (q: string, near: LatLng) => Promise<{ ok: true; data: FoundPlace[] } | { ok: false; status?: number; message: string }>;
export interface Finder {
  /** 找一站的位置；null 是找不到 */
  find: (s: TextStop) => Promise<Spot | null>;
  /** 查太多次、連不上：後面的不再問伺服器 */
  stopped: () => string | null;
}
/** 同一個地方只找一次；have 是規劃裡已經有的站；sureKm：名稱一樣、離 near 這麼近才放心（知道是哪一區的可以小一點） */
export function createFinder(o: { sureKm?: number; data: LocalData; near: (day: number) => LatLng; known: (day: number) => boolean; have: PlanStop[]; search: Search }): Finder {
  const memo = new Map<string, Spot | null>();
  let down: string | null = null;
  async function ask(s: TextStop): Promise<Spot | null> {
    const near = o.near(s.day);
    const names = [s.name, ...parts(s.name), ...s.find].filter((x) => !GENERIC.test(x));
    const mine = o.have.find((h) => alike(h.name, s.name) === 2);
    if (mine) return { lat: mine.lat, lng: mine.lng, place: mine.place };
    const poi = landmark(names, o.data, o.known(s.day) ? near : null);
    if (poi) return poi;
    let maybe: { spot: Spot; km: number } | null = null;
    for (const q of queriesOf(s, near)) {
      if (down) break;
      const r = await o.search(q, near);
      if (!r.ok) {
        // 太多次：後面的都不用問了；一次連不上的跳過
        if (r.status === 429) down = r.message;
        continue;
      }
      const list = r.data
        .map((h) => {
          const same = Math.max(...names.map((n) => (squash(h.name) === squash(n) ? 3 : LOOSE.has(h.kind) ? 0 : alike(h.name, n))));
          return { h, same, km: o.known(s.day) ? haversineKm(h, near) : 0 };
        })
        .filter((x) => x.km < FAR_KM)
        .sort((x, y) => y.same - x.same || x.km - y.km);
      // AI 沒說是哪裡的：一模一樣、名字夠長（不是「牛肉湯」）才放心
      const sure = list.find((x) => (x.km < (o.sureKm ?? NEAR_KM) || (s.type === 'airport' && x.h.kind === '機場')) && (s.find.length > 0 ? x.same >= 2 : x.same === 3 && squash(x.h.name).length >= (latin(squash(x.h.name)) ? 8 : 4)));
      if (sure) return { lat: sure.h.lat, lng: sure.h.lng, place: sure.h.area };
      // 只是可能的先記著最近的：比不出來的（用當地文字查、回的是英文名）、改了名字的飯店也算
      const odd = r.data.find((h) => (s.type === 'hotel' && h.kind === '旅館') || (!latin(squash(q)) && latin(squash(h.name)) && (!LOOSE.has(h.kind) || (s.type === 'street' && h.kind === '路'))));
      for (const x of list) if ((x.same > 0 || x.h === odd) && (!maybe || x.km < maybe.km)) maybe = { spot: { lat: x.h.lat, lng: x.h.lng, place: x.h.area, unsure: true }, km: x.km };
    }
    return maybe?.spot ?? null;
  }
  return {
    find: async (s) => {
      const k = squash(s.name);
      if (!memo.has(k)) memo.set(k, await ask(s));
      return memo.get(k) ?? null;
    },
    stopped: () => down,
  };
}

export interface Placed extends TextStop {
  at: Spot | null;
}
/** 沒有位置的寫進備註的樣子 */
const lineOf = (s: TextStop): string => [s.time, s.name].filter(Boolean).join(' ') + (s.what ? `：${s.what}` : '');
/**
 * 放進規劃：勾了的那幾天，有位置的接在那天後面；沒有位置的、那天滿 10 站放不下的寫進當天的備註，不會不見。
 * 名稱、日期、備註原本就有的不蓋掉。lost 是連備註都放不下的
 */
export function mergeText(p: PlanBody, t: TextPlan, items: Placed[], use: ReadonlySet<number>): { plan: PlanBody; added: number; noted: number; lost: string[] } {
  const days = Math.max(p.days, ...(use.size > 0 ? [...use] : [1]), p.stops.length === 0 ? t.days : 1);
  let stops = sorted(p.stops);
  const dayNotes = Array.from({ length: days }, (_, i) => p.dayNotes?.[i] ?? null);
  const lost: string[] = [];
  let added = 0;
  let noted = 0;
  for (const d of [...use].sort((a, b) => a - b)) {
    const left: string[] = [];
    for (const s of items.filter((x) => x.day === d)) {
      if (!s.at || stopsOfDay(stops, d).length >= PLAN_DAY_STOPS) {
        left.push(lineOf(s));
        continue;
      }
      const stop: PlanStop = { id: newStopId(), day: d, name: s.name, type: s.type, lat: s.at.lat, lng: s.at.lng, place: s.at.place, time: s.time, stay: s.stay, what: s.what, note: s.note, by: s.by ?? null, photos: [] };
      // 貼上的照文字的順序，本來就在的「回飯店」留在最後
      stops = p.stops.some((x) => x.day === d) ? addStop(stops, stop) : [...stops, stop];
      added++;
    }
    let note = dayNotes[d - 1]?.trim() || t.dayNotes[d - 1] || '';
    left.forEach((l, i) => {
      const next = [note, ...(i === 0 ? ['還沒有位置的：'] : []), l].filter(Boolean).join('\n');
      if ([...next].length <= DAY_NOTE_MAX) {
        note = next;
        noted++;
      } else lost.push(l);
    });
    dayNotes[d - 1] = note || null;
  }
  const mine = p.note?.trim() ?? '';
  const both = [mine, t.note && !mine.includes(t.note) ? t.note : ''].filter(Boolean).join('\n\n');
  const todos = [...(p.todos ?? [])];
  for (const x of t.todos) if (todos.length < TODOS_MAX && !todos.some((y) => squash(y.text) === squash(x.text))) todos.push({ id: newStopId(), text: x.text, due: x.due, done: x.done ?? false });
  const gifts = [...(p.gifts ?? [])];
  for (const x of t.gifts ?? []) if (gifts.length < GIFTS_MAX && !gifts.some((y) => squash(y.text) === squash(x.text))) gifts.push({ id: newStopId(), ...x });
  return {
    plan: { ...p, ...(p.gifts || gifts.length > 0 ? { gifts } : {}), title: p.title.trim() || t.title || '', days, startDate: p.startDate ?? t.startDate, note: ([...both].length <= PLAN_NOTE_MAX ? both : mine) || null, dayNotes, todos, stops: sorted(stops) },
    added,
    noted,
    lost,
  };
}
