/**
 * 汪星的土地（純函式，不用 three.js）：讀 web/public/woof3d 的資料，回答「這裡多高、是不是馬路／水／房子／國館、附近哪裡有空地」。
 * 2026-12-16 使用者說要讓 Claude 理解汪星 3D 的世界、在國館外面自己建構：worker（檢查蓋得下嗎、給建造者看的土地說明）和
 * woof-city3d.ts（畫出來的街道）用同一份，兩邊算出來的地面高度、房子高度才會一樣。
 * 座標都是公尺：[往東, 往北]，原點 WOOF_O（跟 park3d.ts、gen-woof-world.mjs 一樣）
 */
export type Pt = [number, number];
export type Box = [number, number, number, number];

export const WOOF_O: Pt = [25.0394, 121.5596];
const MY = 110_574;
const MX = 111_320 * Math.cos((WOOF_O[0] * Math.PI) / 180);
/** 台北的經緯度 → 公尺 [東, 北]、公尺 → 經緯度 */
export const toEN = (lat: number, lng: number): Pt => [(lng - WOOF_O[1]) * MX, (lat - WOOF_O[0]) * MY];
export const toLL = (e: number, n: number): Pt => [WOOF_O[0] + n / MY, WOOF_O[1] + e / MX];

/** 一層樓多高（公尺，估的） */
export const FLOOR_H = 3.2;
/** 馬路多寬（公尺，照種類估的；大路兩個方向分開畫的是一邊的寬） */
export const ROAD_W: Record<string, number> = { motorway: 12, trunk: 14, primary: 14, secondary: 11, tertiary: 9, minor: 6, service: 4, pedestrian: 5 };
/** 海拔多少的地方算海底（市界外面那幾點，跟陸地之間接成斜坡） */
export const SEA_FLOOR_M = -6;
/**
 * OSM 沒寫高度、樓層的房子照大小估（a 是平方公尺、k 是 0～1 的亂數）：小於 30 平方公尺的小屋 3 公尺、小於 120 平方公尺 2～4 層、更大的 4～6 層
 * （台北常見的公寓；都是估的）
 */
export const ESTIMATE_H = (a: number, k: number): number => (a < 30 ? 3 : a < 120 ? (2 + Math.floor(k * 3)) * FLOOR_H : (4 + Math.floor(k * 3)) * FLOOR_H);
/** 塌掉以後剩多高：高的剩 55～95%、矮的剩 75～100%，至少 2.4 公尺 */
export const RUIN_H = (h: number, k: number): number => Math.max(2.4, h * (h > 8 ? 0.55 + 0.4 * k : 0.75 + 0.25 * k));

export const hash = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** 這個位置的亂數（公尺座標，固定的） */
export const hashAt = (x: number, y: number, k = 0): number => hash(Math.round(x * 4) * 1013 + Math.round(y * 4) * 7919 + k * 131);

/** 解開差值編碼的線、圈（q：每公尺幾格） */
export const decodeQ = (s: string, q: number): Pt[] => {
  const v = s.split(',').map(Number);
  const out: Pt[] = [];
  let [x, y] = [0, 0];
  for (let i = 0; i + 1 < v.length; i += 2) {
    x += v[i];
    y += v[i + 1];
    out.push([x / q, y / q]);
  }
  return out;
};
export const b64Int16 = (s: string): Int16Array => {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(u8.buffer);
};
export const ringArea = (r: Pt[]): number => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [a, b] = [r[i], r[(i + 1) % r.length]];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
};
export function inRing([x, y]: Pt, r: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}
export const segDist = (p: Pt, a: Pt, b: Pt): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};
export const boxOf = (r: Pt[]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of r) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
};
export const inBox = (p: Pt, b: Box, m = 0): boolean => p[0] >= b[0] - m && p[0] <= b[2] + m && p[1] >= b[1] - m && p[1] <= b[3] + m;
/** 離一圈的邊多遠（在裡面是 0） */
export const ringDist = (p: Pt, r: Pt[]): number => (inRing(p, r) ? 0 : Math.min(...r.map((a, i) => segDist(p, a, r[(i + 1) % r.length]))));

