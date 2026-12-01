/**
 * 政黨雷達（2026-11-28 使用者說的）：縣市長選舉（含直轄市長）各鄉鎮市區得票最高的政黨塗那一黨的顏色，
 * 得票率越高越深；點一區看那一區每位候選人的票數和那個縣市的當選人。旁邊的卷軸拉年份（v1.863 2018、2022、2026，
 * v1.868 中選會資料庫有的都放：1994 起，卷軸的格在 election-years.ts）：形狀在 election-shapes.ts（各年共用），
 * 得票在 election-年.ts，用到哪一年才載入那一年
 */
import { TOWN_ARCS, TOWN_SHAPES } from './election-shapes';
import { ELECTION_STOPS, type ElectionKind } from './election-years';

export interface ElectionTown {
  /** 內政部的鄉鎮市區代碼（縣市 5 碼 + 3 碼），對得上 TOWN_SHAPES */
  code: string;
  name: string;
  /** 已送、總投票所數（選舉資料庫的是開完的，都是 1） */
  sent: number;
  total: number;
  /** 每位候選人的得票數，照 cands 的順序 */
  votes: number[];
}

export interface ElectionCounty {
  code: string;
  /** 當時的縣市名稱（2010 年以前有臺北縣、高雄縣這些） */
  name: string;
  /** 投票日（選舉資料庫的才有；2014 年以前一格合兩次選舉，各縣市不一定同一天） */
  date?: string | null;
  sent: number;
  total: number;
  /** 中選會標的當選人號次（選舉資料庫有；開票當晚的沒有，開完照得票最高的） */
  victor: number | null;
  /** 號次、姓名、推薦之政黨、全縣市得票數 */
  cands: Array<[number, string, string, number]>;
  towns: ElectionTown[];
}

export interface ElectionYear {
  /** 卷軸那一格（ELECTION_STOPS 的 id） */
  year: number;
  /** 卷軸上寫的（1997/98 這種） */
  label: string;
  /** 標題（1997 縣市長・1998 直轄市長選舉） */
  title: string;
  /** 總統選舉（v1.873）：縣市的 victor 是空的（各縣市得票最多的照票數），全國的得票、當選人在 national */
  kind?: 'president';
  national?: { cands: Array<[number, string, string, number]>; victor: number | null };
  /** 開票網頁的資料時間（開票當晚抓的才有）；選舉資料庫的是 null */
  updated: string | null;
  counties: ElectionCounty[];
}

/** 有資料的年（卷軸由舊到新） */
export const YEARS: number[] = ELECTION_STOPS.map((s) => s.id);
const LOADERS: Record<number, () => Promise<{ ELECTION: ElectionYear }>> = {
  1994: () => import('./election-1994'),
  1996: () => import('./election-1996'),
  1998: () => import('./election-1998'),
  2000: () => import('./election-2000'),
  2002: () => import('./election-2002'),
  2004: () => import('./election-2004'),
  2006: () => import('./election-2006'),
  2008: () => import('./election-2008'),
  2010: () => import('./election-2010'),
  2012: () => import('./election-2012'),
  2014: () => import('./election-2014'),
  2016: () => import('./election-2016'),
  2018: () => import('./election-2018'),
  2020: () => import('./election-2020'),
  2022: () => import('./election-2022'),
  2024: () => import('./election-2024'),
  2026: () => import('./election-2026'),
};

