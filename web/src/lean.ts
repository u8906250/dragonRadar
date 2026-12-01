/**
 * 政黨雷達「藍綠」（2026-12-01 使用者說針對台北新北特別藍或綠的里做分析，選了做進政黨雷達）：臺北市、新北市各里
 * 2012～2026 總統、市長選舉綠（民進黨）、藍（國民黨）的得票（election-lean.ts）。
 * 都只看綠、藍兩黨的票（綠占兩黨票的比例）：2024 柯文哲、2022 黃珊珊這種第三人分走的票不算，
 * 不然有第三人的那一次每一里看起來都比較不藍不綠。
 * 兩種看法（v1.912 使用者說三種不容易懂，選了減成兩種、說明改白話）：藍綠地圖（四次總統平均）、2026 轉向（2026 市長比 2022 市長）；
 * 每次都綠贏、都藍贏還是有時綠有時藍，點一里寫一句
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
  /** 2026 市長比 2022 市長，綠占兩黨票的比例多了多少（正是變綠） */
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
  const shift = share[I2026] !== null && share[I2022] !== null ? share[I2026]! - share[I2022]! : null;
  return { code, city, votes, share, deep, steady, shift, small: (votes[I2024]?.[2] ?? 0) < LEAN_MIN_VOTES };
}

export interface LeanPaint {
  side: 'green' | 'blue';
  /** 0～1：越大越深 */
  strength: number;
}
/** 藍綠地圖：一邊 75% 以上最深 */
export const DEEP_FULL = 0.25;
/** 2026 轉向：變 15 個百分點以上最深 */
export const SHIFT_FULL = 0.15;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** 這一里在這一種看法塗什麼（沒有資料不塗） */
export function leanPaint(v: LeanVillage, mode: LeanMode): LeanPaint | null {
  if (mode === 'shift') return v.shift === null ? null : { side: v.shift >= 0 ? 'green' : 'blue', strength: clamp01(Math.abs(v.shift) / SHIFT_FULL) };
  return v.deep === null ? null : { side: v.deep >= 0.5 ? 'green' : 'blue', strength: clamp01(Math.abs(v.deep - 0.5) / DEEP_FULL) };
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
/** 「臺北市士林區」（里名另外接） */
export const townName = (code: string): string => `${LEAN_CITIES[code.slice(0, 5)]?.name ?? ''}${LEAN_TOWNS[code.slice(0, 8)] ?? ''}`;
/** 一次選舉的名稱：「2024 總統」「2026 市長」 */
export const electionName = (i: number): string => `${LEAN_ELECTIONS[i].year} ${LEAN_ELECTIONS[i].kind === 'president' ? '總統' : '市長'}`;

// ---- 為什麼這麼藍或綠（使用者選的）：各里的背景（內政部、財政部的開放資料，election-lean.ts LEAN_WHY）----
export type WhyKey = 'uni' | 'income' | 'old' | 'young' | 'indig';
/** 背景的幾項（LEAN_WHY 的第幾個；比例存的是千分之幾，所得是千元）；more、less 是比較時的說法 */
export const WHY_FACTORS: ReadonlyArray<{ key: WhyKey; label: string; more: string; less: string; at: number }> = [
  { key: 'uni', label: '大學畢業', more: '比較多', less: '比較少', at: 3 },
  { key: 'income', label: '所得中位數', more: '比較高', less: '比較低', at: 4 },
  { key: 'old', label: '65 歲以上', more: '比較多', less: '比較少', at: 1 },
  { key: 'young', label: '20～39 歲', more: '比較多', less: '比較少', at: 2 },
  { key: 'indig', label: '原住民', more: '比較多', less: '比較少', at: 5 },
];
/** 一里的背景（沒有那一項是 null；比例是 0～1，所得是千元） */
export function whyOf(code: string): Record<WhyKey, number | null> | null {
  const w = LEAN_WHY[code];
  if (!w) return null;
  const out = {} as Record<WhyKey, number | null>;
  for (const f of WHY_FACTORS) out[f.key] = w[f.at] < 0 ? null : f.key === 'income' ? w[f.at] : w[f.at] / 1000;
  return out;
}
/** 「52%」「69 萬」「0.8%」 */
export function whyText(key: WhyKey, x: number): string {
  if (key === 'income') return `${Math.round(x / 10)} 萬`;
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
  /** 跟 value 的相關係數（各里，不列排行的里不算）：畫面上不寫，用來決定哪幾項差得明顯 */
  r: number;
  /** value 最大的五分之一里、最小的五分之一里，這一項的平均 */
  top: number;
  bottom: number;
}
/** 一個市照 value（例如綠占兩黨票）排，各項背景在兩頭的五分之一里差多少 */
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
    return [{ key: f.key, r: pearson(pairs.map((p) => p.x), pairs.map((p) => p.y)), top: mean(pairs.slice(0, q)), bottom: mean(pairs.slice(-q)) }];
  });
}
/** 相關係數 0.4 以上才說「差在這裡」，0.2 以下說差不多 */
export const R_CLEAR = 0.4;
export const R_WEAK = 0.2;
/**
 * 白話說兩頭的里差在哪（不寫相關係數，使用者說要簡單）：「最藍的里，大學畢業的比較多（52%，最綠的里 37%）；年齡差不多」。
 * 每一項說比較大的那一邊；top、bottom 是兩頭的名稱（「最綠的里」「最藍的里」）
 */