/** 地形圖上某一格四個角的高度（公尺；海是 SEA_FLOOR_M）和陸地佔多少，雙線性內插（c、r：第幾行、第幾列，可以有小數） */
export function sampleTerrain(t: Int16Array, sea: number, c: number, r: number, nx: number, ny: number): [number, number] {
  const [c0, r0] = [Math.max(0, Math.min(nx - 2, Math.floor(c))), Math.max(0, Math.min(ny - 2, Math.floor(r)))];
  const [fx, fy] = [Math.max(0, Math.min(1, c - c0)), Math.max(0, Math.min(1, r - r0))];
  let [h, land] = [0, 0];
  for (const [dc, dr, w] of [
    [0, 0, (1 - fx) * (1 - fy)],
    [1, 0, fx * (1 - fy)],
    [0, 1, (1 - fx) * fy],
    [1, 1, fx * fy],
  ]) {
    const v = t[(r0 + dr) * nx + c0 + dc];
    const isSea = v === sea;
    h += (isSea ? SEA_FLOOR_M : v / 10) * w;
    if (!isSea) land += w;
  }
  return [h, land];
}
/** 國館外框 10 公尺內是平的（0），再 50 公尺慢慢接上真的地形（1） */
export const parkBlend = (p: Pt, parkBox: Box): number => {
  const dx = Math.max(parkBox[0] - p[0], 0, p[0] - parkBox[2]);
  const dy = Math.max(parkBox[1] - p[1], 0, p[1] - parkBox[3]);
  return Math.max(0, Math.min(1, (Math.hypot(dx, dy) - 10) / 50));
};

/** 地圖上畫的國館（公尺，東、北）：草地、水面（外圈、小島）、步道中線、建築、樹（中心、樹冠半徑） */
export interface ParkMap {
  lawns: Pt[][];
  water: Array<{ outer: Pt[]; islands: Pt[][] }>;
  paths: Pt[][];
  buildings: Pt[][];
  trees: Array<[number, number, number]>;
}
/** 畫地圖用到的畫布方法（worker 也讀這個檔，沒有 DOM 的型別：CanvasRenderingContext2D 照樣傳得進來） */
export interface MapCtx {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  fill(): void;
  stroke(): void;
}
/**
 * 3D 的小地圖、大地圖上畫國館（汪星 woof-city3d.ts、地球 earth-city3d.ts 共用）：地面、草地、水（小島挖回草地）、步道、樹（拉近才畫）、建築，外框一圈。
 * X、Y：公尺 → 畫布像素；mpp：每個像素幾公尺；view：畫面的範圍（公尺）
 */
export function parkMapDrawer(pm: ParkMap, outline: Pt[]): (g: MapCtx, X: (x: number) => number, Y: (y: number) => number, mpp: number, view: Box) => void {
  const lawns = pm.lawns.map((r) => ({ r, box: boxOf(r) }));
  return (g, X, Y, mpp, view) => {
    const seen = (b: Box): boolean => b[0] <= view[2] && b[2] >= view[0] && b[1] <= view[3] && b[3] >= view[1];
    const ring = (r: Pt[]): void => {
      r.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.closePath();
    };
    const line = (l: Pt[]): void => l.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
    g.fillStyle = '#ece4d2';
    g.beginPath();
    ring(outline);
    g.fill();
    g.fillStyle = '#a8cf7e';
    g.beginPath();
    for (const l of lawns) if (seen(l.box)) ring(l.r);
    g.fill();
    for (const wt of pm.water) {
      g.fillStyle = '#9fcde0';
      g.beginPath();
      ring(wt.outer);
      g.fill();
      g.fillStyle = '#a8cf7e';
      g.beginPath();
      wt.islands.forEach(ring);
      g.fill();
    }
    g.strokeStyle = '#f6f0e2';
    g.lineWidth = Math.max(1, 2.5 / mpp);
    g.beginPath();
    pm.paths.forEach(line);
    g.stroke();
    if (mpp < 3) {
      g.fillStyle = 'rgba(86, 140, 62, 0.45)';
      g.beginPath();
      for (const [x, y, r] of pm.trees) {
        g.moveTo(X(x) + Math.max(1, r / mpp), Y(y));
        g.arc(X(x), Y(y), Math.max(1, r / mpp), 0, Math.PI * 2);
      }
      g.fill();
    }
    g.fillStyle = '#c9a77c';
    g.beginPath();
    pm.buildings.forEach(ring);
    g.fill();
    g.strokeStyle = 'rgba(90, 86, 78, 0.6)';
    g.lineWidth = 1;
    g.beginPath();
    ring(outline);
    g.stroke();
  };
}