/** 政黨的顏色（各黨慣用的代表色）；沒列到的照名稱挑一個 */
const PARTY_COLORS: Record<string, string> = {
  民主進步黨: '#1b9431',
  中國國民黨: '#1f3fb4',
  台灣民眾黨: '#28c8c8',
  時代力量: '#fbbe01',
  台灣基進: '#a73f24',
  親民黨: '#ff6310',
  社會民主黨: '#e6007e',
  綠黨: '#73be00',
  台灣綠黨: '#73be00',
  新黨: '#ffcc00',
  台灣團結聯盟: '#c69e6a',
  無黨團結聯盟: '#c20f51',
  無黨籍及未經政黨推薦: '#8a8a8a',
};
const OTHER_COLORS = ['#8e5bb5', '#c06c84', '#6c8ec0', '#b58b3a', '#4f8f84'];
export function partyColor(party: string): string {
  const c = PARTY_COLORS[party];
  if (c) return c;
  let h = 0;
  for (const ch of party) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return OTHER_COLORS[h % OTHER_COLORS.length];
}
/** 清單、介紹寫的政黨簡稱 */
export const partyShort = (party: string): string => (party === '無黨籍及未經政黨推薦' ? '無黨籍' : party);
/** 右上角每組候選人後面寫的更短的簡稱（手機上卡片窄，「中國國民黨」會斷成兩行，v1.876） */
const PARTY_ABBR: Record<string, string> = {
  中國國民黨: '國民黨',
  民主進步黨: '民進黨',
  台灣民眾黨: '民眾黨',
  無黨籍及未經政黨推薦: '無黨籍',
  台灣團結聯盟: '台聯',
  無黨團結聯盟: '無盟',
  台灣綠黨: '綠黨',
  社會民主黨: '社民黨',
};
export const partyAbbr = (party: string): string => PARTY_ABBR[party] ?? party;

/** 塗色的深淺：得票最高的那位在這一區的得票率 SHARE_LO 以下最淡、SHARE_HI 以上最深 */
export const SHARE_LO = 0.35;
export const SHARE_HI = 0.75;
export const ALPHA_LO = 0.14;
export const ALPHA_HI = 0.86;
/** 各種選舉塗色的深淺範圍：議員、政黨票的得票分散，最高的常常只有三、四成，範圍放低一點（v1.900） */
export const SHARE_RANGE: Record<ElectionKind, [number, number]> = {
  mayor: [SHARE_LO, SHARE_HI],
  president: [SHARE_LO, SHARE_HI],
  legis: [SHARE_LO, SHARE_HI],
  council: [0.3, 0.7],
  party: [0.25, 0.6],
};
export const shadeOf = (share: number, [lo, hi]: [number, number] = [SHARE_LO, SHARE_HI]): number => ALPHA_LO + (ALPHA_HI - ALPHA_LO) * Math.min(1, Math.max(0, (share - lo) / (hi - lo)));

/** 鄉鎮市區的形狀：每一圈 [緯度, 經度]（外圈、洞都在裡面，照 evenodd 判斷），範圍 [南, 西, 北, 東] */
export interface TownShape {
  code: string;
  rings: Array<Array<[number, number]>>;
  box: [number, number, number, number];
}

const arcs: Array<Array<[number, number]>> = TOWN_ARCS.map((flat) => {
  const out: Array<[number, number]> = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    out.push([y / 10000, x / 10000]);
  }
  return out;
});
function ringOf(ids: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const id of ids) {
    const pts = id >= 0 ? arcs[id] : [...arcs[~id]].reverse();
    out.push(...(out.length > 0 ? pts.slice(1) : pts));
  }
  return out;
}
export const SHAPES: TownShape[] = Object.entries(TOWN_SHAPES).map(([code, shape]) => {
  const rings = shape.flatMap((poly) => poly.map(ringOf)).filter((r) => r.length >= 4);
  const box: [number, number, number, number] = [90, 180, -90, -180];
  for (const r of rings)
    for (const [lat, lng] of r) {
      box[0] = Math.min(box[0], lat);
      box[1] = Math.min(box[1], lng);
      box[2] = Math.max(box[2], lat);
      box[3] = Math.max(box[3], lng);
    }
  return { code, rings, box };
});
const shapeOf = new Map(SHAPES.map((s) => [s.code, s]));

export interface TownResult {
  code: string;
  shape: TownShape;
  county: ElectionCounty;
  town: ElectionTown;
  /** 這一區得票最高的候選人（cands 的索引）；還沒開出票是 -1 */
  lead: number;
  /** 塗色的政黨（得票最高的那位的）；還沒開出票是 null */
  party: string | null;
  /** 得票最高的那位在這一區的得票率（0～1） */
  share: number;
  /** 這一區的有效票（候選人得票加起來） */
  total: number;
}

