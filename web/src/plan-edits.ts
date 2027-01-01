/**
 * 規劃「問 AI」的建議怎麼寫、怎麼放進行程（2026-12-28）：不碰畫面，畫面在 plan-ask.ts，伺服器在 worker/src/planAsk.ts。
 * 一項建議是一定要一起做的幾個動作：全部放得進去才放，不然整項不動（只做一半會更亂）
 */
import { addStop, dateOfDay, newStopId, PLAN_DAY_STOPS, PLAN_DAYS_MAX, type PlanBody, type PlanStop, sorted, spanText, stopsOfDay, TODOS_MAX } from './plans';
import type { Spot, TextPlan } from './plan-locate';

interface NewPlace {
  name: string;
  type: string;
  /** 在地圖上找的名稱（英文、當地文字） */
  find: string[];
  time?: string;
  stay?: number;
  what?: string;
  note?: string;
}
/** 一個動作；id 是哪一站，after 是排在哪一站後面（null 是那天最前面）。沒有的欄位是不改 */
export type PlanEdit =
  | { op: 'change'; id: string; time?: string; stay?: number; what?: string; note?: string; by?: 'car' | 'walk' }
  | ({ op: 'swap'; id: string } & NewPlace)
  | { op: 'move'; id: string; day: number; after: string | null; time?: string }
  | { op: 'remove'; id: string }
  | ({ op: 'add'; day: number; after: string | null } & NewPlace)
  | { op: 'todo'; text: string; due: string | null };
export interface PlanAdvice {
  why: string;
  edits: PlanEdit[];
}
export interface PlanAnswer {
  answer: string;
  items: PlanAdvice[];
  /** 從零排的草稿（規劃還沒有任何一站時） */
  draft?: TextPlan;
  /** 這個月的額度剩幾 %（只給管理者） */
  left?: number;
}
/** 從一句話看要去幾天：「清邁五天四夜」「3天」；沒寫、日期（1月3日、第三天）是 null，超過的算最多幾天 */
export function daysIn(text: string): number | null {
  const m = /(?<![\d第/月.每有某後一二三四五六七八九十]|其中)(\d{1,2}|[一二兩三四五六七八九十])\s*(?:天|日(?![本落出月照光]))/.exec(text);
  if (!m) return null;
  const n = Number(m[1]) || ('一二三四五六七八九十'.indexOf(m[1]) + 1 || 2);
  return Math.min(n, PLAN_DAYS_MAX);
}
/** 要在地圖上找位置的動作 */
export const needsSpot = (e: PlanEdit): e is Extract<PlanEdit, { op: 'swap' | 'add' }> => e.op === 'swap' || e.op === 'add';

/** 建議寫給人看的一行：照動作本身寫，不用 AI 說的（說的跟做的才會一樣） */
export interface EditLine {
  tag: string;
  text: string;
  more: string[];
}
export function editLine(p: PlanBody, e: PlanEdit): EditLine {
  const dayText = (d: number): string => (p.days > 1 ? `第 ${d} 天 ` : '');
  const by = (id: string | null): PlanStop | undefined => p.stops.find((s) => s.id === id);
  const s = 'id' in e ? by(e.id) : undefined;
  const name = s?.name ?? '這一站';
  const where = (day: number, after: string | null): string => (after === null ? `${dayText(day)}最前面` : `${dayText(day)}${by(after)?.name ?? '最後'}後面`);
  const extra = (x: { what?: string; note?: string }, had?: PlanStop): string[] => [x.what ? `做什麼：${x.what}` : '', x.note ? `${had?.note ? '備註改成' : '備註'}：${x.note}` : ''].filter(Boolean);
  switch (e.op) {
    case 'change': {
      const parts = [
        e.time && e.time !== s?.time ? (s?.time ? `${s.time} → ${e.time}` : `${e.time} 到`) : '',
        e.stay && e.stay !== s?.stay ? `停留 ${s?.stay ? `${spanText(s.stay)} → ` : ''}${spanText(e.stay)}` : '',
        e.by && e.by !== s?.by ? (e.by === 'walk' ? '走路過去' : '搭車過去') : '',
      ].filter(Boolean);
      return { tag: '改', text: `${dayText(s?.day ?? 1)}${name}${parts.length ? `：${parts.join('，')}` : ''}`, more: extra(e, s) };
    }
    case 'swap': {
      const parts = [e.time && e.time !== s?.time ? `${e.time} 到` : '', e.stay && e.stay !== s?.stay ? `停留 ${spanText(e.stay)}` : ''].filter(Boolean);
      return { tag: '換', text: `${dayText(s?.day ?? 1)}${s?.time ? `${s.time} ` : ''}${name} → ${e.name}${parts.length ? `，${parts.join('，')}` : ''}`, more: extra(e) };
    }
    case 'move':
      return { tag: '移', text: `${dayText(s?.day ?? 1)}${s?.time ? `${s.time} ` : ''}${name} → ${where(e.day, e.after)}${e.time && e.time !== s?.time ? `，${e.time} 到` : ''}`, more: [] };
    case 'remove':
      return { tag: '拿掉', text: `${dayText(s?.day ?? 1)}${s?.time ? `${s.time} ` : ''}${name}`, more: [] };
    case 'add':
      return { tag: '加', text: `${dayText(e.day)}${e.time ? `${e.time} ` : ''}${e.name}${e.stay ? `，停留 ${spanText(e.stay)}` : ''}${e.time ? '' : `，排在${where(e.day, e.after)}`}`, more: extra(e) };
    default:
      return { tag: '待辦', text: `${e.text}${e.due ? `（${dateOfDay(e.due, 1)}）` : ''}`, more: [] };
  }
}