/** 一格一格的索引（cell 公尺見方） */
export class Grid<T> {
  private cells = new Map<number, T[]>();
  constructor(private readonly cell: number) {}
  private key(i: number, j: number): number {
    return (i + 20000) * 40000 + (j + 20000);
  }
  add(b: Box, v: T): void {
    for (let i = Math.floor(b[0] / this.cell); i <= Math.floor(b[2] / this.cell); i++)
      for (let j = Math.floor(b[1] / this.cell); j <= Math.floor(b[3] / this.cell); j++) {
        const k = this.key(i, j);
        const list = this.cells.get(k);
        if (list) list.push(v);
        else this.cells.set(k, [v]);
      }
  }
  at(p: Pt): T[] {
    return this.cells.get(this.key(Math.floor(p[0] / this.cell), Math.floor(p[1] / this.cell))) ?? [];
  }
  remove(b: Box, v: T): void {
    for (let i = Math.floor(b[0] / this.cell); i <= Math.floor(b[2] / this.cell); i++)
      for (let j = Math.floor(b[1] / this.cell); j <= Math.floor(b[3] / this.cell); j++) {
        const k = this.key(i, j);
        const list = this.cells.get(k);
        if (!list) continue;
        const left = list.filter((x) => x !== v);
        if (left.length) this.cells.set(k, left);
        else this.cells.delete(k);
      }
  }
}

/** 整顆汪星的總覽（woof3d/index.json）裡這裡用得到的 */
export interface LandWorld {
  q: number;
  cell: number;
  tStep: number;
  tN: number;
  sea: number;
  ref: number;
  cells: string[];
}
/** 一塊（1 公里）的資料（woof3d/c/*.json）：房子、馬路、水、綠地、地形 */
export interface LandCell {
  b: string;
  r: string;
  w: string;
  g: string;
  t: string;
}
interface LandBuilding {
  ring: Pt[];
  box: Box;
  c: Pt;
  /** 塌掉以後的高度（公尺） */
  h: number;
}
interface LandArea {
  rings: Pt[][];
  box: Box;
}
/** 問「離多近」最多問到幾公尺（索引照這個放寬） */
const NEAR_M = 5;
const grow = (b: Box, m: number): Box => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const inArea = (a: LandArea, p: Pt): boolean => inBox(p, a.box) && inRing(p, a.rings[0]) && !a.rings.slice(1).some((h) => inRing(p, h));

/** 這一點是什麼：國館、海、水、房子、馬路、綠地、空地 */
/** 單車山（v1.823，woof-city3d.ts 畫的）在哪（公尺，東、北）、底下多寬、多高、幾台；查土地時當成有東西 */
export const BIKE_PILE = { at: [-217, -150] as Pt, r: 3.6, h: 8.5, n: 130 };

export type LandKind = 'park' | 'sea' | 'water' | 'building' | 'road' | 'green' | 'open' | 'unknown';

export interface LandSite {
  lat: number;
  lng: number;
  /** 離查的地方往東、往北幾公尺 */
  e: number;
  n: number;
  /** 這個圓裡都是空的（公尺） */
  r: number;
  /** 圓裡地面高低差（公尺） */
  slope: number;
}

