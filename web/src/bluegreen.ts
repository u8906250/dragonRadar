/**
 * 政黨雷達「藍綠分析」（2026-12-03 使用者說新增藍綠分析到政黨雷達，放上分析結果並說明如何分析）：
 * 2014 年以後（2026-12-03 使用者說加入 2014、2016、2018）的總統、立委政黨票、縣市長，全國票數分成綠、藍兩邊。哪些算綠是使用者一項一項定的，綠以外都算藍。
 * 議員、區域立委無黨籍很多、看不出立場，使用者說拿掉。資料用政黨雷達同一份中選會選舉資料庫的資料，按了才載入
 */
import type { ElectionYear, SeatYear } from './election';

/** 算綠的政黨（中選會資料寫的名稱；同一黨不同年寫法不同的都列） */
export const GREEN_PARTIES: ReadonlyArray<string> = [
  '民主進步黨',
  '時代力量',
  '台灣基進',
  '台灣綠黨',
  '綠黨',
  '社會民主黨',
  '綠黨社會民主黨聯盟',
  '小民參政歐巴桑聯盟',
  '台灣團結聯盟',
  '台聯黨',
  '一邊一國行動黨',
  '喜樂島聯盟',
  '台灣維新',
  '台澎黨',
  '自由台灣黨',
  '台灣獨立黨',
];

/** 算綠的無黨籍：哪一次選舉（BG_ELECTIONS 的 key）、縣市、名字、為什麼 */
export const GREEN_PEOPLE: ReadonlyArray<{ election: string; county: string; name: string; why: string }> = [
  { election: 'mayor-2014', county: '臺北市', name: '柯文哲', why: '民進黨在臺北沒推人、支持他' },
  { election: 'mayor-2014', county: '彰化縣', name: '黃文玲', why: '前台聯立委' },
  { election: 'mayor-2014', county: '新竹市', name: '蔡仁堅', why: '前民進黨新竹市長' },
  { election: 'mayor-2022', county: '桃園市', name: '鄭寶清', why: '前民進黨立委' },
  { election: 'mayor-2022', county: '臺南市', name: '許忠信', why: '前台聯立委、主張台獨' },
  { election: 'mayor-2026', county: '花蓮縣', name: '張峻', why: '民進黨在花蓮沒推人、跟他合作' },
];

interface Row {
  county: string;
  name: string;
  party: string;
  votes: number;
}

export interface BlueGreen {
  key: string;
  label: string;
  green: number;
  blue: number;
  total: number;
}

/** 一個縣市的綠票、全部有效票（縣市長、總統才有）；towns 給雷達拉到那個縣市用 */
export interface CountyBlueGreen {
  code: string;
  name: string;
  green: number;
  total: number;
  towns: Array<{ code: string }>;
}

export type BgKind = 'president' | 'party' | 'mayor';
export interface BgElection extends BlueGreen {
  kind: BgKind;
  year: number;
  counties: CountyBlueGreen[] | null;
}

/** 全國的票（national）和各縣市的票（縣市長、總統才有） */
interface Loaded {
  national: Row[];
  counties: Array<{ code: string; name: string; towns: Array<{ code: string }>; rows: Row[] }> | null;
}
const countyRows = (d: ElectionYear): NonNullable<Loaded['counties']> =>
  d.counties.map((c) => ({ code: c.code, name: c.name, towns: c.towns.map((t) => ({ code: t.code })), rows: c.cands.map(([, name, party, votes]) => ({ county: c.name, name, party, votes })) }));
const president = (d: ElectionYear): Loaded => ({ national: (d.national?.cands ?? []).map(([, name, party, votes]) => ({ county: '', name, party, votes })), counties: countyRows(d) });
const mayor = (d: ElectionYear): Loaded => {
  const counties = countyRows(d);
  return { national: counties.flatMap((c) => c.rows), counties };
};
const party = (d: SeatYear): Loaded => ({ national: (d.national ?? []).map(([, name, votes]) => ({ county: '', name, party: name, votes })), counties: null });

