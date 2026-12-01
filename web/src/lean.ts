/**
 * 政黨雷達「藍綠」（2026-12-01 使用者說針對台北新北特別藍或綠的里做分析，選了做進政黨雷達）：臺北市、新北市各里
 * 2012～2026 總統、市長選舉綠（民進黨）、藍（國民黨）的得票（election-lean.ts）。
 * 都只看綠、藍兩黨的票（綠占兩黨票的比例）：2024 柯文哲、2022 黃珊珊這種第三人分走的票不算，
 * 不然有第三人的那一次每一里看起來都比較不藍不綠。
 * 三種看法：深藍深綠（四次總統平均）、一直深／搖擺（每次都綠贏、都藍贏、有時綠有時藍）、2026 變化（2026 市長比 2022 市長）
 */
import { LEAN_CITIES, LEAN_ELECTIONS, LEAN_TOWNS, LEAN_VOTES, LEAN_WHY } from './election-lean';
import type { LeanMode } from './election-years';

export { LEAN_CITIES, LEAN_ELECTIONS, LEAN_TOWNS };

/** 排行不列有效票太少的里（2024 總統不到 300 票，比例一票就差很多） */
export const LEAN_MIN_VOTES = 300;
/** 那一年是第幾次（LEAN_ELECTIONS 的位置） */
export const idx = (year: number): number => LEAN_ELECTIONS.findIndex((e) => e.year === year);
/** 四次總統 */
export const PRESIDENT_IDX = LEAN_ELECTIONS.flatMap((e, i) => (e.kind === 'president' ? [i] : []));
const I2012 = idx(2012);
const I2016 = idx(2016);
const I2020 = idx(2020);
const I2022 = idx(2022);
const I2024 = idx(2024);
const I2026 = idx(2026);

/** 綠占兩黨票的比例 */
const twoParty = (g: number, b: number): number | null => (g + b > 0 ? g / (g + b) : null);
/** 全市那一次綠占兩黨票的比例（沒有綠或藍的候選人是 null） */
export function cityShare(city: string, i: number): number | null {
  const e = LEAN_CITIES[city]?.elections[i];
  return e ? twoParty(e.votes[0], e.votes[1]) : null;
}
/** 算「每次都綠贏、都藍贏」的那幾次：總統，加上綠、藍是全市前兩名的市長（2018 臺北市長民進黨第三，不算） */
export const coreIdx = (city: string): number[] => LEAN_ELECTIONS.flatMap((e, i) => (LEAN_CITIES[city]?.elections[i] && (e.kind === 'president' || LEAN_CITIES[city].elections[i]!.top2) ? [i] : []));

export interface LeanVillage {
  code: string;
  /** 縣市代碼（63000 臺北市、65000 新北市） */
  city: string;
  /** 每一次的 [綠, 藍, 有效票]（對不上這一里是 null） */
  votes: Array<[number, number, number] | null>;
  /** 每一次綠占兩黨票的比例 */
  share: Array<number | null>;
  /** 四次總統綠占兩黨票的比例平均（少一次以上是 null） */
  deep: number | null;
  /** 每次都綠贏、每次都藍贏、有時綠有時藍 */
  steady: 'green' | 'blue' | 'swing' | null;
  /** 越來越綠（正）還是越來越藍（負）：2020、2024 比全市綠多少的平均 − 2012、2016 的平均 */
  trend: number | null;
  /** 2026 市長比 2022 市長，綠占兩黨票的比例多了多少（正是轉綠） */
  shift: number | null;
  /** 有效票太少，不列排行 */
  small: boolean;
}

export function leanVillage(code: string, row: number[]): LeanVillage {
  const city = code.slice(0, 5);
  const votes = LEAN_ELECTIONS.map((_, i): [number, number, number] | null => (row[i * 3 + 2] > 0 ? [row[i * 3], row[i * 3 + 1], row[i * 3 + 2]] : null));
  const share = votes.map((v) => (v ? twoParty(v[0], v[1]) : null));
  const pres = PRESIDENT_IDX.map((i) => share[i]);
  const deep = pres.every((s) => s !== null) ? (pres as number[]).reduce((a, b) => a + b, 0) / pres.length : null;
  const core = coreIdx(city).map((i) => votes[i]);
  const steady = core.some((v) => !v) ? null : core.every((v) => v![0] > v![1]) ? 'green' : core.every((v) => v![1] > v![0]) ? 'blue' : 'swing';
  const rel = (i: number): number | null => {
    const s = share[i];
    const c = cityShare(city, i);
    return s === null || c === null ? null : s - c;
  };
  const r = [I2012, I2016, I2020, I2024].map(rel);
  const trend = r.every((x) => x !== null) ? ((r[2]! + r[3]!) - (r[0]! + r[1]!)) / 2 : null;
  const shift = share[I2026] !== null && share[I2022] !== null ? share[I2026]! - share[I2022]! : null;
  return { code, city, votes, share, deep, steady, trend, shift, small: (votes[I2024]?.[2] ?? 0) < LEAN_MIN_VOTES };
}