/** 載入幾塊以後可以問的汪星土地 */
/** 土地共用的：字元地圖、找空地（汪星 WoofLand、地球的信義區 EarthLand 各自回答這一點是什麼、多高） */
export abstract class LandView {
  abstract kindAt(p: Pt, m?: number): LandKind;
  abstract heightAt(p: Pt): number;
  /**
   * 一張字元地圖（一個字 step 公尺，上面是北、左邊是西）：# 房子、= 馬路、~ 水、^ 海、P 國館、, 綠地、. 空地、? 沒資料；+ 是中間。
   * taken 是已經有作品的地方（B）
   */
  asciiMap(c: Pt, r: number, step: number, taken: Pt[][] = []): string[] {
    const CH: Record<LandKind, string> = { park: 'P', sea: '^', water: '~', building: '#', road: '=', green: ',', open: '.', unknown: '?' };
    const n = Math.round(r / step);
    const rows: string[] = [];
    for (let y = n; y >= -n; y--) {
      let s = '';
      for (let x = -n; x <= n; x++) {
        const p: Pt = [c[0] + x * step, c[1] + y * step];
        s += x === 0 && y === 0 ? '+' : taken.some((t) => inRing(p, t)) ? 'B' : CH[this.kindAt(p)];
      }
      rows.push(s);
    }
    return rows;
  }
  /**
   * 附近的空地：離 c 不到 r 公尺，裡面（半徑至少 min）沒有房子、馬路、水、國館、別的作品的圓，大的在前、彼此不重疊，最多 max 個
   */
  openSites(c: Pt, r: number, min: number, max: number, taken: Pt[][] = []): LandSite[] {
    const STEP = 3;
    const n = Math.ceil((r + 30) / STEP);
    const w = n * 2 + 1;
    // 每一格離最近的障礙多遠：先標障礙，再兩趟距離轉換（夠準了）
    const d = new Float32Array(w * w).fill(1e6);
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const p: Pt = [c[0] + (i - n) * STEP, c[1] + (j - n) * STEP];
        const k = this.kindAt(p);
        if ((k !== 'open' && k !== 'green') || taken.some((t) => inRing(p, t))) d[j * w + i] = 0;
      }
    const [a, b] = [STEP, STEP * Math.SQRT2];
    const relax = (k: number, i: number, j: number, di: number, dj: number, cost: number): void => {
      const [x, y] = [i + di, j + dj];
      if (x >= 0 && y >= 0 && x < w && y < w) d[k] = Math.min(d[k], d[y * w + x] + cost);
    };
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) for (const [di, dj, q] of [[-1, 0, a], [0, -1, a], [-1, -1, b], [1, -1, b]]) relax(j * w + i, i, j, di, dj, q);
    for (let j = w - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) for (const [di, dj, q] of [[1, 0, a], [0, 1, a], [1, 1, b], [-1, 1, b]]) relax(j * w + i, i, j, di, dj, q);
    const spots: Array<{ p: Pt; r: number }> = [];
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const p: Pt = [c[0] + (i - n) * STEP, c[1] + (j - n) * STEP];
        const free = d[j * w + i] - STEP;
        if (free >= min && Math.hypot(p[0] - c[0], p[1] - c[1]) <= r) spots.push({ p, r: free });
      }
    spots.sort((x, y) => y.r - x.r);
    const out: LandSite[] = [];
    const used: Array<{ p: Pt; r: number }> = [];
    for (const s of spots) {
      if (out.length >= max) break;
      if (used.some((u) => Math.hypot(u.p[0] - s.p[0], u.p[1] - s.p[1]) < u.r + s.r)) continue;
      used.push(s);
      const hs = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [0.5, 1].map((f) => this.heightAt([s.p[0] + Math.cos((k * Math.PI) / 4) * s.r * f, s.p[1] + Math.sin((k * Math.PI) / 4) * s.r * f])));
      const [lat, lng] = toLL(s.p[0], s.p[1]);
      out.push({ lat: +lat.toFixed(6), lng: +lng.toFixed(6), e: Math.round(s.p[0] - c[0]), n: Math.round(s.p[1] - c[1]), r: Math.round(s.r), slope: +(Math.max(...hs) - Math.min(...hs)).toFixed(1) });
    }
    return out;
  }
}