/** 問過的一次：接著問的時候一起送，AI 才知道「第二個」是哪一個、哪些已經改了 */
export interface AskTurn {
  q: string;
  a: string;
  items: Array<{ text: string; put: boolean }>;
}
/** 一項建議寫成一行 */
export const adviceText = (it: PlanAdvice, lines: EditLine[]): string => `${it.why ? `${it.why}：` : ''}${lines.map((l) => `${l.tag} ${l.text}`).join('；')}`;

const NONE = { by: null, photos: [] };
/** 放在 after 後面；同一項裡連著加在同一站後面的，照順序排（last 記著上一個放在哪） */
function insert(stops: PlanStop[], s: PlanStop, after: string | null, last: Map<string, string>): PlanStop[] {
  const key = `${s.day}:${after ?? ''}`;
  const at = last.get(key) ?? after;
  last.set(key, s.id);
  const list = stopsOfDay(stops, s.day);
  if (at === null) return list.length > 0 ? stops.flatMap((x) => (x === list[0] ? [s, x] : [x])) : sorted([...stops, s]);
  // 那一站被移走、拿掉了：接在那天最後（「回飯店」前面）
  if (!list.some((x) => x.id === at)) return addStop(stops, s);
  return stops.flatMap((x) => (x.id === at ? [x, s] : [x]));
}
/** 做一個動作；做不了（那一站不見了、那天滿了、還沒有位置）是 null */
function apply(p: PlanBody, e: PlanEdit, spot: Spot | null, last: Map<string, string>): PlanBody | null {
  const s = 'id' in e ? p.stops.find((x) => x.id === e.id) : undefined;
  if ('id' in e && !s) return null;
  const put = (x: PlanStop): PlanStop[] => p.stops.map((y) => (y === s ? x : y));
  switch (e.op) {
    case 'change': {
      const { op: _op, id: _id, ...fields } = e;
      return { ...p, stops: put({ ...s!, ...fields }) };
    }
    case 'swap':
      // 原本的照片、寫的字是上一個地方的，不留
      return spot && { ...p, stops: put({ ...s!, ...NONE, name: e.name, type: e.type, lat: spot.lat, lng: spot.lng, place: spot.place, time: e.time ?? s!.time, stay: e.stay ?? s!.stay, what: e.what ?? null, note: e.note ?? null }) };
    case 'move': {
      const rest = p.stops.filter((x) => x !== s);
      if (stopsOfDay(rest, e.day).length >= PLAN_DAY_STOPS) return null;
      return { ...p, stops: insert(rest, { ...s!, by: null, day: e.day, time: e.time ?? s!.time }, e.after, last) };
    }
    case 'remove':
      return { ...p, stops: p.stops.filter((x) => x !== s) };
    case 'add': {
      if (!spot || e.day > p.days || stopsOfDay(p.stops, e.day).length >= PLAN_DAY_STOPS) return null;
      return { ...p, stops: insert(p.stops, { ...NONE, id: newStopId(), day: e.day, name: e.name, type: e.type, lat: spot.lat, lng: spot.lng, place: spot.place, time: e.time ?? null, stay: e.stay ?? null, what: e.what ?? null, note: e.note ?? null }, e.after, last) };
    }
    default: {
      const todos = p.todos ?? [];
      if (todos.some((t) => t.text.trim() === e.text)) return p;
      return todos.length >= TODOS_MAX ? null : { ...p, todos: [...todos, { id: newStopId(), text: e.text, due: e.due, done: false }] };
    }
  }
}
/** 勾了的幾項照順序放進去；left 是放不進去的那幾項（第幾項） */
export function applyAdvice(p: PlanBody, items: PlanAdvice[], use: ReadonlySet<number>, spot: (item: number, edit: number) => Spot | null): { plan: PlanBody; done: number; left: number[] } {
  let plan: PlanBody = { ...p, stops: sorted(p.stops) };
  let done = 0;
  const left: number[] = [];
  items.forEach((it, i) => {
    if (!use.has(i)) return;
    const last = new Map<string, string>();
    let next: PlanBody | null = plan;
    it.edits.forEach((e, j) => {
      next = next && apply(next, e, needsSpot(e) ? spot(i, j) : null, last);
    });
    // 一站都不剩存不了
    if (next && next.stops.length > 0) {
      plan = next;
      done++;
    } else left.push(i);
  });
  return { plan, done, left };
}