export interface YearResult {
  kind: 'mayor' | 'president';
  year: number;
  data: ElectionYear;
  towns: TownResult[];
  byCode: Map<string, TownResult>;
}

function build(data: ElectionYear): YearResult {
  const towns = data.counties.flatMap((county) =>
    county.towns.flatMap((town): TownResult[] => {
      const shape = shapeOf.get(town.code);
      if (!shape) return [];
      const total = town.votes.reduce((a, b) => a + b, 0);
      let lead = -1;
      for (let i = 0; i < town.votes.length; i++) if (town.votes[i] > 0 && (lead < 0 || town.votes[i] > town.votes[lead])) lead = i;
      return [{ code: town.code, shape, county, town, lead, party: lead >= 0 ? county.cands[lead][2] : null, share: lead >= 0 && total > 0 ? town.votes[lead] / total : 0, total }];
    }),
  );
  return { kind: data.kind === 'president' ? 'president' : 'mayor', year: data.year, data, towns, byCode: new Map(towns.map((t) => [t.code, t])) };
}

const loaded = new Map<number, Promise<YearResult>>();
/** 那一年的得票（第一次用到才載入，載過的記住） */
export function loadYear(year: number): Promise<YearResult> {
  let p = loaded.get(year);
  if (!p) {
    const load = LOADERS[year];
    if (!load) return Promise.reject(new Error(`沒有 ${year} 年的資料`));
    p = load().then((m) => build(m.ELECTION));
    p.catch(() => loaded.delete(year));
    loaded.set(year, p);
  }
  return p;
}

/** 總統選舉的全國當選人（中選會標的；沒有就照全國最高票）和全國得票率；不是總統選舉是 null */
export function nationalLead(d: ElectionYear): { cand: [number, string, string, number]; share: number } | null {
  const n = d.national;
  if (!n || n.cands.length === 0) return null;
  const cand = n.cands.find((c) => c[0] === n.victor) ?? n.cands.reduce((a, b) => (b[3] > a[3] ? b : a));
  const total = n.cands.reduce((a, c) => a + c[3], 0);
  return { cand, share: total > 0 ? cand[3] / total : 0 };
}

/** 縣市的當選人：有中選會標的當選人就用；沒有的（開票當晚）開票完畢時得票最高的，還沒開完是「目前領先」 */
export function countyLead(c: ElectionCounty): { index: number; done: boolean } {
  if (c.victor !== null) {
    const index = c.cands.findIndex((x) => x[0] === c.victor);
    if (index >= 0) return { index, done: true };
  }
  let index = -1;
  for (let i = 0; i < c.cands.length; i++) if (index < 0 || c.cands[i][3] > c.cands[index][3]) index = i;
  return { index, done: c.sent >= c.total && c.total > 0 };
}