export class WoofLand extends LandView {
  private readonly terr = new Map<string, Int16Array>();
  private readonly bs: LandBuilding[] = [];
  private readonly bGrid = new Grid<LandBuilding>(20);
  private readonly rGrid = new Grid<{ a: Pt; b: Pt; hw: number }>(20);
  private readonly wGrid = new Grid<LandArea>(50);
  private readonly gGrid = new Grid<LandArea>(50);
  private readonly parkBox: Box;
  constructor(
    private readonly W: LandWorld,
    /** 國館的外框（公尺） */
    private readonly park: Pt[],
  ) {
    super();
    this.parkBox = boxOf(park);
  }
  /** 一個範圍要載入哪幾塊（有陸地的） */
  static cellsIn(W: LandWorld, b: Box): string[] {
    const out: string[] = [];
    const has = new Set(W.cells);
    for (let i = Math.floor(b[0] / W.cell); i <= Math.floor(b[2] / W.cell); i++)
      for (let j = Math.floor(b[1] / W.cell); j <= Math.floor(b[3] / W.cell); j++) if (has.has(`${i}_${j}`)) out.push(`${i}_${j}`);
    return out;
  }
  add(key: string, d: LandCell): void {
    if (this.terr.has(key)) return;
    this.terr.set(key, b64Int16(d.t));
    const dec = (s: string): Pt[] => decodeQ(s, this.W.q);
    for (const str of d.b ? d.b.split(';') : []) {
      const i = str.indexOf(':');
      const ring = dec(str.slice(i + 1).split('/')[0]);
      if (ring.length < 3) continue;
      const c: Pt = [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
      const area = Math.abs(ringArea(ring));
      if (area < 4 || this.inPark(c)) continue;
      const k = hashAt(c[0], c[1]);
      const b: LandBuilding = { ring, box: boxOf(ring), c, h: RUIN_H(Number(str.slice(0, i)) || ESTIMATE_H(area, k), hash(k * 977 + 1)) };
      this.bs.push(b);
      this.bGrid.add(grow(b.box, NEAR_M), b);
    }
    for (const str of d.r ? d.r.split(';') : []) {
      const i = str.indexOf(':');
      const pts = dec(str.slice(i + 1));
      const hw = (ROAD_W[str.slice(0, i)] ?? 5) / 2;
      for (let k = 1; k < pts.length; k++) this.rGrid.add(grow(boxOf([pts[k - 1], pts[k]]), hw + NEAR_M), { a: pts[k - 1], b: pts[k], hw });
    }
    for (const [str, grid] of [
      [d.w, this.wGrid],
      [d.g, this.gGrid],
    ] as const)
      for (const one of str ? str.split(';') : []) {
        const rings = one.split('/').map(dec);
        if (rings[0].length < 3) continue;
        const box = boxOf(rings[0]);
        grid.add(grow(box, NEAR_M), { rings, box });
      }
  }
  inPark(p: Pt): boolean {
    return inBox(p, this.parkBox) && inRing(p, this.park);
  }
  /** 離國館的外框多遠（公尺，裡面是 0） */
  parkDist(p: Pt): number {
    return ringDist(p, this.park);
  }
  private terrain(p: Pt): [number, boolean] | null {
    const { cell, tStep, tN, sea } = this.W;
    const [i, j] = [Math.floor(p[0] / cell), Math.floor(p[1] / cell)];
    const t = this.terr.get(`${i}_${j}`);
    if (!t) return null;
    const [h, land] = sampleTerrain(t, sea, (p[0] - i * cell) / tStep, (p[1] - j * cell) / tStep, tN, tN);
    return [h, land >= 0.5];
  }
  /** 地面多高（公尺，國館是 0；跟 woof-city3d.ts 畫的一樣） */
  heightAt(p: Pt): number {
    const w = parkBlend(p, this.parkBox);
    const t = w ? this.terrain(p) : null;
    return t ? (t[0] - this.W.ref) * w : 0;
  }
  /** 這一點是什麼（m：離房子、馬路、水、國館多近也算碰到，最多 NEAR_M 公尺） */
  kindAt(p: Pt, m = 0): LandKind {
    if (this.inPark(p) || (m > 0 && this.parkDist(p) < m)) return 'park';
    const t = this.terrain(p);
    if (!t) return 'unknown';
    if (!t[1]) return 'sea';
    if (Math.hypot(p[0] - BIKE_PILE.at[0], p[1] - BIKE_PILE.at[1]) < BIKE_PILE.r + m) return 'building';
    if (this.bGrid.at(p).some((b) => inBox(p, b.box, m) && ringDist(p, b.ring) <= m)) return 'building';
    if (this.wGrid.at(p).some((a) => inArea(a, p) || (m > 0 && inBox(p, a.box, m) && !inRing(p, a.rings[0]) && ringDist(p, a.rings[0]) < m))) return 'water';
    if (this.rGrid.at(p).some((r) => segDist(p, r.a, r.b) < r.hw + m)) return 'road';
    return this.gGrid.at(p).some((a) => inArea(a, p)) ? 'green' : 'open';
  }
  /** 附近的房子（中心離 c 往東、往北幾公尺，多寬多長，塌掉以後剩多高），近的在前 */
  buildingsNear(c: Pt, r: number): Array<{ e: number; n: number; w: number; l: number; h: number }> {
    return this.bs
      .map((b) => ({ b, d: Math.hypot(b.c[0] - c[0], b.c[1] - c[1]) }))
      .filter((x) => x.d <= r)
      .sort((x, y) => x.d - y.d)
      .map(({ b }) => ({ e: Math.round(b.c[0] - c[0]), n: Math.round(b.c[1] - c[1]), w: Math.round(b.box[2] - b.box[0]), l: Math.round(b.box[3] - b.box[1]), h: Math.round(b.h) }));
  }

}