/** 全市 2026 比 2022 轉綠多少 */
export const cityShift = (city: string): number | null => {
  const a = cityShare(city, I2026);
  const b = cityShare(city, I2022);
  return a === null || b === null ? null : a - b;
};

export interface LeanPaint {
  side: 'green' | 'blue' | 'swing';
  /** 0～1：越大越深 */
  strength: number;
}
/** 深藍深綠：綠占兩黨票 75% 以上（藍 75% 以上）最深 */
export const DEEP_FULL = 0.25;
/** 2026 變化：轉 15 個百分點以上最深 */
export const SHIFT_FULL = 0.15;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** 這一里在這一種看法塗什麼（沒有資料不塗） */
export function leanPaint(v: LeanVillage, mode: LeanMode): LeanPaint | null {
  if (mode === 'shift') return v.shift === null ? null : { side: v.shift >= 0 ? 'green' : 'blue', strength: clamp01(Math.abs(v.shift) / SHIFT_FULL) };
  if (v.deep === null) return null;
  const depth = clamp01(Math.abs(v.deep - 0.5) / DEEP_FULL);
  if (mode === 'deep') return { side: v.deep >= 0.5 ? 'green' : 'blue', strength: depth };
  if (!v.steady) return null;
  // 每次都同一邊的照深淺（至少中等，才看得出跟搖擺的分開）；搖擺的一樣深
  return v.steady === 'swing' ? { side: 'swing', strength: 0.45 } : { side: v.steady, strength: 0.35 + 0.65 * depth };
}

/** 各里（排好代碼） */
let all: LeanVillage[] | null = null;
export const leanVillages = (): LeanVillage[] => (all ??= Object.entries(LEAN_VOTES).map(([code, row]) => leanVillage(code, row)));

/** 一個市照某個值排的里（不列有效票太少、沒有這個值的），大的在前 */
export function ranked(city: string, value: (v: LeanVillage) => number | null): LeanVillage[] {
  return leanVillages()
    .filter((v) => v.city === city && !v.small && value(v) !== null)
    .sort((a, b) => value(b)! - value(a)!);
}

/** 「綠 62%」「藍 55%」：兩黨票裡多的那一邊 */
export const sideText = (share: number): string => (share >= 0.5 ? `綠 ${Math.round(share * 100)}%` : `藍 ${Math.round((1 - share) * 100)}%`);
/** 「+3.2」「−1.5」個百分點 */
export const pointsText = (d: number): string => `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)}`;
/** 「臺北市士林區」（里名另外接） */
export const townName = (code: string): string => `${LEAN_CITIES[code.slice(0, 5)]?.name ?? ''}${LEAN_TOWNS[code.slice(0, 8)] ?? ''}`;
/** 一次選舉的名稱：「2024 總統」「2026 市長」 */
export const electionName = (i: number): string => `${LEAN_ELECTIONS[i].year} ${LEAN_ELECTIONS[i].kind === 'president' ? '總統' : '市長'}`;

