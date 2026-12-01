/**
 * 店家的營業時間（台派雷達）：把「週二至週日 11:00–20:00，週一公休」這種文字讀成每週的時段，
 * 雷達才知道現在有沒有開。判讀出來的、回報的人在表單上改的都用這個讀；讀不懂就只顯示原文（不猜有沒有開）。
 *
 * 時段是 [哪一天, 開始分鐘, 結束分鐘]：星期 1 = 週一 … 7 = 週日，分鐘從那天 0 點算（台灣時間），
 * 開到半夜以後的結束超過 1440（「18:00–02:00」是 [d, 1080, 1560]）。
 * 每個月的（v1.901 使用者說要看得懂「每個月10號20號30號 12:00～18:00」「每月第一個週六」）：101～131 是每月幾號（100 + 號），
 * 200 + 第幾個 × 10 + 星期幾是每月第幾個星期幾（第 1～5 個，第 6 個代表最後一個）；開始、結束都是 0 是那一天公休
 * （「每月最後一個週一公休」蓋掉每週的時段）
 */
export type OpenSlot = [day: number, from: number, to: number];
/** 每月幾號、每月第幾個星期幾的代碼 */
const dateCode = (date: number): number => 100 + date;
const nthCode = (nth: number, weekday: number): number => 200 + nth * 10 + weekday;
const LAST_NTH = 6;
/** 時段的第一格是不是看得懂的哪一天 */
export const isDayCode = (c: number): boolean =>
  Number.isInteger(c) && ((c >= 1 && c <= 7) || (c >= 101 && c <= 131) || (c >= 211 && c <= 267 && c % 10 >= 1 && c % 10 <= 7));

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const DAY_CHAR: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

/** 全形數字、冒號、波浪號換成半形；周、星期、禮拜一律寫成「週」 */
function normalize(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ':')
    .replace(/[～〜~—–－−﹣]/g, '-')
    .replace(/(?:星期|禮拜|礼拜|周)/g, '週')
    .replace(/[（(）)]/g, ' ');
}

/** 「週一至週五」「週二～日」「週一、三、五」「週六日」：展開成星期幾 */
function daysOf(spec: string): number[] {
  const out = new Set<number>();
  let rest = spec.replace(/週/g, '');
  for (const m of rest.matchAll(/([一二三四五六日天])\s*(?:-|至|到)\s*([一二三四五六日天])/g)) {
    // 「週五至週一」繞過週末
    let a = DAY_CHAR[m[1]];
    const b = DAY_CHAR[m[2]];
    for (let i = 0; i < 7; i++) {
      out.add(a);
      if (a === b) break;
      a = (a % 7) + 1;
    }
    rest = rest.replace(m[0], ' ');
  }
  for (const c of rest) if (DAY_CHAR[c]) out.add(DAY_CHAR[c]);
  return [...out].sort((x, y) => x - y);
}

const namedDays = (w: string): number[] => (w === '平日' ? [1, 2, 3, 4, 5] : /^(?:假日|週末|例假日)$/.test(w) ? [6, 7] : ALL_DAYS);

const WEEKDAY_SPEC = '週[一二三四五六日天](?:\\s*(?:-|至|到|、|,|，|/|及|和|與)?\\s*週?[一二三四五六日天])*';
const NAMED_SPEC = '每天|每日|天天|全年無休|平日|假日|週末|例假日';
// 每個月的（v1.901）：「每個月10號20號30號」「每月10、20、30日」「每月1-5號」；最後一個要寫「號」或「日」（不然「每月10號 12-18點」的 12 會被當成日期）
const MONTHLY = '每(?:個)?月(?:的)?\\s*';
const DATE_ITEM = '\\d{1,2}(?:\\s*(?:-|至|到)\\s*\\d{1,2})?';
const LIST_SEP = '[、,，和及與跟/]';
const DATES_SPEC = `(?:${DATE_ITEM}\\s*(?:[號日]\\s*(?:${LIST_SEP}\\s*)?|${LIST_SEP}\\s*))*${DATE_ITEM}\\s*[號日]`;
// 「每月第一個週六」「每月第二、四個週日」「每月第1週的週三」「每月最後一個週一」
const NTH = '[一二三四五1-5]';
const NTH_SPEC = `(?:第\\s*${NTH}(?:\\s*${LIST_SEP}\\s*(?:第\\s*)?${NTH})*\\s*(?:個|週)?|最後\\s*一?\\s*個?)\\s*(?:的)?\\s*${WEEKDAY_SPEC}`;
const NTH_NUM: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };

/** 「每個月10號20號30號」「每月第一、三個週六」「每月最後一個週一」：展開成每月的代碼 */
function monthDaysOf(spec: string): number[] {
  const rest = spec.replace(/^每(?:個)?月(?:的)?\s*/, '');
  const out = new Set<number>();
  const wd = /週/.exec(rest);
  if (wd) {
    const weekdays = daysOf(rest.slice(wd.index));
    const head = rest.slice(0, wd.index);
    const nths = /^最後/.test(head) ? [LAST_NTH] : [...head.matchAll(/[一二三四五1-5]/g)].map((m) => NTH_NUM[m[0]] ?? Number(m[0]));
    for (const n of nths) for (const w of weekdays) out.add(nthCode(n, w));
  } else {
    for (const m of rest.matchAll(/(\d{1,2})(?:\s*(?:-|至|到)\s*(\d{1,2}))?/g)) {
      const a = Number(m[1]);
      const b = m[2] ? Number(m[2]) : a;
      for (let d = a; d <= b && b - a < 31; d++) if (d >= 1 && d <= 31) out.add(dateCode(d));
    }
  }
  return [...out].sort((x, y) => x - y);
}
const AMPM = '(?:上午|早上|中午|下午|晚上|凌晨|午夜|AM|am|PM|pm)?';
const TIME = `${AMPM}\\s*\\d{1,2}(?:\\s*[:.]\\s*\\d{2}|\\d{2})?\\s*(?:點|時)?\\s*半?`;
const TOKEN = new RegExp(
  [
    `(?<month>${MONTHLY}(?:${DATES_SPEC}|${NTH_SPEC}))`,
    `(?<days>${WEEKDAY_SPEC}|${NAMED_SPEC})`,
    `(?<h24>24\\s*(?:小時|hr|HR|h|H))`,
    // 電話號碼（02-2345-6789）不算
    `(?<range>(?<!\\d)${TIME}\\s*(?:-|至|到)\\s*${TIME}(?![\\d-]))`,
    `(?<closed>(?:公休|店休|休息|午休|不營業|休假|休館|休)日?)`,
  ].join('|'),
  'g',
);

/** 「下午 2 點」「14:30」「1430」「9 點半」「午夜12:00」換成分鐘；看不懂是 null */
function minutesOf(text: string): number | null {
  const m = /^(上午|早上|中午|下午|晚上|凌晨|午夜|AM|am|PM|pm)?\s*(\d{1,2})(?:\s*[:.]\s*(\d{2})|(\d{2}))?\s*(?:點|時)?\s*(半)?$/.exec(text.trim());
  if (!m) return null;
  let h = Number(m[2]);
  const min = m[5] ? 30 : Number(m[3] ?? m[4] ?? 0);
  if (h > 30 || min > 59) return null;
  const ap = (m[1] ?? '').toLowerCase();
  if ((ap === '下午' || ap === '晚上' || ap === 'pm') && h < 12) h += 12;
  else if (ap === '晚上' && h === 12) h = 24;
  else if (ap === '中午' && h < 6) h += 12;
  // Google 地圖中文版寫到半夜是「午夜12:00」（2026-11-30 使用者貼的）：0 點，當結束時照開到隔天算（24:00）
  else if ((ap === '午夜' || ap === '凌晨') && h === 12) h = 0;
  return h * 60 + min;
}

/** 「11:00-20:00」拆成開始、結束（分鐘）；結束不比開始晚就是開到隔天 */
function rangeOf(text: string): [number, number] | null {
  const parts = text.trim().split(/\s*(?:-|至|到)\s*/);
  if (parts.length !== 2) return null;
  const from = minutesOf(parts[0]);
  let to = minutesOf(parts[1]);
  if (from === null || to === null || from >= 1440) return null;
  // 「晚上 6 點到 10 點」：後面沒寫上午、晚上，照前面的
  if (to <= from && to < 720 && /^(?:下午|晚上|pm)/i.test(parts[0].trim()) && !/^(?:上午|早上|凌晨|午夜|am)/i.test(parts[1].trim())) to += 720;
  if (to <= from) to += 1440;
  if (to - from > 1440) return null;
  return [from, to];
}