/** 點在哪一區（evenodd：外圈、洞一起算）；不在任何一區是 null */
export function shapeAt(lat: number, lng: number): TownShape | null {
  for (const t of SHAPES) {
    if (lat < t.box[0] || lat > t.box[2] || lng < t.box[1] || lng > t.box[3]) continue;
    let inside = false;
    for (const r of t.rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [yi, xi] = r[i];
        const [yj, xj] = r[j];
        if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    if (inside) return t;
  }
  return null;
}

/** 點在哪一個形狀裡（evenodd：外圈、洞一起算） */
function insideRings(rings: Array<Array<[number, number]>>, lat: number, lng: number): boolean {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [yi, xi] = r[i];
      const [yj, xj] = r[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// ---- 村里（v1.876 使用者說投票資料細到里，先做總統跟 2014 以後的縣市長）：拉近才載入形狀、那一年的得票 ----

export interface VillageShape {
  /** 內政部的村里代碼（鄉鎮市區 8 碼 + 3 碼） */
  code: string;
  name: string;
  rings: Array<Array<[number, number]>>;
  box: [number, number, number, number];
}
export interface VillageResult {
  shape: VillageShape;
  /** 所在的鄉鎮市區（候選人、縣市照這個） */
  town: TownResult;
  /** 這一里的得票（照縣市的候選人順序）；這一年對不上這個里（改名、合併）是 null，顏色用區的 */
  votes: number[] | null;
  lead: number;
  party: string | null;
  share: number;
  total: number;
}
export interface VillageSet {
  kind: 'mayor' | 'president';
  year: number;
  list: VillageResult[];
  byCode: Map<string, VillageResult>;
  at: (lat: number, lng: number) => VillageResult | null;
}

let villageShapes: Promise<VillageShape[]> | null = null;
function loadVillageShapes(): Promise<VillageShape[]> {
  villageShapes ??= import('./election-villages').then(({ VILLAGE_ARCS, VILLAGE_SHAPES }) => {
    const varcs = VILLAGE_ARCS.map((flat) => {
      const out: Array<[number, number]> = [];
      let x = 0;
      let y = 0;
      for (let i = 0; i < flat.length; i += 2) {
        x += flat[i];
        y += flat[i + 1];
        out.push([y / 10000, x / 10000]);
      }
      return out;
    });
    const ringOfV = (ids: number[]): Array<[number, number]> => {
      const out: Array<[number, number]> = [];
      for (const id of ids) {
        const pts = id >= 0 ? varcs[id] : [...varcs[~id]].reverse();
        out.push(...(out.length > 0 ? pts.slice(1) : pts));
      }
      return out;
    };
    return Object.entries(VILLAGE_SHAPES).map(([code, [name, shape]]) => {
      const rings = shape.flatMap((poly) => poly.map(ringOfV)).filter((r) => r.length >= 4);
      const box: [number, number, number, number] = [90, 180, -90, -180];
      for (const r of rings)
        for (const [lat, lng] of r) {
          box[0] = Math.min(box[0], lat);
          box[1] = Math.min(box[1], lng);
          box[2] = Math.max(box[2], lat);
          box[3] = Math.max(box[3], lng);
        }
      return { code, name, rings, box };
    });
  });
  villageShapes.catch(() => (villageShapes = null));
  return villageShapes;
}

const VILLAGE_LOADERS: Record<number, () => Promise<{ VILLAGE_VOTES: Record<string, number[]> }>> = {
  1996: () => import('./election-1996-li'),
  2000: () => import('./election-2000-li'),
  2004: () => import('./election-2004-li'),
  2008: () => import('./election-2008-li'),
  2012: () => import('./election-2012-li'),
  2014: () => import('./election-2014-li'),
  2016: () => import('./election-2016-li'),
  2018: () => import('./election-2018-li'),
  2020: () => import('./election-2020-li'),
  2022: () => import('./election-2022-li'),
  2024: () => import('./election-2024-li'),
  2026: () => import('./election-2026-li'),
};
/** 點在哪一里（第一個框住、形狀裡的） */
function villageAt<T extends { shape: VillageShape }>(list: T[]): (lat: number, lng: number) => T | null {
  return (lat, lng) => {
    for (const v of list) {
      const b = v.shape.box;
      if (lat < b[0] || lat > b[2] || lng < b[1] || lng > b[3]) continue;
      if (insideRings(v.shape.rings, lat, lng)) return v;
    }
    return null;
  };
}
const villageSets = new Map<number, Promise<VillageSet>>();
/** 那一年各村里的得票（第一次用到才載入形狀、得票，載過的記住）；沒有村里資料的年是 null */
export function loadVillages(d: YearResult): Promise<VillageSet> | null {
  const load = VILLAGE_LOADERS[d.year];
  if (!load) return null;
  let p = villageSets.get(d.year);
  if (!p) {
    p = Promise.all([loadVillageShapes(), load()]).then(([shapes, { VILLAGE_VOTES }]) => {
      const list = shapes.flatMap((shape): VillageResult[] => {
        const town = d.byCode.get(shape.code.slice(0, 8));
        if (!town) return [];
        const votes = VILLAGE_VOTES[shape.code] ?? null;
        if (!votes) return [{ shape, town, votes: null, lead: town.lead, party: town.party, share: town.share, total: town.total }];
        const total = votes.reduce((a, b) => a + b, 0);
        let lead = -1;
        for (let i = 0; i < votes.length; i++) if (votes[i] > 0 && (lead < 0 || votes[i] > votes[lead])) lead = i;
        return [{ shape, town, votes, lead, party: lead >= 0 ? town.county.cands[lead][2] : null, share: lead >= 0 && total > 0 ? votes[lead] / total : 0, total }];
      });
      return { kind: d.kind, year: d.year, list, byCode: new Map(list.map((v) => [v.shape.code, v])), at: villageAt(list) };
    });
    p.catch(() => villageSets.delete(d.year));
    villageSets.set(d.year, p);
  }
  return p;
}

/**
 * 藍綠（2026-12-01 使用者說針對台北新北特別藍或綠的里做分析，做進政黨雷達）：臺北市、新北市各里的形狀加上 lean.ts 算好的藍綠，
 * 第一次切到「藍綠」才載入
 */
export interface LeanItem {
  shape: VillageShape;
  v: import('./lean').LeanVillage;
}
export interface LeanSet {
  lean: typeof import('./lean');
  list: LeanItem[];
  byCode: Map<string, LeanItem>;
  at: (lat: number, lng: number) => LeanItem | null;
}
let leanSet: Promise<LeanSet> | null = null;
export function loadLean(): Promise<LeanSet> {
  leanSet ??= Promise.all([loadVillageShapes(), import('./lean')]).then(([shapes, lean]) => {
    const byV = new Map(lean.leanVillages().map((v) => [v.code, v]));
    const list = shapes.flatMap((shape): LeanItem[] => {
      const v = byV.get(shape.code);
      return v ? [{ shape, v }] : [];
    });
    return { lean, list, byCode: new Map(list.map((x) => [x.shape.code, x])), at: villageAt(list) };
  });
  leanSet.catch(() => (leanSet = null));
  return leanSet;
}

/** 縣市的範圍（[南, 西, 北, 東]，照這個縣市的各區；以前的縣市跟現在的不一樣，不能照代碼），清單點縣市時拉到那裡 */
export function countyBox(c: { towns: Array<{ code: string }> }): [number, number, number, number] | null {
  const ts = c.towns.flatMap((t) => shapeOf.get(t.code) ?? []);
  if (ts.length === 0) return null;
  return [Math.min(...ts.map((t) => t.box[0])), Math.min(...ts.map((t) => t.box[1])), Math.max(...ts.map((t) => t.box[2])), Math.max(...ts.map((t) => t.box[3]))];
}

// ---- 議員、立委、政黨票（v1.900 使用者說政黨雷達加市議員、立委）----
// 一個縣市分好幾個選區、一區選一到好幾席：議員塗政黨總得票最高的（同一黨的候選人加起來，無黨籍合成一組，使用者選的）、
// 立委塗得票最高的候選人的政黨（一區選一個；無黨籍的各算各的）、政黨票塗得票最高的政黨

export type SeatKind = 'council' | 'legis' | 'party';
export interface SeatDistrict {
  /** 「第 1 選區」；政黨票是「不分區政黨票」，一個縣市一個 */
  name: string;
  /** 號次、姓名、推薦之政黨、全選區得票、當選（1／0；政黨票是全國分到的席次） */
  cands: Array<[number, string, string, number, number]>;
}
export interface SeatCounty {
  code: string;
  /** 當時的縣市名稱 */
  name: string;
  date: string | null;
  districts: SeatDistrict[];
  /** 各鄉鎮市區：parts 每筆是 [選區（districts 的索引）, 照那個選區候選人順序的票數…]，一區分屬好幾個選區的有好幾筆 */
  towns: Array<{ code: string; name: string; parts: number[][] }>;
}
export interface SeatYear {
  kind: SeatKind;
  year: number;
  label: string;
  title: string;
  /** 政黨票：全國各政黨的號次、名稱、得票、分到的席次 */
  national?: Array<[number, string, number, number]>;
  counties: SeatCounty[];
}
/** 一區（鄉鎮市區或村里）的得票和塗色 */
export interface SeatArea {
  /** [選區, 票數…]，跟 SeatCounty.towns 的 parts 一樣 */
  parts: number[][];
  /** 塗色的政黨；沒有票是 null */
  party: string | null;
  /** 塗色那一組（政黨或候選人）在這一區的得票率 */
  share: number;
  total: number;
}
export interface SeatTownResult extends SeatArea {
  code: string;
  shape: TownShape;
  county: SeatCounty;
  name: string;
}
export interface SeatYearResult {
  kind: SeatKind;
  year: number;
  data: SeatYear;
  towns: SeatTownResult[];
  byCode: Map<string, SeatTownResult>;
}
export interface SeatVillageResult extends SeatArea {
  shape: VillageShape;
  town: SeatTownResult;
  /** 這一年對得上這一里；對不上（改名、合併）parts、顏色用區的 */
  matched: boolean;
}
export interface SeatVillageSet {
  kind: SeatKind;
  year: number;
  list: SeatVillageResult[];
  byCode: Map<string, SeatVillageResult>;
  at: (lat: number, lng: number) => SeatVillageResult | null;
}
export type ElectionData = YearResult | SeatYearResult;
export type AnyVillageSet = VillageSet | SeatVillageSet;
export const isSeats = (d: ElectionData): d is SeatYearResult => d.kind !== 'mayor' && d.kind !== 'president';

export const INDEPENDENT = '無黨籍及未經政黨推薦';
/** 一區各組的得票（大到小）：議員、政黨票照政黨加起來；立委照候選人（一個選區一黨只推一個，無黨籍的不合起來，一區分屬好幾個選區的同一黨加起來） */
export function seatGroups(kind: SeatKind, county: SeatCounty, parts: number[][]): Array<{ party: string; votes: number }> {
  const by = new Map<string, { party: string; votes: number }>();
  for (const [d, ...votes] of parts) {
    const cands = county.districts[d]?.cands ?? [];
    votes.forEach((v, i) => {
      const c = cands[i];
      if (!c) return;
      const key = kind === 'legis' && c[2] === INDEPENDENT ? `${d}:${c[0]}` : c[2];
      let g = by.get(key);
      if (!g) by.set(key, (g = { party: c[2], votes: 0 }));
      g.votes += v;
    });
  }
  return [...by.values()].sort((a, b) => b.votes - a.votes);
}
function seatArea(kind: SeatKind, county: SeatCounty, parts: number[][]): SeatArea {
  const groups = seatGroups(kind, county, parts);
  const total = groups.reduce((a, g) => a + g.votes, 0);
  const lead = groups[0];
  return lead && lead.votes > 0 ? { parts, party: lead.party, share: lead.votes / total, total } : { parts, party: null, share: 0, total };
}

function buildSeats(data: SeatYear): SeatYearResult {
  const towns = data.counties.flatMap((county) =>
    county.towns.flatMap((town): SeatTownResult[] => {
      const shape = shapeOf.get(town.code);
      return shape ? [{ code: town.code, shape, county, name: town.name, ...seatArea(data.kind, county, town.parts) }] : [];
    }),
  );
  return { kind: data.kind, year: data.year, data, towns, byCode: new Map(towns.map((t) => [t.code, t])) };
}

/** 各縣市、全國各政黨的當選席次（議員、立委；大到小） */
export function seatsByParty(counties: SeatCounty[]): Array<[string, number]> {
  const by = new Map<string, number>();
  for (const c of counties) for (const d of c.districts) for (const x of d.cands) if (x[4] > 0) by.set(x[2], (by.get(x[2]) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]);
}

const SEAT_LOADERS: Record<string, () => Promise<{ SEATS: SeatYear }>> = {
  'council-2002': () => import('./election-council-2002'),
  'council-2006': () => import('./election-council-2006'),
  'council-2010': () => import('./election-council-2010'),
  'council-2014': () => import('./election-council-2014'),
  'council-2018': () => import('./election-council-2018'),
  'council-2022': () => import('./election-council-2022'),
  'council-2026': () => import('./election-council-2026'),
  'legis-2008': () => import('./election-legis-2008'),
  'legis-2012': () => import('./election-legis-2012'),
  'legis-2016': () => import('./election-legis-2016'),
  'legis-2020': () => import('./election-legis-2020'),
  'legis-2024': () => import('./election-legis-2024'),
  'party-2008': () => import('./election-party-2008'),
  'party-2012': () => import('./election-party-2012'),
  'party-2016': () => import('./election-party-2016'),
  'party-2020': () => import('./election-party-2020'),
  'party-2024': () => import('./election-party-2024'),
};
const seatsLoaded = new Map<string, Promise<SeatYearResult>>();
/** 議員、立委、政黨票那一年的得票（第一次用到才載入） */
export function loadSeats(kind: SeatKind, year: number): Promise<SeatYearResult> {
  const key = `${kind}-${year}`;
  let p = seatsLoaded.get(key);
  if (!p) {
    const load = SEAT_LOADERS[key];
    if (!load) return Promise.reject(new Error(`沒有 ${year} 年的資料`));
    p = load().then((m) => buildSeats(m.SEATS));
    p.catch(() => seatsLoaded.delete(key));
    seatsLoaded.set(key, p);
  }
  return p;
}
/** 卷軸選的那一種、那一年（縣市長、總統用 loadYear） */
export const loadElection = (kind: ElectionKind, year: number): Promise<ElectionData> => (kind === 'mayor' || kind === 'president' ? loadYear(year) : loadSeats(kind, year));

const SEAT_VILLAGE_LOADERS: Record<string, () => Promise<{ VILLAGE_VOTES: Record<string, number[]> }>> = {
  'council-2002': () => import('./election-council-2002-li'),
  'council-2006': () => import('./election-council-2006-li'),
  'council-2010': () => import('./election-council-2010-li'),
  'council-2014': () => import('./election-council-2014-li'),
  'council-2018': () => import('./election-council-2018-li'),
  'council-2022': () => import('./election-council-2022-li'),
  'council-2026': () => import('./election-council-2026-li'),
  'legis-2008': () => import('./election-legis-2008-li'),
  'legis-2012': () => import('./election-legis-2012-li'),
  'legis-2016': () => import('./election-legis-2016-li'),
  'legis-2020': () => import('./election-legis-2020-li'),
  'legis-2024': () => import('./election-legis-2024-li'),
  'party-2008': () => import('./election-party-2008-li'),
  'party-2012': () => import('./election-party-2012-li'),
  'party-2016': () => import('./election-party-2016-li'),
  'party-2020': () => import('./election-party-2020-li'),
  'party-2024': () => import('./election-party-2024-li'),
};
const seatVillageSets = new Map<string, Promise<SeatVillageSet>>();
function loadSeatVillages(d: SeatYearResult): Promise<SeatVillageSet> | null {
  const key = `${d.kind}-${d.year}`;
  const load = SEAT_VILLAGE_LOADERS[key];
  if (!load) return null;
  let p = seatVillageSets.get(key);
  if (!p) {
    p = Promise.all([loadVillageShapes(), load()]).then(([shapes, { VILLAGE_VOTES }]) => {
      const list = shapes.flatMap((shape): SeatVillageResult[] => {
        const town = d.byCode.get(shape.code.slice(0, 8));
        if (!town) return [];
        const v = VILLAGE_VOTES[shape.code];
        if (!v) return [{ shape, town, matched: false, parts: town.parts, party: town.party, share: town.share, total: town.total }];
        return [{ shape, town, matched: true, ...seatArea(d.kind, town.county, [v]) }];
      });
      return { kind: d.kind, year: d.year, list, byCode: new Map(list.map((v) => [v.shape.code, v])), at: villageAt(list) };
    });
    p.catch(() => seatVillageSets.delete(key));
    seatVillageSets.set(key, p);
  }
  return p;
}
/** 那一種、那一年各村里的得票（沒有村里資料的是 null） */
export function loadAnyVillages(d: ElectionData): Promise<AnyVillageSet> | null {
  return isSeats(d) ? loadSeatVillages(d) : loadVillages(d);
}