// ---- 為什麼這麼藍或綠（使用者選的）：各里的背景（內政部、財政部的開放資料，election-lean.ts LEAN_WHY）----
export type WhyKey = 'uni' | 'income' | 'old' | 'young' | 'indig';
/** 背景的幾項（LEAN_WHY 的第幾個；比例存的是千分之幾，所得是千元） */
export const WHY_FACTORS: ReadonlyArray<{ key: WhyKey; label: string; phrase: string; at: number }> = [
  { key: 'uni', label: '大學以上', phrase: '大學以上的比例', at: 3 },
  { key: 'income', label: '所得中位數', phrase: '所得中位數', at: 4 },
  { key: 'old', label: '65 歲以上', phrase: '65 歲以上的比例', at: 1 },
  { key: 'young', label: '20～39 歲', phrase: '20～39 歲的比例', at: 2 },
  { key: 'indig', label: '原住民', phrase: '原住民的比例', at: 5 },
];
/** 一里的背景（沒有那一項是 null；比例是 0～1，所得是千元） */
export function whyOf(code: string): Record<WhyKey, number | null> | null {
  const w = LEAN_WHY[code];
  if (!w) return null;
  const out = {} as Record<WhyKey, number | null>;
  for (const f of WHY_FACTORS) out[f.key] = w[f.at] < 0 ? null : f.key === 'income' ? w[f.at] : w[f.at] / 1000;
  return out;
}
/** 「52%」「69.3 萬」「0.8%」 */
export function whyText(key: WhyKey, x: number): string {
  if (key === 'income') return `${(x / 10).toFixed(1)} 萬`;
  return `${(x * 100).toFixed(key === 'indig' ? 1 : 0)}%`;
}
/** 那一市各里的中間值（跟一里比） */
const medians = new Map<string, number | null>();
export function cityWhyMedian(city: string, key: WhyKey): number | null {
  const k = `${city}|${key}`;
  if (!medians.has(k)) {
    const xs = leanVillages()
      .filter((v) => v.city === city)
      .map((v) => whyOf(v.code)?.[key] ?? null)
      .filter((x): x is number => x !== null)
      .sort((a, b) => a - b);
    medians.set(k, xs.length ? xs[Math.floor(xs.length / 2)] : null);
  }
  return medians.get(k)!;
}
export function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}
export interface WhyStat {
  key: WhyKey;
  label: string;
  phrase: string;
  /** 跟 value 的相關係數（各里，不列排行的里不算） */
  r: number;
  /** value 最大的五分之一里、最小的五分之一里，這一項的平均 */
  top: number;
  bottom: number;
}
/** 一個市照 value（例如綠占兩黨票）排，各項背景跟它的關係 */
export function whyStats(city: string, value: (v: LeanVillage) => number | null): WhyStat[] {
  const rows = ranked(city, value);
  return WHY_FACTORS.flatMap((f): WhyStat[] => {
    const pairs = rows.flatMap((v) => {
      const x = whyOf(v.code)?.[f.key];
      return x === null || x === undefined ? [] : [{ x, y: value(v)! }];
    });
    if (pairs.length < 10) return [];
    const q = Math.max(1, Math.round(pairs.length / 5));
    const mean = (a: typeof pairs): number => a.reduce((s, p) => s + p.x, 0) / a.length;
    return [{ key: f.key, label: f.label, phrase: f.phrase, r: pearson(pairs.map((p) => p.x), pairs.map((p) => p.y)), top: mean(pairs.slice(0, q)), bottom: mean(pairs.slice(-q)) }];
  });
}
/** 相關係數多大算「明顯」「有一點」 */
export const R_CLEAR = 0.4;
export const R_SOME = 0.2;
/** 相關係數「−0.56」 */
export const rText = (r: number): string => `${r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}`;
/** 關係多大：明顯、有一點 */
export const rWord = (r: number): string => (Math.abs(r) >= R_CLEAR ? '明顯' : '有一點');
/**
 * 一句話說關係：「大學以上的比例越高的里越藍（明顯，−0.56）」；more、less 是 value 大、小那一邊的說法（例如「越綠」「越藍」）。
 * 照關係大小排，關係不大的合成一句
 */
export function whySummary(stats: WhyStat[], more: string, less: string): string {
  const sorted = [...stats].sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  const strong = sorted.filter((s) => Math.abs(s.r) >= R_SOME).map((s) => `${s.phrase}越高的里${s.r > 0 ? more : less}（${rWord(s.r)}，${rText(s.r)}）`);
  const weak = sorted.filter((s) => Math.abs(s.r) < R_SOME).map((s) => s.label);
  return [...strong, ...(weak.length ? [`${weak.join('、')}關係不大`] : [])].join('；');
}

/** 一群里各項背景的平均（沒有那一項的不算） */
export function whyMeans(list: LeanVillage[]): Record<WhyKey, number | null> {
  const out = {} as Record<WhyKey, number | null>;
  for (const f of WHY_FACTORS) {
    const xs = list.map((v) => whyOf(v.code)?.[f.key]).filter((x): x is number => x !== null && x !== undefined);
    out[f.key] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  }
  return out;
}
