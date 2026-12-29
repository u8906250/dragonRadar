/**
 * 規劃匯出成文字，貼回「貼上文字變成行程」就是同一個行程（2026-12-24 使用者說的）。
 * 自己的格式直接讀，不經過 AI：不花錢、馬上好，位置、停留、待辦有沒有打勾都一樣。照片不在文字裡。
 * 一行一個欄位；備註換行的每一行前面加「｜」，才不會跟下一站、下一天分不清楚
 */
import { haversineKm } from './geo';
import { mergeText, type Placed, type TextPlan, type TextStop } from './plan-locate';
import { DAY_NOTE_MAX, dateOfDay, GIFT_MAX, GIFT_NOTE_MAX, GIFT_PLACE_MAX, GIFTS_MAX, PLAN_DAYS_MAX, PLAN_NOTE_MAX, type PlanBody, type PlanStop, spanText, stopMapUrl, stopsOfDay, TODO_MAX, TODOS_MAX } from './plans';

type Types = Array<{ key: string; label: string }>;
export interface TextHooks {
  types: Types;
  /** 幾點到：寫好的，或算出來的「約 09:10」；不知道是空的 */
  at: (s: PlanStop) => string;
  /** 從上一站怎麼來、多久（只給人看，讀的時候略過） */
  leg: (a: PlanStop, b: PlanStop) => string;
}

const BY = { car: '搭車', walk: '走路' } as const;
const line = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const many = (s: string | null | undefined): string => (s ?? '').trim().split(/\r?\n/).join('\n｜');
const slash = (d: string): string => d.split('-').map(Number).join('/');

export function planToText(p: PlanBody, h: TextHooks): string {
  const out: string[] = [line(p.title), `天數：${p.days}`];
  if (p.startDate) out.push(`出發日期：${slash(p.startDate)}`);
  if (p.note?.trim()) out.push(`備註：${many(p.note)}`);
  const todos = (p.todos ?? []).filter((t) => t.text.trim());
  if (todos.length > 0) out.push('', '待辦清單', ...todos.map((t) => `${t.done ? '☑' : '□'} ${line(t.text)}${t.due ? `（期限 ${slash(t.due)}）` : ''}`));
  const gifts = (p.gifts ?? []).filter((x) => x.text.trim());
  if (gifts.length > 0) {
    out.push('', '伴手禮清單');
    for (const x of gifts) out.push(`${x.done ? '☑' : '□'} ${line(x.text)}`, ...(x.place?.trim() ? [`去哪買：${line(x.place)}`] : []), ...(x.note?.trim() ? [`備註：${line(x.note)}`] : []));
  }
  for (let d = 1; d <= p.days; d++) {
    out.push('', `第 ${d} 天${p.startDate ? `　${dateOfDay(p.startDate, d)}` : ''}`);
    const note = p.dayNotes?.[d - 1];
    if (note?.trim()) out.push(`備註：${many(note)}`);
    const stops = stopsOfDay(p.stops, d);
    stops.forEach((s, i) => {
      const leg = i > 0 ? h.leg(stops[i - 1], s) : '';
      if (leg) out.push(`↓ ${leg}`);
      out.push('', `${i + 1}. ${[s.time ?? h.at(s), line(s.name)].filter(Boolean).join(' ')}`);
      const type = h.types.find((t) => t.key === s.type)?.label;
      if (type) out.push(`類型：${type}`);
      if (s.what?.trim()) out.push(`做什麼：${line(s.what)}`);
      if (s.stay) out.push(`停留：${spanText(s.stay)}`);
      if (s.by) out.push(`交通：${BY[s.by]}`);
      if (s.note?.trim()) out.push(`備註：${many(s.note)}`);
      out.push(`位置：${s.lat}, ${s.lng}${s.place ? `（${line(s.place)}）` : ''}`, `Google 地圖：${stopMapUrl(s)}`);
    });
  }
  out.push('', '※ 整份複製，貼到景點雷達的「貼上文字變成行程」，就會變回行程（照片不在裡面）');
  return out.join('\n');
}