/** 從時段裡扣掉休息時間（午休） */
function subtract(ranges: Array<[number, number]>, cut: [number, number]): Array<[number, number]> {
  return ranges.flatMap(([a, b]): Array<[number, number]> => {
    if (cut[1] <= a || cut[0] >= b) return [[a, b]];
    const out: Array<[number, number]> = [];
    if (cut[0] > a) out.push([a, cut[0]]);
    if (cut[1] < b) out.push([cut[1], b]);
    return out;
  });
}

type Tok = { at: number; end: number } & ({ kind: 'days'; days: number[] } | { kind: 'range'; range: [number, number] } | { kind: 'closed'; word: string });

/**
 * Google 地圖複製下來的營業時間（v1.880 使用者說回報營業時間錯誤要看得懂）：每天一個「星期幾」接著時段或「休息」，
 * 例如「星期一\n休息\n\n星期三\n16:00–23:00」（換行被壓成空格、貼進單行輸入框連在一起也一樣）。
 * 整段都是這種寫法才整理成「週一公休，週三 16:00–23:00」再讀（「休息」在這裡是那天不開，不是中間休息；一天兩段時間接起來）；
 * 不是的原樣回傳
 */
// Google 地圖中文版的時間前面寫上午、下午、晚上（「上午11:30 – 下午2:30」，2026-11-30 使用者貼的），也有 24 小時制的「16:00–23:00」
const DAY_TIME = '(?:上午|早上|中午|下午|晚上|凌晨|午夜)?\\s*\\d{1,2}:\\d{2}';
const DAY_RANGE = `${DAY_TIME}\\s*[–\\-~～—]\\s*${DAY_TIME}`;
const DAY_ENTRY = new RegExp(`(?:星期|禮拜|礼拜|週|周)([一二三四五六日天])\\s*(休息|公休|店休|休假|不營業|24\\s*小時營業|(?:${DAY_RANGE}\\s*[、,，]?\\s*)+)`, 'g');
const DAY_RANGE_RE = new RegExp(DAY_RANGE, 'g');
// 看不見的字元：Google 地圖網頁上的小圖示是私用區字元，複製下來夾在每天後面（2026-11-30 使用者貼的每天後面都有 U+E14D，週日休息因此沒讀出來）；
// 還有零寬字元、文字方向標記。先拿掉再讀
const INVISIBLE = /[\ue000-\uf8ff\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
export const stripInvisible = (s: string): string => s.replace(INVISIBLE, '');
/** 營業時間最多幾個字：Google 地圖中文版一週兩段的（上午、下午寫法）可以到 300 字左右 */
export const HOURS_TEXT_MAX = 500;
export function joinDayLines(text: string): string {
  const raw = stripInvisible(text);
  const entries = [...raw.matchAll(DAY_ENTRY)];
  if (entries.length < 2 || raw.replace(DAY_ENTRY, '').replace(/[\s、,，。;；]/g, '') !== '') return raw;
  // 每天的時段（公休是 null），照星期一到星期日排；時段一律換成 24 小時制「11:30–14:30」
  const byDay = new Map<number, string | null>();
  for (const [, d, v] of entries) {
    if (/^24/.test(v)) byDay.set(DAY_CHAR[d], '24 小時營業');
    else if (!/^\D*\d/.test(v)) byDay.set(DAY_CHAR[d], null);
    else {
      const ranges = [...v.matchAll(DAY_RANGE_RE)].map((m) => rangeOf(m[0].replace(/[–~～—]/g, '-')));
      if (ranges.some((r) => !r)) return raw;
      byDay.set(DAY_CHAR[d], (ranges as Array<[number, number]>).map(([a, b]) => rangeText(a, b)).join('、'));
    }
  }
  return groupDays(byDay);
}

const DAY_NAME = ['', '一', '二', '三', '四', '五', '六', '日'];
/**
 * 每天的時段寫成好讀的一句（2026-11-30 使用者說營業時間不要直接貼回報內容，改成可讀性比較高的說明）：
 * 時段一樣的幾天合起來，「週三至週五 16:00–23:00，週六、週日 15:00–23:00，週一、週二公休」（連續三天以上寫「至」）；
 * 七天都一樣寫「每天」；公休的幾天寫在最後
 */
function groupDays(byDay: Map<number, string | null>): string {
  // 同樣時段的幾天放一起（照第一天排），不連續的也合起來
  const byValue = new Map<string | null, number[]>();
  for (const d of [...byDay.keys()].sort((a, b) => a - b)) {
    const v = byDay.get(d) ?? null;
    byValue.set(v, [...(byValue.get(v) ?? []), d]);
  }
  const all = byValue.size === 1 ? [...byValue.entries()][0] : null;
  if (all && all[0] && all[1].length === 7) return `每天 ${all[0]}`;
  // 連續三天以上寫「週三至週五」，其他一天一天寫
  const name = (ds: number[]): string => {
    const runs: number[][] = [];
    for (const d of ds) {
      const r = runs.at(-1);
      if (r && r.at(-1) === d - 1) r.push(d);
      else runs.push([d]);
    }
    return runs.map((r) => (r.length >= 3 ? `週${DAY_NAME[r[0]]}至週${DAY_NAME[r.at(-1)!]}` : r.map((d) => `週${DAY_NAME[d]}`).join('、'))).join('、');
  };
  const out = [...byValue.entries()].filter(([v]) => v).map(([v, ds]) => `${name(ds)} ${v}`);
  const closed = byValue.get(null);
  if (closed?.length) out.push(`${name(closed)}公休`);
  return out.join('，');
}

const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** 一個時段「11:30–14:30」，開到半夜寫「18:00–02:00」，到 12 點寫「24:00」 */
const rangeText = (a: number, b: number): string => `${hhmm(a)}–${b === 1440 ? '24:00' : hhmm(b % 1440)}`;

/**
 * 讀好的每週時段寫回好讀的說明（回報的人、管理者改的營業時間存這個，不存原文）：
 * 「週二至週日 11:00–20:00，週一公休」「每天 24 小時營業」，開到半夜以後寫「18:00–02:00」
 */
export function formatHours(open: OpenSlot[]): string {
  const slotsText = (slots: OpenSlot[]): string | null =>
    slots.length === 0
      ? null
      : [...new Set([...slots].sort((a, b) => a[1] - b[1]).map(([, a, b]) => (a === 0 && b === 1440 ? '24 小時營業' : rangeText(a, b))))].join('、');
  const out: string[] = [];
  // 有每個月的時段（v1.901）：每週沒開的那幾天不寫「公休」（那幾天每個月的還是可能開）；只有每個月的不寫每週
  const monthlyOpen = open.some((s) => s[0] > 7 && s[2] > s[1]);
  if (open.some((s) => s[0] <= 7)) {
    const byDay = new Map<number, string | null>();
    for (let d = 1; d <= 7; d++) {
      const v = slotsText(open.filter((s) => s[0] === d));
      if (v !== null || !monthlyOpen) byDay.set(d, v);
    }
    out.push(groupDays(byDay));
  }
  // 每個月的：時段一樣的幾天放一起，公休的寫在最後
  const byValue = new Map<string | null, number[]>();
  for (const c of [...new Set(open.filter((s) => s[0] > 7).map((s) => s[0]))].sort((a, b) => a - b)) {
    const v = slotsText(open.filter((s) => s[0] === c && s[2] > s[1]));
    byValue.set(v, [...(byValue.get(v) ?? []), c]);
  }
  for (const [v, codes] of byValue) if (v) out.push(`${monthDaysText(codes)} ${v}`);
  const closedCodes = byValue.get(null);
  if (closedCodes) out.push(`${monthDaysText(closedCodes)}公休`);
  return out.join('，');
}

const NTH_NAME = ['', '一', '二', '三', '四', '五'];
/** 每個月的那幾天寫成「每月 10、20、30 號」「每月 1–5 號」「每月第一、三個週六」「每月最後一個週一」，好幾種用「、」連起來 */
function monthDaysText(codes: number[]): string {
  const parts: string[] = [];
  const runs: number[][] = [];
  for (const d of codes.filter((c) => c < 200).map((c) => c - 100)) {
    const r = runs.at(-1);
    if (r && r.at(-1) === d - 1) r.push(d);
    else runs.push([d]);
  }
  if (runs.length > 0) parts.push(`每月 ${runs.map((r) => (r.length >= 3 ? `${r[0]}–${r.at(-1)}` : r.join('、'))).join('、')} 號`);
  // 同一個星期幾的放一起：「每月第一、三個週六」；最後一個另外寫
  const byWeekday = new Map<number, number[]>();
  for (const c of codes.filter((c) => c > 200)) byWeekday.set(c % 10, [...(byWeekday.get(c % 10) ?? []), Math.floor((c - 200) / 10)]);
  for (const [w, nths] of byWeekday) {
    const regular = nths.filter((n) => n !== LAST_NTH);
    if (regular.length > 0) parts.push(`每月第${regular.map((n) => NTH_NAME[n]).join('、')}個週${DAY_NAME[w]}`);
    if (nths.includes(LAST_NTH)) parts.push(`每月最後一個週${DAY_NAME[w]}`);
  }
  return parts.join('、');
}

/**
 * 讀營業時間。寫了星期幾的那一段照那幾天；沒寫星期幾的時段是其他天都這樣（扣掉公休的、另外寫了的）。
 * 「週一公休」「公休日：週一」那幾天不開；「14:00-17:00 休息」「午休 14:00-17:00」從時段裡扣掉。
 * 讀不出任何時段（只寫「週一公休」、「營業到賣完」）回傳 null
 */
export function parseHours(raw: string | null | undefined): OpenSlot[] | null {
  if (!raw) return null;
  const text = normalize(joinDayLines(raw));
  const toks: Tok[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const g = m.groups ?? {};
    const at = m.index ?? 0;
    const end = at + m[0].length;
    if (g.month) {
      const days = monthDaysOf(g.month);
      if (days.length > 0) toks.push({ at, end, kind: 'days', days });
    } else if (g.days) toks.push({ at, end, kind: 'days', days: g.days.startsWith('週') ? daysOf(g.days) : namedDays(g.days) });
    else if (g.h24) toks.push({ at, end, kind: 'range', range: [0, 1440] });
    else if (g.range) {
      const r = rangeOf(g.range);
      if (r) toks.push({ at, end, kind: 'range', range: r });
    } else if (g.closed) toks.push({ at, end, kind: 'closed', word: g.closed });
  }
  // 用「、」「和」連在一起的幾種天合成一個（「每月 1 號、每月第一個週六」「平日、週六」）
  for (let i = toks.length - 1; i > 0; i--) {
    const a = toks[i - 1];
    const b = toks[i];
    if (a.kind === 'days' && b.kind === 'days' && /^\s*[、,，和及與跟/]\s*$/.test(text.slice(a.end, b.at))) {
      toks.splice(i - 1, 2, { at: a.at, end: b.end, kind: 'days', days: [...new Set([...a.days, ...b.days])].sort((x, y) => x - y) });
    }
  }
  const own = new Map<number, Array<[number, number]>>();
  const generic: Array<[number, number]> = [];
  const closed = new Set<number>();
  const breaks: Array<{ days: number[] | null; range: [number, number] }> = [];
  let days: number[] | null = null;
  let closedNext = false;
  let breakNext = false;
  /** 上一個放進去的時段（後面寫「休息」時改成休息時間） */
  let last: { days: number[] | null; range: [number, number] } | null = null;
  const between = (a: Tok | undefined, b: Tok | undefined): string => (a && b ? text.slice(a.end, b.at) : '');
  for (const [i, t] of toks.entries()) {
    const prev = toks[i - 1];
    const next = toks[i + 1];
    // 中間隔了句號、分號、換行，前面的星期幾不再算
    if (days && prev && /[。；;\n]/.test(between(prev, t))) days = null;
    if (t.kind === 'days') {
      if (closedNext) {
        for (const d of t.days) closed.add(d);
        closedNext = false;
        days = null;
      } else days = t.days;
      continue;
    }
    if (t.kind === 'closed') {
      const breakWord = /^(?:休息|午休)$/.test(t.word);
      if (days && prev?.kind === 'days' && /^[\s:]*$/.test(between(prev, t))) {
        for (const d of days) closed.add(d);
        days = null;
      } else if (/日$/.test(t.word) || /^\s*:?\s*(?:為|是)?\s*每?(?:週|(?:個)?月)/.test(text.slice(t.end))) closedNext = true;
      // 「午休 14:00-17:00」寫在前面的優先，其次「12:00-13:00 休息」寫在後面的
      else if (breakWord && next?.kind === 'range' && /^[\s:]*$/.test(between(t, next))) breakNext = true;
      else if (breakWord && prev?.kind === 'range' && last && /^[\s,，、]*$/.test(between(prev, t))) {
        const target = last.days ? last.days.map((d) => own.get(d)) : [generic];
        for (const list of target) {
          const k = list?.indexOf(last.range) ?? -1;
          if (list && k >= 0) list.splice(k, 1);
        }
        breaks.push(last);
        last = null;
      }
      continue;
    }
    closedNext = false;
    if (breakNext) {
      breaks.push({ days, range: t.range });
      breakNext = false;
      continue;
    }
    if (days) for (const d of days) own.set(d, [...(own.get(d) ?? []), t.range]);
    else generic.push(t.range);
    last = { days, range: t.range };
  }
  // 每個月的（v1.901）：寫了「每月」卻讀不出哪幾天（「每月不定期」「每月最後一天」）不猜，不然會當成每天都開
  const monthly = [...new Set(toks.flatMap((t) => (t.kind === 'days' ? t.days.filter((d) => d > 7) : [])))].filter((d) => !closed.has(d));
  if (/每(?:個)?月/.test(text) && !toks.some((t) => t.kind === 'days' && t.days.some((d) => d > 7))) return null;
  // 只寫了每個月哪幾天、沒寫星期幾，每個月的那幾天也沒有自己的時段：沒指定哪幾天的時段是那幾天的
  // （「12:00-18:00 每月10、20、30號」），不是每天；「11:00-20:00，每月第一個週六 10:00-12:00」的 11:00-20:00 還是每天
  const weeklyOpen = toks.some((t) => t.kind === 'days' && t.days.some((d) => d <= 7 && !closed.has(d)));
  const onlyMonthly = monthly.length > 0 && !weeklyOpen && monthly.every((d) => !own.has(d));
  const out: OpenSlot[] = [];
  for (const d of [...(onlyMonthly ? [] : ALL_DAYS), ...monthly]) {
    if (closed.has(d)) continue;
    let ranges = own.get(d) ?? (d <= 7 || onlyMonthly ? generic : []);
    for (const b of breaks) if (!b.days || b.days.includes(d)) ranges = subtract(ranges, b.range);
    for (const [from, to] of ranges) out.push([d, from, to]);
  }
  if (out.length === 0) return null;
  // 每個月公休的那幾天（「每月最後一個週一公休」）：記成 [代碼, 0, 0]，雷達那天不算開
  for (const d of [...closed].filter((c) => c > 7).sort((a, b) => a - b)) out.push([d, 0, 0]);
  return out;
}

/** 存起來的時段（events.extra.open）讀回來：壞掉的那一筆不要 */
export function cleanSlots(v: unknown): OpenSlot[] | null {
  if (!Array.isArray(v)) return null;
  const out = v.filter(
    (s): s is OpenSlot =>
      Array.isArray(s) &&
      s.length === 3 &&
      isDayCode(s[0]) &&
      Number.isInteger(s[1]) &&
      Number.isInteger(s[2]) &&
      ((s[0] > 7 && s[1] === 0 && s[2] === 0) || (s[1] >= 0 && s[1] < 1440 && s[2] > s[1] && s[2] - s[1] <= 1440)),
  );
  return out.length > 0 ? out.slice(0, 40) : null;
}
