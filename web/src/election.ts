/**
 * 政黨雷達（2026-11-28 使用者說的）：縣市長選舉（含直轄市長）各鄉鎮市區得票最高的政黨塗那一黨的顏色，
 * 得票率越高越深；點一區看那一區每位候選人的票數和那個縣市的當選人。旁邊的卷軸拉年份（v1.863 2018、2022、2026，
 * v1.868 中選會資料庫有的都放：1994 起，卷軸的格在 election-years.ts）：形狀在 election-shapes.ts（各年共用），
 * 得票在 election-年.ts，用到哪一年才載入那一年
 */
import { TOWN_ARCS, TOWN_SHAPES } from './election-shapes';
import { ELECTION_STOPS } from './election-years';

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
  新黨: '#ffcc00',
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
const PARTY_ABBR: Record<string, string> = { 中國國民黨: '國民黨', 民主進步黨: '民進黨', 台灣民眾黨: '民眾黨', 無黨籍及未經政黨推薦: '無黨籍' };
export const partyAbbr = (party: string): string => PARTY_ABBR[party] ?? party;

/** 塗色的深淺：得票最高的那位在這一區的得票率 SHARE_LO 以下最淡、SHARE_HI 以上最深 */
export const SHARE_LO = 0.35;
export const SHARE_HI = 0.75;
export const ALPHA_LO = 0.14;
export const ALPHA_HI = 0.86;
export const shadeOf = (share: number): number => ALPHA_LO + (ALPHA_HI - ALPHA_LO) * Math.min(1, Math.max(0, (share - SHARE_LO) / (SHARE_HI - SHARE_LO)));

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
  /** 得票最高的那位在這一區的得票率（0～1） */
  share: number;
  /** 這一區的有效票（候選人得票加起來） */
  total: number;
}

export interface YearResult {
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
      return [{ code: town.code, shape, county, town, lead, share: lead >= 0 && total > 0 ? town.votes[lead] / total : 0, total }];
    }),
  );
  return { year: data.year, data, towns, byCode: new Map(towns.map((t) => [t.code, t])) };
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
  share: number;
  total: number;
}
export interface VillageSet {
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
        if (!votes) return [{ shape, town, votes: null, lead: town.lead, share: town.share, total: town.total }];
        const total = votes.reduce((a, b) => a + b, 0);
        let lead = -1;
        for (let i = 0; i < votes.length; i++) if (votes[i] > 0 && (lead < 0 || votes[i] > votes[lead])) lead = i;
        return [{ shape, town, votes, lead, share: lead >= 0 && total > 0 ? votes[lead] / total : 0, total }];
      });
      const at = (lat: number, lng: number): VillageResult | null => {
        for (const v of list) {
          const b = v.shape.box;
          if (lat < b[0] || lat > b[2] || lng < b[1] || lng > b[3]) continue;
          if (insideRings(v.shape.rings, lat, lng)) return v;
        }
        return null;
      };
      return { year: d.year, list, byCode: new Map(list.map((v) => [v.shape.code, v])), at };
    });
    p.catch(() => villageSets.delete(d.year));
    villageSets.set(d.year, p);
  }
  return p;
}

/** 縣市的範圍（[南, 西, 北, 東]，照這個縣市的各區；以前的縣市跟現在的不一樣，不能照代碼），清單點縣市時拉到那裡 */
export function countyBox(c: ElectionCounty): [number, number, number, number] | null {
  const ts = c.towns.flatMap((t) => shapeOf.get(t.code) ?? []);
  if (ts.length === 0) return null;
  return [Math.min(...ts.map((t) => t.box[0])), Math.min(...ts.map((t) => t.box[1])), Math.max(...ts.map((t) => t.box[2])), Math.max(...ts.map((t) => t.box[3]))];
}