export function whyPlain(stats: WhyStat[], top: string, bottom: string): string {
  const sorted = [...stats].sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  const clear = sorted
    .filter((s) => Math.abs(s.r) >= R_CLEAR)
    .map((s) => {
      const f = WHY_FACTORS.find((x) => x.key === s.key)!;
      const [hi, lo, hiName, loName] = s.top >= s.bottom ? [s.top, s.bottom, top, bottom] : [s.bottom, s.top, bottom, top];
      return `${hiName}，${f.label}${f.key === 'income' ? '' : '的'}${f.more}（${whyText(s.key, hi)}，${loName} ${whyText(s.key, lo)}）`;
    });
  const same = sorted.filter((s) => Math.abs(s.r) < R_WEAK).map((s) => WHY_FACTORS.find((x) => x.key === s.key)!.label);
  return [...clear, ...(same.length ? [`${same.join('、')}差不多`] : [])].join('；');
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

// ---- 2026 轉向是怎麼來的（2026-12-01 使用者問能不能分析轉向的原因，說放進雷達）----
type Side = 'green' | 'blue';
/** 那一次市長選舉的現任：上一屆市長選舉同一邊、同一個人當選，這次又選（2018 臺北市長是柯文哲當選，2022 沒有現任） */
export function incumbent(city: string, i: number): Side | null {
  const e = LEAN_CITIES[city]?.elections[i];
  const prev = LEAN_CITIES[city]?.elections[idx(LEAN_ELECTIONS[i].year - 4)];
  if (!e || !prev || LEAN_ELECTIONS[i].kind !== 'mayor') return null;
  const [g, b] = prev.votes;
  const third = prev.third?.[1] ?? 0;
  const won: Side | null = g > b && g > third ? 'green' : b > g && b > third ? 'blue' : null;
  return won === 'green' && prev.green === e.green ? 'green' : won === 'blue' && prev.blue === e.blue ? 'blue' : null;
}
export interface ShiftStory {
  /** 2022、2026 全市的 [綠, 藍, 第三人（綠藍以外加起來）, 有效票] */
  before: [number, number, number, number];
  after: [number, number, number, number];
  names: { green: [string, string]; blue: [string, string]; third: string | null };
  /** 2024 總統、2026 市長綠占兩黨票，2026 比 2024 藍的里占幾成 */
  vs2024: { share24: number; share26: number; bluer: number } | null;
  /** 列進來的里（票數不太少、兩次都對得上）裡：藍的票變少、綠的票變多的里數 */
  n: number;
  blueFell: number;
  greenRose: number;
  /** 投票數多最多、最少的五分之一里：有效票、綠、藍的票各比自己 2022 多了幾成（平均；0.27 是多 27%，負的是少了） */
  growth: { top: [number, number, number]; bottom: [number, number, number] };
  /** 2022 第三人得票比例跟轉綠的相關（2022 第三人有一成以上才算，不然 null） */
  thirdR: number | null;
  /** 各區 2022、2026 綠占兩黨票（照轉綠多到少） */
  districts: Array<{ name: string; before: number; after: number }>;
  /** 2022、2026 的現任 */
  incumbent: [Side | null, Side | null];
}
/** 一個市 2026 市長比 2022 的變化是怎麼來的（只看票數的淨增減，看不出誰換邊、誰沒去投） */
export function shiftStory(city: string): ShiftStory | null {
  const I22 = idx(2022);
  const e22 = LEAN_CITIES[city]?.elections[I22];
  const e26 = LEAN_CITIES[city]?.elections[I2026];
  if (!e22 || !e26) return null;
  const four = (v: [number, number, number]): [number, number, number, number] => [v[0], v[1], v[2] - v[0] - v[1], v[2]];
  const c24 = cityShare(city, I2024);
  const c26 = cityShare(city, I2026);
  const vs = leanVillages().filter((v) => v.city === city && !v.small && v.votes[I22] && v.votes[I2026]);
  const with24 = vs.filter((v) => v.share[I2024] !== null && v.share[I2026] !== null);
  const rate = (v: LeanVillage, k: number): number => (v.votes[I22]![k] > 0 ? v.votes[I2026]![k] / v.votes[I22]![k] - 1 : 0);
  const byGrowth = [...vs].sort((a, b) => rate(b, 2) - rate(a, 2));
  const q = Math.max(1, Math.round(vs.length / 5));
  const mean = (list: LeanVillage[], k: number): number => list.reduce((s, v) => s + rate(v, k), 0) / list.length;
  const part = (list: LeanVillage[]): [number, number, number] => [mean(list, 2), mean(list, 0), mean(list, 1)];
  const third22 = e22.votes[2] - e22.votes[0] - e22.votes[1];
  const withShift = vs.filter((v) => v.shift !== null);
  // 各區照全部的里加（票數少的里也算）
  const towns = new Map<string, [number, number, number, number]>();
  for (const v of leanVillages().filter((x) => x.city === city && x.votes[I22] && x.votes[I2026])) {
    const k = v.code.slice(0, 8);
    const t = towns.get(k) ?? [0, 0, 0, 0];
    t[0] += v.votes[I22]![0];
    t[1] += v.votes[I22]![1];
    t[2] += v.votes[I2026]![0];
    t[3] += v.votes[I2026]![1];
    towns.set(k, t);
  }
  return {
    before: four(e22.votes),
    after: four(e26.votes),
    names: { green: [e22.green, e26.green], blue: [e22.blue, e26.blue], third: e22.third && e22.third[1] / e22.votes[2] >= 0.1 ? e22.third[0] : null },
    vs2024: c24 !== null && c26 !== null && with24.length ? { share24: c24, share26: c26, bluer: with24.filter((v) => v.share[I2026]! < v.share[I2024]!).length / with24.length } : null,
    n: vs.length,
    blueFell: vs.filter((v) => v.votes[I2026]![1] < v.votes[I22]![1]).length,
    greenRose: vs.filter((v) => v.votes[I2026]![0] > v.votes[I22]![0]).length,
    growth: { top: part(byGrowth.slice(0, q)), bottom: part(byGrowth.slice(-q)) },
    thirdR:
      third22 / e22.votes[2] >= 0.1
        ? pearson(
            withShift.map((v) => (v.votes[I22]![2] - v.votes[I22]![0] - v.votes[I22]![1]) / v.votes[I22]![2]),
            withShift.map((v) => v.shift!),
          )
        : null,
    districts: [...towns]
      .map(([k, t]) => ({ name: LEAN_TOWNS[k] ?? k, before: t[0] / (t[0] + t[1]), after: t[2] / (t[2] + t[3]) }))
      .sort((a, b) => b.after - b.before - (a.after - a.before)),
    incumbent: [incumbent(city, I22), incumbent(city, I2026)],
  };
}