export const BG_ELECTIONS: ReadonlyArray<{ key: string; label: string; kind: BgKind; year: number; load: () => Promise<Loaded> }> = [
  { key: 'mayor-2014', label: '2014 縣市長', kind: 'mayor', year: 2014, load: () => import('./election-2014').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2016', label: '2016 總統', kind: 'president', year: 2016, load: () => import('./election-2016').then((m) => president(m.ELECTION)) },
  { key: 'party-2016', label: '2016 立委政黨票', kind: 'party', year: 2016, load: () => import('./election-party-2016').then((m) => party(m.SEATS)) },
  { key: 'mayor-2018', label: '2018 縣市長', kind: 'mayor', year: 2018, load: () => import('./election-2018').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2020', label: '2020 總統', kind: 'president', year: 2020, load: () => import('./election-2020').then((m) => president(m.ELECTION)) },
  { key: 'party-2020', label: '2020 立委政黨票', kind: 'party', year: 2020, load: () => import('./election-party-2020').then((m) => party(m.SEATS)) },
  { key: 'mayor-2022', label: '2022 縣市長', kind: 'mayor', year: 2022, load: () => import('./election-2022').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2024', label: '2024 總統', kind: 'president', year: 2024, load: () => import('./election-2024').then((m) => president(m.ELECTION)) },
  { key: 'party-2024', label: '2024 立委政黨票', kind: 'party', year: 2024, load: () => import('./election-party-2024').then((m) => party(m.SEATS)) },
  { key: 'mayor-2026', label: '2026 縣市長', kind: 'mayor', year: 2026, load: () => import('./election-2026').then((m) => mayor(m.ELECTION)) },
];

export function isGreen(election: string, r: Row): boolean {
  return GREEN_PARTIES.includes(r.party) || GREEN_PEOPLE.some((p) => p.election === election && p.county === r.county && p.name === r.name);
}

export function tally(key: string, label: string, rows: Row[]): BlueGreen {
  let green = 0;
  let total = 0;
  for (const r of rows) {
    total += r.votes;
    if (isGreen(key, r)) green += r.votes;
  }
  return { key, label, green, blue: total - green, total };
}

/** 綠占有效票的比例 */
export const greenShare = (x: { green: number; total: number }): number => (x.total > 0 ? x.green / x.total : 0);

/** 下一次（2028 總統、政黨票，2030 縣市長）的範圍：同一種選舉兩屆之間綠的比例變動過的最大幅度，加減在最近一次上；不是預測 */
export interface NextRange {
  kind: BgKind;
  year: number;
  last: number;
  swing: number;
  lo: number;
  hi: number;
}
export function nextRange(list: BgElection[], kind: BgKind): NextRange | null {
  const xs = list.filter((e) => e.kind === kind).sort((a, b) => a.year - b.year);
  if (xs.length < 2) return null;
  let swing = 0;
  for (let i = 1; i < xs.length; i++) swing = Math.max(swing, Math.abs(greenShare(xs[i]) - greenShare(xs[i - 1])));
  const lastE = xs[xs.length - 1];
  const last = greenShare(lastE);
  return { kind, year: lastE.year + 4, last, swing, lo: Math.max(0, last - swing), hi: Math.min(1, last + swing) };
}

let loaded: Promise<BgElection[]> | null = null;
/** 每次選舉的結果（第一次按「藍綠分析」才載入那幾年的資料） */
export function loadBlueGreen(): Promise<BgElection[]> {
  loaded ??= Promise.all(
    BG_ELECTIONS.map((e) =>
      e.load().then(({ national, counties }) => ({
        ...tally(e.key, e.label, national),
        kind: e.kind,
        year: e.year,
        counties: counties?.map((c) => {
          const t = tally(e.key, c.name, c.rows);
          return { code: c.code, name: c.name, green: t.green, total: t.total, towns: c.towns };
        }) ?? null,
      })),
    ),
  );
  loaded.catch(() => (loaded = null));
  return loaded;
}