const SPOT = /^位置[：:]\s*(-?\d{1,2}(?:\.\d+)?)\s*[,，]\s*(-?\d{1,3}(?:\.\d+)?)(?:\s*（(.*)）)?\s*$/;
const DAY = /^第\s*(\d{1,2})\s*天(?:$|[\s　（(])/;
const STOP = /^(\d{1,2})[.．、]\s*(?:約\s*\d{1,2}:\d{2}\s+|(\d{1,2}:\d{2})\s+)?(\S.*)$/;
/** 自己加的一行「18:00 吃晚餐」也算一站 */
const TIMED = /^(\d{1,2}:\d{2})\s+(\S.*)$/;
const TODO = /^([□☐☑✓✔])\s*(.+?)(?:（期限\s*(\d{4}\/\d{1,2}\/\d{1,2})）)?$/;
const FIELD = /^(天數|出發日期|類型|做什麼|停留|交通|去哪買|備註)[：:]\s*(.*)$/;

const clip = (s: string, max: number): string | null => [...s.trim()].slice(0, max).join('').trim() || null;
function dateOf(v: string): string | null {
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(v.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : null;
}
function clockOf(v: string | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v ?? '');
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}
function spanOf(v: string): number | null {
  const m = /^(?:(\d+(?:\.\d+)?)\s*小時)?\s*(?:(\d+)\s*分)?/.exec(v.trim());
  const n = Math.round(Number(m?.[1] ?? 0) * 60 + Number(m?.[2] ?? 0));
  return n > 0 ? n : null;
}

/** 從這裡匯出的文字 → 規劃；不是這個格式是 null（交給 AI 讀） */
export function textToPlan(text: string, types: Types): TextPlan | null {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^[\s\u200b\ufeff]+|\s+$/g, ''));
  if (!lines.some((l) => SPOT.test(l)) || !lines.some((l) => DAY.test(l))) return null;
  const stops: TextStop[] = [];
  const todos: TextPlan['todos'] = [];
  /** 有「伴手禮清單」才有；讀到這一段以後的打勾都是伴手禮 */
  let gifts: NonNullable<TextPlan['gifts']> | undefined;
  const dayNotes = new Map<number, string>();
  let [title, note, startDate, days, day] = ['', '', null as string | null, 1, 0];
  let stop: TextStop | null = null;
  /** 接在現在這一段的備註後面 */
  const more = (s: string, first = false): void => {
    const join = (was: string | null | undefined): string => (first || was === undefined || was === null ? s : `${was}\n${s}`);
    if (stop) stop.note = join(stop.note);
    else if (day > 0) dayNotes.set(day, join(dayNotes.get(day)));
    else note = note || !first ? join(note || undefined) : s;
  };
  const begin = (time: string | null, name: string): void => {
    stop = { day, time, stay: null, name: clip(name, 40) ?? '', type: 'other', what: null, note: null, find: [] };
    stops.push(stop);
  };
  for (const l of lines) {
    // Google 地圖連結是給人點的，位置看「位置」那一行
    if (l === '伴手禮清單' && day === 0) gifts ??= [];
    if (!l || /^[↓→※]/.test(l) || l === '待辦清單' || l === '伴手禮清單' || /^Google 地圖[：:]/.test(l)) continue;
    if (l.startsWith('｜')) {
      more(l.slice(1));
      continue;
    }
    const d = DAY.exec(l);
    if (d) {
      day = Number(d[1]);
      stop = null;
      continue;
    }
    const t = TODO.exec(l);
    if (t && day === 0 && gifts) {
      gifts.push({ text: clip(`${t[2]}${t[3] ? `（期限 ${t[3]}）` : ''}`, GIFT_MAX) ?? '', place: null, note: null, done: !/[□☐]/.test(t[1]) });
      continue;
    }
    if (t && day === 0) {
      todos.push({ text: clip(t[2], TODO_MAX) ?? '', due: t[3] ? dateOf(t[3]) : null, done: !/[□☐]/.test(t[1]) });
      continue;
    }
    const cur = stop as TextStop | null;
    const at = SPOT.exec(l);
    if (at && cur) {
      const [lat, lng] = [Number(at[1]), Number(at[2])];
      if (Math.abs(lat) <= 85 && Math.abs(lng) <= 180) cur.at = { lat, lng, place: at[3] ?? '' };
      continue;
    }
    const f = FIELD.exec(l);
    if (f) {
      const [, k, v] = f;
      const gift = day === 0 ? gifts?.at(-1) : undefined;
      if (gift && k === '去哪買') gift.place = clip(v, GIFT_PLACE_MAX);
      if (gift && k === '備註') gift.note = clip(v, GIFT_NOTE_MAX);
      if (gift && (k === '去哪買' || k === '備註')) continue;
      // 不在伴手禮清單裡：自己加的字
      if (k === '去哪買') {
        more(l);
        continue;
      }
      if (k === '備註') more(v, true);
      else if (day === 0 && k === '天數') days = Number.parseInt(v, 10) || 1;
      else if (day === 0 && k === '出發日期') startDate = dateOf(v);
      else if (cur && k === '類型') cur.type = types.find((x) => x.label === v || x.key === v)?.key ?? 'other';
      else if (cur && k === '做什麼') cur.what = clip(v, 40);
      else if (cur && k === '停留') cur.stay = spanOf(v);
      else if (cur && k === '交通') cur.by = v.startsWith('走') ? 'walk' : v.startsWith('搭') ? 'car' : null;
      continue;
    }
    const s = day > 0 ? STOP.exec(l) : null;
    const s2 = day > 0 && !s ? TIMED.exec(l) : null;
    if (s) begin(clockOf(s[2]), s[3]);
    else if (s2) begin(clockOf(s2[1]), s2[2]);
    else if (day === 0 && !title) title = l;
    // 使用者自己加的字：留在那一站、那一天的備註
    else more(l);
  }
  const good = stops.filter((s) => s.name && s.day >= 1 && s.day <= PLAN_DAYS_MAX);
  if (good.length === 0) return null;
  for (const s of good) s.note = clip(s.note ?? '', 200);
  days = Math.min(PLAN_DAYS_MAX, Math.max(days, ...good.map((s) => s.day)));
  return {
    title: clip(title, 30),
    days,
    startDate,
    note: clip(note, PLAN_NOTE_MAX),
    dayNotes: Array.from({ length: days }, (_, i) => clip(dayNotes.get(i + 1) ?? '', DAY_NOTE_MAX)),
    todos: todos.filter((t) => t.text).slice(0, TODOS_MAX),
    ...(gifts ? { gifts: gifts.filter((x) => x.text).slice(0, GIFTS_MAX) } : {}),
    stops: good,
    // 沒有位置的（自己加的）先找那天附近
    near: Array.from({ length: days }, (_, i) => (good.find((s) => s.at && s.day === i + 1) ?? good.find((s) => s.at))?.at ?? null),
  };
}

/** 匯出、改幾個字、再貼回同一個行程：一半以上的站本來就在 */
export function sameTrip(p: PlanBody, t: TextPlan): boolean {
  const hit = t.stops.filter((s) => s.at && p.stops.some((x) => haversineKm(x, s.at!) < 0.05)).length;
  return p.stops.length > 0 && hit * 2 >= t.stops.length;
}
/** 貼回同一個行程：勾了的那幾天換成文字裡的，不是再加一份；同一站的照片留著 */
export function swapText(p: PlanBody, t: TextPlan, items: Placed[], use: ReadonlySet<number>): ReturnType<typeof mergeText> {
  const old = p.stops.filter((s) => use.has(s.day));
  const r = mergeText({ ...p, title: t.title ?? p.title, startDate: t.startDate ?? p.startDate, note: null, todos: [], ...(t.gifts ? { gifts: [] } : {}), dayNotes: (p.dayNotes ?? []).map((n, i) => (use.has(i + 1) ? null : n)), stops: p.stops.filter((s) => !use.has(s.day)) }, t, items, use);
  const near = (a: PlanStop, b: PlanStop): boolean => haversineKm(a, b) < 0.05;
  const take = (s: PlanStop, ok: (x: PlanStop) => boolean): PlanStop | undefined => {
    const i = old.findIndex((x) => ok(x) && near(x, s));
    return i < 0 ? undefined : old.splice(i, 1)[0];
  };
  const was = new Map<PlanStop, PlanStop>();
  // 先找同一天、同名的，再找換了天、改了名稱的
  for (const ok of [(s: PlanStop, x: PlanStop) => x.day === s.day && x.name === s.name, (s: PlanStop, x: PlanStop) => x.name === s.name, (s: PlanStop, x: PlanStop) => x.day === s.day])
    for (const s of r.plan.stops) {
      if (!use.has(s.day) || was.has(s)) continue;
      const x = take(s, (o) => ok(s, o));
      if (x) was.set(s, x);
    }
  return { ...r, plan: { ...r.plan, stops: r.plan.stops.map((s) => (was.has(s) ? { ...s, id: was.get(s)!.id, photos: was.get(s)!.photos } : s)) } };
}
