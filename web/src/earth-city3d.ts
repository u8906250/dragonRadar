/**
 * 地球 3D 國館外面的信義區（2026-12-21 使用者說「幫我把台北市議會 台北市政府 101畫出來 並把附近的路畫出來 可以從國館走過去」；
 * 其他大樓照 OpenStreetMap 畫、走得到「國館到 101 這一塊」（光復南路、忠孝東路、松智路、信義路），這兩個是使用者選的）。
 * 2026-12-23 使用者說「幫我把台北市整個3D街道畫出來」「先做大安區跟信義區」：範圍變成兩個區，照同一套規則（gen-earth3d-city.py）；2026-12-28 使用者說「中山區的3D也幫我畫出來」，三個區。
 * 資料是 web/public/earth3d/index.json（路網、地形、走得到的範圍）和 c/<格>.json（400 公尺一格，走近才讀；© OpenStreetMap contributors），
 * park3d.ts 在地球才載入。讀進來的格子一小步一小步整理、蓋（每一格畫面 BUILD_MS 毫秒），遠的拆掉，開車才不會一頓一頓。
 * - 房子：外框、高度照 OSM（沒寫高度的照樓層數、大小估）；外牆照類型畫一格格的窗（玻璃帷幕、辦公大樓、公寓），一樓是店面，晚上有些窗亮著；
 *   顏色照 OSM 的 building:colour，沒寫的照類型挑（估的）；窗、店面、招牌的樣子是畫出來的（不是真的那一棟），招牌不寫字
 * - 市政府：米色磁磚、一格格的小方窗，四個入口那幾塊是深紅褐色花崗岩；西邊（對著市民廣場）的入口上面「臺北市政府 TAIPEI CITY HALL」、
 *   東邊入口直的「臺北市政府」（照 Wikimedia Commons 的照片）
 * - 市議會：灰色花崗岩、一條條橫的石紋的方塊大樓，前面（南邊，對著仁愛路）一個圓筒：底下一圈柱子、圓筒上面一圈藍綠色的窗、
 *   正面金色的「臺北市議會」（照片）
 * - 101 購物中心：藍綠色玻璃、石材的柱子（跟 101 的塔一樣的顏色）；塔照 taipei101.ts
 * - 馬路：柏油，雙向的大路中間雙黃線、車道白虛線（照 OSM 的 lanes），在路口、斑馬線前斷開；斑馬線照 OSM 的穿越道，號誌化的兩頭有行人號誌
 * - 山坡（象山、拇指山、福州山）：真的地形（earth-ground.ts），平地一律是 0；山上的樹林隨便種的，步道是 OSM 的；山坡上的馬路、步道貼著地面
 * - 高架橋、捷運高架段：位置是 OSM 的，離地多高是估的；底下走得過去，上面走不到
 * - 人行道、廣場：淺灰的地磚；草地、水池、行道樹（OSM 的樹）、路燈（OSM 有的那幾支）。路上沒有車子、行人
 * 人走得到這幾個區裡面（和邊上的馬路）；房子（離地 PASS_H 以上的不擋，例如市議會圓筒底下）、水、樹幹、號誌桿擋路。
 * 座標都是公尺：[往東, 往北]，跟 park3d.ts 同一個原點；three.js 裡是 (東, 高, -北)
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { EarthGround, type EarthGroundData } from './earth-ground';
import type { TaxiRoad } from './taxi-road';
import { drawKit, kitPoles, readKit, type Kit } from './park-kit3d';
import { boxOf, decodeQ, Grid, hash, hashAt, inBox, inRing, parkMapDrawer, segDist, type Box, type ParkMap, type Pt } from './woof-land';

/** web/public/earth3d/index.json（gen-earth3d-city.py） */
export interface EarthIndex extends EarthGroundData {
  v: number;
  /** 一格多大（公尺） */
  cell: number;
  /** 馬路：「種類,寬,車道數,雙向[,開不過去的那幾段]:線」 */
  r: string;
  /** 路口：「東,北,標線斷開的半徑」 */
  j: string;
  /** 大片的綠地、水（地圖上還沒讀到那一格也看得到） */
  g: string;
  w: string;
  /** 有資料的格子 */
  cells: string[];
}
/** web/public/earth3d/c/<格>.json：每一樣東西用 ; 隔開 */
export interface EarthCell {
  /** 房子：「高,離地高,類型,顏色:外圈/洞…」 */
  b?: string;
  /** 斑馬線：「東1,北1,東2,北2,寬,號誌」 */
  x?: string;
  /** 步道：「寬:兩個點」 */
  f?: string;
  /** 樹：「東,北,樹冠半徑,高」 */
  t?: string;
  /** 綠地：「種類:外圈/洞…」，g 草地、w 樹林、t 跑道、c 球場、p 遊戲場的軟墊 */
  g?: string;
  /** 公園裡的遊具、涼亭、長椅（park-kit3d.ts） */
  y?: string;
  /** 水 */
  w?: string;
  /** 路燈（OSM 有的）：「東,北」 */
  l?: string;
  /** 路邊的路燈（沿著馬路估的）：「東,北,燈臂朝向東,北,高,燈臂長」 */
  s?: string;
  /** 人行空橋、天橋：「寬,東1,北1,東2,北2」；kp 柱子、ko 屋頂的撐桿 */
  k?: string;
  kp?: string;
  ko?: string;
  /** 高架：「r 馬路或 t 捷運,寬,東1,北1,高1,東2,北2,高2」；p 柱子「東,北,高」 */
  v?: string;
  p?: string;
}

export interface EarthCityOptions {
  data: EarthIndex;
  /** 讀一格 */
  cell(key: string): Promise<EarthCell>;
  /** 山上的觀景點：旁邊不種樹，才看得到市區 */
  lookouts?: readonly Pt[];
  /** 又整理好一格（地圖可以重畫） */
  onCell?(): void;
  /** 國館的外框（公尺）：地面挖掉這裡，裡面照國館原本的 */
  outline: Pt[];
  /** 國館草地的材質（uv 是公尺） */
  grass: THREE.Material;
  anisotropy: number;
  /** 地圖上畫的國館（跟汪星的地圖一樣） */
  parkMap: ParkMap;
}

export interface EarthCity {
  group: THREE.Group;
  /** 這幾個區的方框 */
  bounds: Box;
  /** 國館外面這裡站不站得住（走得到的範圍裡，不在房子、水裡，沒撞到樹幹、號誌桿；那一格還沒讀到也不行） */
  canStand(p: Pt): boolean;
  /** 在走得到的範圍裡 */
  inReach(p: Pt): boolean;
  /** 地面多高（平地是 0） */
  heightAt(p: Pt): number;
  /** 開始讀 p 附近的格子 */
  load(p: Pt): void;
  /** p 附近 m 公尺內的格子都讀好、整理好了（查得到房子） */
  ready(p: Pt, m: number): boolean;
  /** 馬路（叫車用，taxi-road.ts） */
  roads: ReadonlyArray<TaxiRoad>;
  /** 在房子裡（叫來的車後面的鏡頭不要鑽進去） */
  inBuilding(p: Pt): boolean;
  /** 從 a 看得到 b 嗎（[東, 北, 高]）：中間沒有房子擋住（b 自己在房子裡的那一棟不算） */
  sees(a: [number, number, number], b: [number, number, number]): boolean;
  /** 那裡的房子頂多高（沒有房子是 0） */
  roofAt(p: Pt): number;
  /** 車子開不過去：房子、水、國館裡、走得到的範圍外面 */
  noCar(p: Pt): boolean;
  /** 每一格：讀附近的格子、還沒蓋的近的先蓋一點、晚上窗戶亮；up：你離平地多高。回傳要不要重畫、身邊的東西變了嗎（影子重算） */
  update(you: Pt, night: number, up: number): { draw: boolean; near: boolean };
  /** p 附近 radiusM 公尺內的格子先蓋好（最多花 budgetMs 毫秒） */
  prebuild(p: Pt, radiusM: number, budgetMs: number): void;
  /** p 看得到的範圍裡還有幾格沒蓋（測試用） */
  left(p: Pt): number;
  /** 看得到的範圍裡還有幾格沒蓋 */
  pending(): number;
  /** 小地圖、大地圖（北朝上）：c 是畫布中間的公尺座標、mpp 每個像素幾公尺、w×h 畫布像素 */
  drawMap(g: CanvasRenderingContext2D, c: Pt, mpp: number, w: number, h: number): void;
}

/** 人多胖：離牆、水邊多近就擋 */
const BODY = 0.3;
/** 一樓店面多高 */
const SHOP_H = 4.5;
/** 離地多高以上的房子（分段）人走得過去 */
const PASS_H = 2.2;
/** 每一格畫面最多花幾毫秒整理、蓋格子，最多交幾個形狀給顯示卡（一次交太多會頓一下） */
const BUILD_MS = 5;
const BUILD_MESHES = 2;
/** 離你多遠以外整格不畫：霧 700 公尺就全白了，大棟的房子跨出格子，多留一點；人在高處看得遠，最多到 SEE_MAX */
const SEE_M = 850;
const SEE_MAX = 2300;
/** 比看得到的再遠這麼多就拆掉 */
const DROP_M = 700;
/** 小東西（號誌、路燈桿、欄杆）、樹、山上的樹林多近才畫 */
const SMALL_M = 380;
const TREE_M = 620;
const WOOD_M = 520;
/** 樹林大概幾公尺一棵 */
const WOOD_GAP = 9;
/**
 * 地面上一層層的東西都在同一個高度：不比深度，最先畫、照這個順序一層蓋一層（renderOrder；park3d.ts 的 outsideMesh 在最底下，
 * 其他東西之後才畫、蓋在上面）。比深度（polygonOffset）的話有的顯示卡會閃、兩條路疊到的地方誰在上面會變
 * （2026-12-22 使用者說「道路有時候在移動的時候會改變 重畫之類的」）
 */
const LAYER = { ground: -8.9, grass: -8.8, path: -8.7, water: -8.6, road: -8.5, white: -8.4, yellow: -8.3, zebra: -8.2 };
/** 山坡：蓋在平地那幾層上面，貼在山坡上的馬路、步道、標線再照順序蓋（比深度，山後面的不會跑到前面） */
const HILL = -8;
const HILL_UP = 0.95;
/** 平地上一層層的順序（材質的名字 → 第幾層） */
const LAYER_OF: Record<string, number> = { grass: LAYER.grass, court: LAYER.grass + 0.02, track: LAYER.grass + 0.04, play: LAYER.grass + 0.06, path: LAYER.path, water: LAYER.water, road: LAYER.road, white: LAYER.white, yellow: LAYER.yellow, zebra: LAYER.zebra };
/** 每公尺幾個像素（牆的圖） */
const PX = 32;
/** 人行空橋：橋面的底、頂，屋頂的底（gen-earth3d.py SKY_ROOF）離地幾公尺（橋下要讓車過，約 5 公尺） */
const SKY_Y0 = 5;
const SKY_Y1 = 5.6;
const SKY_ROOF0 = 8.6;

const v3 = (p: Pt, y: number): [number, number, number] => [p[0], y, -p[1]];

type V3 = [number, number, number];
type V2 = [number, number];
/** 一包三角形（沒有共用的點）：位置、法線、uv、顏色。放在先留好位置的陣列裡（一格有幾萬個點，一個個 push 手機會卡） */
class Acc {
  private n = 0;
  private pos = new Float32Array(3 * 96);
  private nor = new Int8Array(4 * 96);
  private uv = new Float32Array(2 * 96);
  private col: Uint8Array | null = null;
  private grow(): void {
    const bigger = <T extends Float32Array | Int8Array | Uint8Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(a.length * 2);
      b.set(a);
      return b;
    };
    this.pos = bigger(this.pos);
    this.nor = bigger(this.nor);
    this.uv = bigger(this.uv);
    if (this.col) this.col = bigger(this.col);
  }
  private put(p: V3, u: V2, n: V3, col?: THREE.Color): void {
    const i = this.n++;
    if (i * 3 >= this.pos.length) this.grow();
    this.pos.set(p, i * 3);
    this.nor[i * 4] = Math.round(n[0] * 127);
    this.nor[i * 4 + 1] = Math.round(n[1] * 127);
    this.nor[i * 4 + 2] = Math.round(n[2] * 127);
    this.uv.set(u, i * 2);
    if (!col) return;
    this.col ??= new Uint8Array((this.pos.length / 3) * 4).fill(255);
    this.col[i * 4] = Math.round(Math.min(1, col.r) * 255);
    this.col[i * 4 + 1] = Math.round(Math.min(1, col.g) * 255);
    this.col[i * 4 + 2] = Math.round(Math.min(1, col.b) * 255);
    this.col[i * 4 + 3] = 255;
  }
  tri(a: V3, b: V3, c: V3, ua: V2, ub: V2, uc: V2, n: V3, col?: THREE.Color): void {
    this.put(a, ua, n, col);
    this.put(b, ub, n, col);
    this.put(c, uc, n, col);
  }
  /** 三個點的法線不一樣（山坡，看起來是圓的）；朝上的面 */
  tri3(p: [V3, V3, V3], u: [V2, V2, V2], n: [V3, V3, V3], col?: THREE.Color): void {
    for (let i = 0; i < 3; i++) this.put(p[i], u[i], n[i], col);
  }
  /** 地上平平的一塊（上面朝上）：p 是平面上的點，uv 是公尺 */
  flat(a: Pt, b: Pt, c: Pt, y: number, col?: THREE.Color): void {
    // 朝上：照三角形在東北平面上的方向排（逆時針才朝上）
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const [p, q] = cross >= 0 ? [b, c] : [c, b];
    this.tri(v3(a, y), v3(p, y), v3(q, y), [a[0], a[1]], [p[0], p[1]], [q[0], q[1]], [0, 1, 0], col);
  }
  quad(a: Pt, b: Pt, c: Pt, d: Pt, y: number, col?: THREE.Color): void {
    this.flat(a, b, c, y, col);
    this.flat(a, c, d, y, col);
  }
  get empty(): boolean {
    return !this.n;
  }
  geometry(): THREE.BufferGeometry {
    const [g, n] = [new THREE.BufferGeometry(), this.n];
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    if (this.col) g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true));
    g.computeBoundingSphere();
    return g;
  }
}
/** 貼在地上的那幾層（馬路、標線、步道…）：平地的照舊放在高度 0；碰到山坡的切開、貼著山坡放到 hill */
class Layer extends Acc {
  readonly hill = new Acc();
  constructor(private readonly ground: EarthGround) {
    super();
  }
  override flat(a: Pt, b: Pt, c: Pt, y: number, col?: THREE.Color): void {
    if (!this.ground.hilly([Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1])])) return super.flat(a, b, c, y, col);
    for (const r of this.ground.drape(a, b, c))
      for (let i = 1; i + 1 < r.length; i++) {
        const [p, q, s] = [r[0], r[i], r[i + 1]].map(([x, z, h]): V3 => [x, h + 0.03, -z]);
        const u = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).cross(new THREE.Vector3(s[0] - p[0], s[1] - p[1], s[2] - p[2]));
        const L = u.length();
        if (L < 1e-6) continue;
        this.hill.tri(p, q, s, [p[0], -p[2]], [q[0], -q[2]], [s[0], -s[2]], [u.x / L, u.y / L, u.z / L], col);
      }
  }
}

/** 一圈的三角形（有洞），朝上 */
function fillRing(acc: Acc, rings: Pt[][], y: number, col?: THREE.Color, down = false): void {
  const contour = rings[0].map(([x, z]) => new THREE.Vector2(x, z));
  const holes = rings.slice(1).map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
  const all = [...rings[0], ...rings.slice(1).flat()];
  let faces: number[][];
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour, holes);
  } catch {
    return;
  }
  for (const [i, j, k] of faces) {
    const [a, b, c] = [all[i], all[j], all[k]];
    if (!down) acc.flat(a, b, c, y, col);
    else {
      // 朝下（懸空的分段底下）
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const [p, q] = cross >= 0 ? [c, b] : [b, c];
      // 打光照側面算：照朝下的算會被草地的反光染成綠的
      acc.tri(v3(a, y), v3(p, y), v3(q, y), [a[0], a[1]], [p[0], p[1]], [q[0], q[1]], [0.7, 0, 0.7], col);
    }
  }
}

/** 一圈牆（外圈逆時針、洞順時針：牆朝外），u 是沿著牆的公尺（+uOff）、v 是離地的公尺（+vOff） */
function walls(acc: Acc, ring: Pt[], y0: number, y1: number, col: THREE.Color, uOff = 0, vOff = 0): void {
  let u = uOff;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.01) continue;
    const n: [number, number, number] = [(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L];
    const [A0, B0, B1, A1] = [v3(a, y0), v3(b, y0), v3(b, y1), v3(a, y1)];
    const [ua0, ub0, ub1, ua1]: Array<[number, number]> = [
      [u, y0 + vOff],
      [u + L, y0 + vOff],
      [u + L, y1 + vOff],
      [u, y1 + vOff],
    ];
    acc.tri(A0, B0, B1, ua0, ub0, ub1, n, col);
    acc.tri(A0, B1, A1, ua0, ub1, ua1, n, col);
    u += L;
  }
}

/** 往外（d>0）、往內推 d 公尺的一圈（照每個點到中心的方向推，凸的形狀夠用） */
const scaleRing = (ring: Pt[], c: Pt, d: number): Pt[] =>
  ring.map(([x, y]) => {
    const L = Math.hypot(x - c[0], y - c[1]) || 1;
    return [x + ((x - c[0]) / L) * d, y + ((y - c[1]) / L) * d];
  });

// ---- 牆的圖（canvas 畫的，重複鋪）：white 是白天的顏色、glow 是晚上自己亮的（窗、店面）
type Painter = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;
interface Facade {
  day: THREE.CanvasTexture;
  night: THREE.CanvasTexture;
  /** 一張圖有幾格（橫、直）：晚上一格一格關燈用 */
  cells?: [number, number];
  /** 晚上最多亮幾成（傍晚） */
  litP?: number;
}
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [Math.round(w), Math.round(h)];
  return [cv, cv.getContext('2d')!];
}
function tex(cv: HTMLCanvasElement, wM: number, hM: number, aniso: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / wM, 1 / hM);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
/**
 * 一面牆的圖：bays × floors 格（每格 bayW × floorH 公尺），wall 畫整片的牆，cell 畫每一格（白天、晚上各畫一次；lit 是晚上這格亮不亮）。
 * j=0 是最下面那層（canvas 的下面）
 */
function facade(
  aniso: number,
  bayW: number,
  floorH: number,
  bays: number,
  floors: number,
  seed: number,
  litP: number,
  wall: Painter,
  cell: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, night: boolean, lit: boolean, r: number) => void,
): Facade {
  const [W, H] = [bays * bayW * PX, floors * floorH * PX];
  const [cd, gd] = canvas(W, H);
  const [cn, gn] = canvas(W, H);
  wall(gd, 0, 0, W, H);
  gn.fillStyle = '#000';
  gn.fillRect(0, 0, W, H);
  for (let i = 0; i < bays; i++)
    for (let j = 0; j < floors; j++) {
      const r = hash(seed * 997 + i * 31 + j * 131);
      const [x, y, w, h] = [i * bayW * PX, H - (j + 1) * floorH * PX, bayW * PX, floorH * PX];
      cell(gd, x, y, w, h, false, false, r);
      // 晚上每一格都畫成亮的，哪幾格真的亮由 shader 照時間決定（litWindows）
      cell(gn, x, y, w, h, true, true, r);
    }
  return { day: tex(cd, bays * bayW, floors * floorH, aniso), night: tex(cn, bays * bayW, floors * floorH, aniso), cells: [bays, floors], litP };
}
/**
 * 晚上窗戶的燈越晚越少（2026-12-21 使用者說「房子開的燈 越晚要越少」）：照台北時間，傍晚亮最多（litP），
 * 辦公大樓下班後慢慢關、住家半夜才關、百貨店面打烊就暗（便利商店這種留一點）。
 * 表是「幾點（12～36，過了半夜加 24）, 傍晚的幾成」，中間照直線算
 */
type LitCurve = Array<[number, number]>;
const LIT_OFFICE: LitCurve = [[12, 1], [19, 1], [20, 0.8], [22, 0.45], [24, 0.2], [27, 0.1], [29, 0.1], [31, 0.4], [36, 1]];
const LIT_HOME: LitCurve = [[12, 0.6], [17, 0.7], [19, 1], [22.5, 1], [24, 0.55], [25, 0.3], [27, 0.1], [29, 0.07], [30, 0.2], [31, 0.4], [36, 0.6]];
const LIT_HALL: LitCurve = [[12, 1], [18, 1], [19, 0.6], [21, 0.3], [23, 0.15], [29, 0.12], [32, 0.8], [36, 1]];
const LIT_MALL: LitCurve = [[12, 1], [21.5, 1], [22.5, 0.3], [23.5, 0.08], [34, 0.08], [35, 1], [36, 1]];
const LIT_SHOP: LitCurve = [[12, 1], [21, 1], [22, 0.6], [23, 0.3], [24, 0.15], [30, 0.12], [31, 0.3], [33, 0.7], [34, 1], [36, 1]];
/** 台北現在幾點（12～36） */
const taipeiHour = (): number => {
  const h = (Date.now() / 3_600_000 + 8) % 24;
  return h < 12 ? h + 24 : h;
};
/** 每種牆的窗戶圖有多寬（公尺）：glassF 6×1.5、officeF 4×3、homeF 4×3.2、hallF 6×1.8、mallF 4×2.4 */
const TILE_W: Record<string, number> = { g: 9, o: 12, r: 12.8, H: 10.8, M: 9.6 };
const litAt = (c: LitCurve, h: number): number => {
  for (let i = 1; i < c.length; i++) if (h <= c[i][0]) return c[i - 1][1] + ((c[i][1] - c[i - 1][1]) * (h - c[i - 1][0])) / (c[i][0] - c[i - 1][0]);
  return c[c.length - 1][1];
};
/**
 * 晚上的窗戶圖每一格都是亮的，這裡照格子（牆上的 u、v 換成第幾格）算一個亂數，小於 uLit 的才亮。
 * 每一棟的 u 從不同的地方開始（整張圖寬的倍數，白天看起來一樣），所以每一棟亮的窗不一樣。
 * 很遠的地方一格比一個像素還小：改成整面照比例變暗，才不會一閃一閃
 */
function litWindows(m: THREE.MeshLambertMaterial, uLit: { value: number }, cells: [number, number]): void {
  const uCells = { value: new THREE.Vector2(cells[0], cells[1]) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = uLit;
    sh.uniforms.uCells = uCells;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uLit;
uniform vec2 uCells;
float litHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef USE_EMISSIVEMAP
  {
    vec2 cc = vEmissiveMapUv * uCells;
    vec2 fw = fwidth(cc);
    float keep = step(litHash(floor(cc)), uLit);
    totalEmissiveRadiance *= mix(keep, uLit, smoothstep(0.3, 0.8, max(fw.x, fw.y)));
  }
#endif`,
      );
  };
}
const shade = (hex: string, k: number): string => {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, k);
  return `#${c.getHexString()}`;
};
/** 晚上亮著的窗：暖白、冷白 */
const litColor = (r: number): string => (r < 0.6 ? '#ffdfa8' : r < 0.85 ? '#f3eee0' : '#dfeaff');

export function buildEarthCity(o: EarthCityOptions): EarthCity {
  const group = new THREE.Group();
  group.name = 'earth-city';
  const D = o.data;
  const CHUNK = D.cell;
  const A = o.anisotropy;
  const G = new EarthGround(D);
  const dec = (s: string): Pt[] => decodeQ(s, D.q);
  const list = (s: string): string[] => (s ? s.split(';') : []);
  const nums = (s: string): number[] => s.split(',').map(Number);
  const inPark = (p: Pt): boolean => inRing(p, o.outline);

  // ---- 材質
  const lambert = (p: THREE.MeshLambertMaterialParameters, layer = false): THREE.MeshLambertMaterial => {
    const m = new THREE.MeshLambertMaterial(p);
    if (layer) Object.assign(m, { depthTest: false, depthWrite: false });
    return m;
  };
  // 人行道、廣場：淺灰的地磚（50 公分一塊，深淺有一點不一樣），4 公尺一張
  const paveTex = (() => {
    const [cv, g] = canvas(256, 256);
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        const k = hash(i * 13 + j * 7 + 41);
        g.fillStyle = shade('#d3cfc6', (k - 0.5) * 0.05);
        g.fillRect(i * 32, j * 32, 32, 32);
      }
    g.strokeStyle = 'rgba(120,114,104,0.35)';
    g.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) {
      g.beginPath();
      g.moveTo(i * 32, 0);
      g.lineTo(i * 32, 256);
      g.moveTo(0, i * 32);
      g.lineTo(256, i * 32);
      g.stroke();
    }
    return tex(cv, 4, 4, A);
  })();
  // 柏油：深灰，細細的顆粒、補過的一塊塊，8 公尺一張
  const asphaltTex = (() => {
    const [cv, g] = canvas(256, 256);
    g.fillStyle = '#56585c';
    g.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 9; k++) {
      g.fillStyle = `rgba(${hash(k + 300) < 0.5 ? '40,42,46' : '96,98,100'},0.12)`;
      g.fillRect(hash(k + 310) * 200, hash(k + 320) * 200, 30 + hash(k + 330) * 60, 20 + hash(k + 340) * 50);
    }
    for (let k = 0; k < 2600; k++) {
      const v = Math.floor(60 + hash(k + 900) * 70);
      g.fillStyle = `rgba(${v},${v},${v + 4},0.5)`;
      g.fillRect(hash(k * 2 + 1) * 256, hash(k * 2 + 2) * 256, 1.5, 1.5);
    }
    return tex(cv, 8, 8, A);
  })();
  // 屋頂：水泥，6 公尺一張
  const roofTex = (() => {
    const [cv, g] = canvas(128, 128);
    g.fillStyle = '#b5b3ad';
    g.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 900; k++) {
      const v = Math.floor(150 + hash(k + 70) * 60);
      g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`;
      g.fillRect(hash(k * 3 + 5) * 128, hash(k * 3 + 6) * 128, 2, 2);
    }
    g.strokeStyle = 'rgba(90,88,84,0.25)';
    g.strokeRect(0.5, 0.5, 127, 127);
    return tex(cv, 6, 6, A);
  })();

  // 玻璃帷幕：1.5 公尺一片、一層 3.8 公尺，下面 0.9 公尺是深色的層間板，玻璃上亮下暗（映著天空）
  const glassF = facade(A, 1.5, 3.8, 6, 4, 1, 0.42, (g, x, y, w, h) => {
    g.fillStyle = '#7d93a6';
    g.fillRect(x, y, w, h);
  }, (g, x, y, w, h, night, lit, r) => {
    const sp = 0.9 * PX;
    if (night) {
      if (!lit) return;
      g.fillStyle = litColor(r);
      g.globalAlpha = 0.55 + r * 0.4;
      g.fillRect(x + 2, y + 2, w - 4, h - sp - 3);
      g.globalAlpha = 1;
      return;
    }
    const grd = g.createLinearGradient(0, y, 0, y + h - sp);
    grd.addColorStop(0, shade('#bccbd8', (r - 0.5) * 0.06));
    grd.addColorStop(1, shade('#6f8598', (r - 0.5) * 0.06));
    g.fillStyle = grd;
    g.fillRect(x, y, w, h - sp);
    g.fillStyle = '#46525d';
    g.fillRect(x, y + h - sp, w, sp);
    g.fillStyle = '#d8dfe4';
    g.fillRect(x, y, 2, h);
    g.fillRect(x, y + h - sp, w, 2);
  });
  // 辦公大樓：淺色的石材、一層 3.6 公尺、3 公尺一個開間，每間一扇窗（深藍灰的玻璃、淺灰的框）
  const officeF = facade(A, 3, 3.6, 4, 4, 2, 0.36, (g, x, y, w, h) => {
    g.fillStyle = '#f1ede6';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(150,144,134,0.3)';
    for (let k = 0; k <= h; k += 0.9 * PX) {
      g.beginPath();
      g.moveTo(0, k);
      g.lineTo(w, k);
      g.stroke();
    }
  }, (g, x, y, w, h, night, lit, r) => {
    const [wx, wy, ww, wh] = [x + 0.5 * PX, y + h - 2.95 * PX, 2 * PX, 2 * PX];
    if (night) {
      if (!lit) return;
      g.fillStyle = litColor(r);
      g.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      return;
    }
    g.fillStyle = '#8f959b';
    g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
    const grd = g.createLinearGradient(0, wy, 0, wy + wh);
    grd.addColorStop(0, shade('#8ea0b0', (r - 0.5) * 0.08));
    grd.addColorStop(1, shade('#4b5a68', (r - 0.5) * 0.08));
    g.fillStyle = grd;
    g.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(wx - 2, wy + wh + 2, ww + 4, 3);
    g.fillStyle = '#8f959b';
    g.fillRect(wx + ww / 2 - 1, wy, 2, wh);
  });
  // 公寓：磁磚、一層 3.1 公尺，窗戶有一半裝了鐵窗，有些窗邊掛冷氣
  const homeF = facade(A, 3.2, 3.1, 4, 4, 3, 0.45, (g, x, y, w, h) => {
    g.fillStyle = '#f2eee6';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(160,150,138,0.22)';
    for (let k = 0; k <= w; k += 0.2 * PX) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k, h);
      g.stroke();
    }
    for (let k = 0; k <= h; k += 0.1 * PX) {
      g.beginPath();
      g.moveTo(0, k);
      g.lineTo(w, k);
      g.stroke();
    }
  }, (g, x, y, w, h, night, lit, r) => {
    const [wx, wy, ww, wh] = [x + 0.75 * PX, y + h - 2.2 * PX, 1.7 * PX, 1.3 * PX];
    if (night) {
      if (!lit) return;
      g.fillStyle = r < 0.7 ? '#ffd79c' : '#f0f4ff';
      g.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      return;
    }
    g.fillStyle = '#7d868c';
    g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
    g.fillStyle = shade('#5d6c76', (r - 0.5) * 0.1);
    g.fillRect(wx, wy, ww, wh);
    if (r < 0.5) {
      // 鐵窗：凸出來的淺灰框、一根根直條
      g.strokeStyle = '#c9ccc8';
      g.lineWidth = 2;
      g.strokeRect(wx - 5, wy - 6, ww + 10, wh + 10);
      for (let k = wx - 2; k < wx + ww + 4; k += 5) {
        g.beginPath();
        g.moveTo(k, wy - 5);
        g.lineTo(k, wy + wh + 3);
        g.stroke();
      }
    }
    if (r > 0.62) {
      // 冷氣
      g.fillStyle = '#dcdcd6';
      g.fillRect(wx + ww + 0.15 * PX, wy + wh - 0.5 * PX, 0.75 * PX, 0.5 * PX);
      g.fillStyle = '#a9aaa5';
      for (let k = 0; k < 4; k++) g.fillRect(wx + ww + 0.2 * PX, wy + wh - 0.45 * PX + k * 4, 0.65 * PX, 1.5);
    }
  });
  // 市政府：米色磁磚（橫的磁磚縫）、一格格的小方窗（淺藍灰的玻璃、深一點的框，上面、左邊有一點陰影）
  const hallF = facade(A, 1.8, 3.9, 6, 4, 4, 0.28, (g, x, y, w, h) => {
    g.fillStyle = '#ecd6ad';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(176,148,104,0.35)';
    for (let k = 0; k <= h; k += 0.3 * PX) {
      g.beginPath();
      g.moveTo(0, k);
      g.lineTo(w, k);
      g.stroke();
    }
    for (let k = 0; k <= w; k += 0.6 * PX) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k, h);
      g.stroke();
    }
  }, (g, x, y, w, h, night, lit) => {
    const [wx, wy, ww, wh] = [x + 0.35 * PX, y + h - 2.75 * PX, 1.1 * PX, 1.4 * PX];
    if (night) {
      if (lit) {
        g.fillStyle = '#eef2f5';
        g.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
      return;
    }
    g.fillStyle = 'rgba(120,96,62,0.45)';
    g.fillRect(wx - 3, wy - 3, ww + 3, wh + 3);
    g.fillStyle = '#7b8891';
    g.fillRect(wx, wy, ww, wh);
    const grd = g.createLinearGradient(0, wy, 0, wy + wh);
    grd.addColorStop(0, '#c4d3de');
    grd.addColorStop(1, '#8ea3b3');
    g.fillStyle = grd;
    g.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
    g.fillStyle = '#7b8891';
    g.fillRect(wx + ww / 2 - 1, wy, 2, wh);
  });
  /** 石材：一塊塊的石板（顏色、大小），不開窗 */
  const stone = (base: string, slabW: number, rows: Array<[number, string]>, cols: number): Facade => {
    const H = rows.reduce((a, [h]) => a + h, 0);
    const [cd, g] = canvas(cols * slabW * PX, H * PX);
    let y = 0;
    rows.forEach(([h, tone], j) => {
      for (let i = 0; i <= cols; i++) {
        const k = hash(j * 53 + i * 17 + base.length);
        g.fillStyle = shade(tone, (k - 0.5) * 0.035);
        const x0 = (i - (j % 2) * 0.5) * slabW * PX;
        g.fillRect(x0, y * PX, slabW * PX, h * PX);
        g.fillStyle = 'rgba(60,50,45,0.28)';
        g.fillRect(x0, y * PX, 1.2, h * PX);
      }
      g.fillStyle = 'rgba(60,50,45,0.3)';
      g.fillRect(0, y * PX, cols * slabW * PX, 1.2);
      y += h;
    });
    for (let k = 0; k < 1800; k++) {
      g.fillStyle = `rgba(${hash(k + 11) < 0.5 ? '255,255,255' : '0,0,0'},0.06)`;
      g.fillRect(hash(k * 2 + 3) * cd.width, hash(k * 2 + 4) * cd.height, 1.5, 1.5);
    }
    const [cn, gn] = canvas(8, 8);
    gn.fillStyle = '#000';
    gn.fillRect(0, 0, 8, 8);
    return { day: tex(cd, cols * slabW, H, A), night: tex(cn, 1, 1, A) };
  };
  // 市政府入口那幾塊：深紅褐色的花崗岩（照片）
  const graniteF = stone('#6d4a42', 1.2, [[0.9, '#6d4a42'], [0.9, '#704c43'], [0.9, '#6a4840'], [0.9, '#6f4b44']], 4);
  // 市議會：灰色花崗岩，一條條橫的石紋（寬的淺、窄的深一點，照片）
  const councilF = stone('#bfbbb3', 1.2, [[0.9, '#c3bfb7'], [0.45, '#a9a59d'], [0.9, '#c0bcb4'], [0.45, '#aaa69e']], 4);
  // 101 購物中心：藍綠色玻璃、石材的柱子，一層 5 公尺
  const mallF = facade(A, 2.4, 5, 4, 2, 5, 0.7, (g, x, y, w, h) => {
    g.fillStyle = '#a9b4b0';
    g.fillRect(x, y, w, h);
  }, (g, x, y, w, h, night, lit, r) => {
    const [gx, gy, gw, gh] = [x + 0.25 * PX, y + 1 * PX, w - 0.5 * PX, h - 1 * PX];
    if (night) {
      if (lit) {
        g.fillStyle = '#ffe2b0';
        g.globalAlpha = 0.6 + r * 0.3;
        g.fillRect(gx, gy, gw, gh);
        g.globalAlpha = 1;
      }
      return;
    }
    const grd = g.createLinearGradient(0, gy, 0, gy + gh);
    grd.addColorStop(0, '#a9cbc7');
    grd.addColorStop(1, '#5d8c88');
    g.fillStyle = grd;
    g.fillRect(gx, gy, gw, gh);
    g.fillStyle = 'rgba(220,230,228,0.6)';
    g.fillRect(gx + gw / 2 - 1, gy, 2, gh);
  });
  // 一樓店面：3 公尺一間，玻璃門窗（裡面暗暗的、上面有反光），上面一條招牌（顏色隨便挑、不寫字）
  const shopF = (() => {
    const signs = ['#c8473a', '#2f6fae', '#e2b13c', '#3b8c58', '#f1f0ea', '#6a4f8c', '#e07b39', '#2f3a45'];
    const [W, H] = [12 * PX, SHOP_H * PX];
    const [cd, g] = canvas(W, H);
    const [cn, gn] = canvas(W, H);
    g.fillStyle = '#9a9894';
    g.fillRect(0, 0, W, H);
    gn.fillStyle = '#000';
    gn.fillRect(0, 0, W, H);
    for (let i = 0; i < 4; i++) {
      const x = i * 3 * PX;
      const r = hash(i * 7 + 901);
      // 招牌
      const sy = H - 4.3 * PX;
      g.fillStyle = signs[Math.floor(hash(i * 5 + 77) * signs.length)];
      g.fillRect(x + 4, sy, 3 * PX - 8, 0.9 * PX);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x + 0.4 * PX, sy + 0.25 * PX, 3 * PX - 0.8 * PX, 0.4 * PX);
      // 玻璃
      const [gx, gy, gw, gh] = [x + 6, H - 3.1 * PX, 3 * PX - 12, 3.0 * PX];
      g.fillStyle = '#6b6f72';
      g.fillRect(gx - 3, gy - 3, gw + 6, gh + 3);
      const grd = g.createLinearGradient(gx, gy, gx + gw, gy + gh);
      grd.addColorStop(0, '#4f5a62');
      grd.addColorStop(0.45, '#2b3136');
      grd.addColorStop(1, '#3d454b');
      g.fillStyle = grd;
      g.fillRect(gx, gy, gw, gh);
      g.fillStyle = 'rgba(200,215,225,0.18)';
      g.beginPath();
      g.moveTo(gx + gw * 0.2, gy);
      g.lineTo(gx + gw * 0.45, gy);
      g.lineTo(gx + gw * 0.15, gy + gh);
      g.lineTo(gx - 0, gy + gh);
      g.fill();
      g.fillStyle = '#6b6f72';
      g.fillRect(gx + gw * (0.45 + r * 0.2), gy, 3, gh);
      // 晚上：店裡亮著、有些招牌亮
      if (r < 0.8) {
        gn.fillStyle = '#ffe1b0';
        gn.globalAlpha = 0.75;
        gn.fillRect(gx, gy, gw, gh);
        gn.globalAlpha = 1;
      }
      if (hash(i * 3 + 55) < 0.6) {
        gn.fillStyle = g.fillStyle = signs[Math.floor(hash(i * 5 + 77) * signs.length)];
        gn.globalAlpha = 0.8;
        gn.fillRect(x + 4, sy, 3 * PX - 8, 0.9 * PX);
        gn.globalAlpha = 1;
      }
    }
    return { day: tex(cd, 12, SHOP_H, A), night: tex(cn, 12, SHOP_H, A), cells: [4, 1] as [number, number], litP: 1 };
  })();

  const glowMats: THREE.MeshLambertMaterial[] = [];
  const litMats: Array<{ u: { value: number }; litP: number; curve: LitCurve }> = [];
  const wallMat = (f: Facade, glow = 1, curve?: LitCurve): THREE.MeshLambertMaterial => {
    const m = lambert({ map: f.day, vertexColors: true, emissive: 0xffffff, emissiveMap: f.night, emissiveIntensity: 0 });
    m.userData.glow = glow;
    glowMats.push(m);
    if (curve && f.cells) {
      const u = { value: f.litP ?? 1 };
      litMats.push({ u, litP: f.litP ?? 1, curve });
      litWindows(m, u, f.cells);
    }
    return m;
  };
  const M = {
    g: wallMat(glassF, 1, LIT_OFFICE),
    o: wallMat(officeF, 1, LIT_OFFICE),
    r: wallMat(homeF, 1, LIT_HOME),
    H: wallMat(hallF, 0.8, LIT_HALL),
    K: wallMat(graniteF, 0),
    C: wallMat(councilF, 0),
    M: wallMat(mallF, 1, LIT_MALL),
    shop: wallMat(shopF, 1, LIT_SHOP),
    roof: lambert({ map: roofTex, vertexColors: true }),
    ground: lambert({ map: paveTex }, true),
    grass: o.grass.clone(),
    path: lambert({ map: paveTex, color: 0xf2eee6 }, true),
    water: lambert({ color: 0x6f9fbf, emissive: 0x0b2236, emissiveIntensity: 0.4 }, true),
    road: lambert({ map: asphaltTex }, true),
    white: lambert({ color: 0xf2f2ee }, true),
    yellow: lambert({ color: 0xe8b830 }, true),
    zebra: lambert({ color: 0xf4f4f0 }, true),
    pole: lambert({ color: 0x6e7378 }),
    dark: lambert({ color: 0x26292c }),
    lensG: lambert({ color: 0x1d3d29, emissive: 0x52ff86, emissiveIntensity: 0.9 }),
    lensR: lambert({ color: 0x3d1d1d, emissive: 0xff4b3a, emissiveIntensity: 0.9 }),
    lamp: lambert({ color: 0xfbf6ea, emissive: 0xffe6b8, emissiveIntensity: 0 }),
    ribbon: lambert({ color: 0x8cc3c1, emissive: 0xfff1d6, emissiveIntensity: 0 }),
    // 空橋：淺灰色的橋面、柱子（底下照不到太陽，自己亮一點才不會黑黑的），兩邊淡藍綠色的玻璃
    deck: lambert({ color: 0xd9d7d1, emissive: 0x3a3a38 }),
    skyGlass: lambert({ color: 0xa9d6d8, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }),
    trunk: lambert({ color: 0x6e5640 }),
    crown: lambert({ color: 0xffffff, flatShading: true }),
    // 球場、操場的跑道
    court: lambert({ color: 0x6f9f8a }, true),
    track: lambert({ color: 0xb0604a }, true),
    // 公園：遊戲場的軟墊、遊具
    play: lambert({ color: 0xd08a5e }, true),
    kit: lambert({ color: 0xffffff, vertexColors: true }),
    // 高架：橋面、水泥（底下照不到太陽，自己亮一點）
    span: lambert({ map: asphaltTex }),
    concrete: lambert({ color: 0xc9c7c0, emissive: 0x2e2e2c }),
    // 山坡：草地的圖乘上顏色（樹林深一點）；房子旁邊的鋪面
    slope: o.grass.clone() as THREE.MeshLambertMaterial,
    slopePave: lambert({ map: paveTex }),
    wood: lambert({ color: 0xffffff, vertexColors: true }),
  };
  Object.assign(M.grass, { depthTest: false, depthWrite: false });
  M.slope.vertexColors = true;
  /** 貼在山坡上的那幾層：比深度（山後面的不畫），不寫深度，照順序一層蓋一層 */
  const onHill = (m: THREE.Material): THREE.Material => {
    const c = m.clone();
    Object.assign(c, { depthTest: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    return c;
  };
  const HM: Record<string, THREE.Material> = Object.fromEntries((['path', 'water', 'road', 'white', 'yellow', 'zebra', 'grass', 'court', 'track', 'play'] as const).map((k) => [k, onHill(M[k])]));
  M.ribbon.userData.glow = 0.5;
  glowMats.push(M.ribbon);

  // 路燈晚上的光：燈頭旁邊一圈（Points）、地上一圈（貼在地上的方塊），疊加上去；白天不畫
  const glowTex = (inner: string, outer: string): THREE.CanvasTexture => {
    const [cv, g] = canvas(64, 64);
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, inner);
    rg.addColorStop(0.35, outer);
    rg.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const lampGlow = {
    pool: new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,222,165,0.95)', 'rgba(255,205,140,0.5)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, visible: false, fog: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }),
    halo: new THREE.PointsMaterial({ map: glowTex('rgba(255,240,205,0.95)', 'rgba(255,214,150,0.35)'), size: 2.6, sizeAttenuation: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, visible: false, fog: false }),
  };

  // ---- 讀資料
  /** h、mh：屋頂、底離平地多高（山坡上的已經加上地面）；y：一樓的地面，lo：牆往下到哪裡（斜坡低的那一邊） */
  type Bld = { rings: Pt[][]; box: Box; c: Pt; h: number; mh: number; y: number; lo: number; style: string; col: THREE.Color; k: number; area: number };
  const PALETTE: Record<string, string[]> = {
    g: ['#a9c3d8', '#9fb6c4', '#b7c7c9', '#8fa7b8', '#c2c9cc', '#a7bdb2', '#b9b4aa'],
    o: ['#f4efe6', '#e6dfd3', '#d9d7d1', '#ece2cf', '#d2ccc2', '#e9e4da', '#c9c5bd'],
    r: ['#f2ebdf', '#e8ddcb', '#dcd6cc', '#e9d9c3', '#d6cdbf', '#f3eee4', '#cbc1b4', '#e2d2c2'],
  };
  const blds: Bld[] = [];
  const bGrid = new Grid<Bld>(20);
  /** 擋視線的房子（離地高的分段也算） */
  const sGrid = new Grid<Bld>(20);
  const readBld = (s: string, hilly: boolean): Bld | null => {
    const i = s.indexOf(':');
    const [h, mh, style, colour] = s.slice(0, i).split(',');
    const rings = s
      .slice(i + 1)
      .split('/')
      .map(dec)
      .filter((r) => r.length >= 3);
    if (!rings.length) return null;
    const outer = rings[0];
    const c: Pt = [outer.reduce((a, p) => a + p[0], 0) / outer.length, outer.reduce((a, p) => a + p[1], 0) / outer.length];
    const k = hashAt(c[0], c[1], 7);
    const pal = PALETTE[style];
    const col = new THREE.Color(colour || (pal ? pal[Math.floor(k * pal.length)] : '#ffffff'));
    const area = Math.abs(outer.reduce((a, p, j) => a + p[0] * outer[(j + 1) % outer.length][1] - outer[(j + 1) % outer.length][0] * p[1], 0) / 2);
    let [y, lo] = [0, 0];
    if (hilly) {
      const low = Math.min(...outer.map((p) => G.heightAt(p)));
      // 斜坡上：一樓的地面在最低和中間的一半，牆往下伸到最低的地方
      y = (low + Math.max(low, G.heightAt(c))) / 2;
      lo = low - (y > 0.05 ? 0.4 : 0);
    }
    const b: Bld = { rings, box: boxOf(outer), c, h: Number(h) + y, mh: Number(mh) + y, y, lo, style, col, k, area };
    blds.push(b);
    sGrid.add(b.box, b);
    if (style === 'D') {
      // 市議會的圓筒底下是柱子和大廳：擋路的只有裡面的大廳（往裡縮 3 公尺），柱子蓋的時候加
      const core = scaleRing(outer, c, -3);
      bGrid.add(boxOf(core), { ...b, rings: [core], box: boxOf(core) });
    } else if (b.mh - y < PASS_H) bGrid.add(b.box, b);
    return b;
  };
  type Road = { cls: string; w: number; lanes: number; two: boolean; pts: Pt[]; no?: number[] };
  const roads: Road[] = list(D.r).map((s) => {
    const i = s.indexOf(':');
    const [cls, w, lanes, two, no, mid] = s.slice(0, i).split(',');
    return { cls, w: Number(w), lanes: Number(lanes), two: two === '1', pts: dec(s.slice(i + 1)), ...(no ? { no: no.split('.').map(Number) } : {}), ...(mid ? { mid: mid.split('.').map(Number) } : {}) };
  });
  /** 每一段馬路（樹林種樹要避開） */
  const rGrid = new Grid<{ a: Pt; b: Pt; hw: number }>(40);
  for (const r of roads)
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [a, b, m] = [r.pts[i], r.pts[i + 1], r.w / 2 + 3];
      rGrid.add([Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m], { a, b, hw: r.w / 2 });
    }
  const roadNear = (p: Pt, m: number): boolean => rGrid.at(p).some((s) => segDist(p, s.a, s.b) < s.hw + m);
  const jGrid = new Grid<[number, number, number]>(20);
  for (const s of list(D.j)) {
    const [x, y, r] = nums(s);
    jGrid.add([x - r, y - r, x + r, y + r], [x, y, r]);
  }
  type Cross = { a: Pt; b: Pt; w: number; sig: boolean };
  const xGrid = new Grid<Cross>(20);
  /** 標線在路口、斑馬線前斷開 */
  const noLine = (p: Pt): boolean =>
    jGrid.at(p).some(([x, y, r]) => Math.hypot(p[0] - x, p[1] - y) < r) ||
    xGrid.at(p).some((c) => {
      const d = segDist(p, c.a, c.b);
      return d < c.w / 2 + 1.5;
    });
  /** k：綠地是哪一種（g 草地、w 樹林、t 跑道、c 球場） */
  type Area = { rings: Pt[][]; box: Box; k: string };
  const areas = (s: string): Area[] =>
    list(s).flatMap((str) => {
      const i = str.indexOf(':');
      const rings = str
        .slice(i + 1)
        .split('/')
        .map(dec)
        .filter((r) => r.length >= 3);
      return rings.length ? [{ rings, box: boxOf(rings[0]), k: i > 0 ? str.slice(0, i) : 'g' }] : [];
    });
  /** 大片的（地圖用） */
  const bigGreens = areas(D.g);
  const bigWaters = areas(D.w);
  const wGrid = new Grid<Area>(50);
  type Tree = { at: Pt; r: number; h: number };
  /** 路邊的路燈（2026-12-21 使用者說「路上晚上可以開路燈嗎」）：燈桿、伸到路上的燈臂、燈頭 */
  type StreetLamp = { at: Pt; face: Pt; h: number; arm: number };
  /** 高架的一段：兩頭在哪、多高（離平地） */
  type Deck = { rail: boolean; w: number; a: Pt; ha: number; b: Pt; hb: number };
  /** 高架下來的斜坡，低到人走不過去的那一段擋路 */
  const dGrid = new Grid<Deck>(20);
  /** 擋路的細東西（樹幹、號誌桿、路燈）：[東, 北, 半徑] */
  const poleGrid = new Grid<[number, number, number]>(5);
  const addPole = (p: Pt, r: number): void => poleGrid.add([p[0] - r, p[1] - r, p[0] + r, p[1] + r], [p[0], p[1], r]);
  /** 行人號誌：在斑馬線兩頭的人行道上（斑馬線旁邊），燈朝對面 */
  type Signal = { at: Pt; face: Pt; red: boolean };
  const signalsOf = (c: Cross): Signal[] => {
    if (!c.sig) return [];
    const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    const d: Pt = [(c.b[0] - c.a[0]) / L, (c.b[1] - c.a[1]) / L];
    const n: Pt = [-d[1], d[0]];
    const side = c.w / 2 + 0.45;
    const red = hashAt(c.a[0], c.a[1], 3) < 0.5;
    return [
      { at: [c.a[0] - d[0] * 0.9 + n[0] * side, c.a[1] - d[1] * 0.9 + n[1] * side], face: d, red },
      { at: [c.b[0] + d[0] * 0.9 - n[0] * side, c.b[1] + d[1] * 0.9 - n[1] * side], face: [-d[0], -d[1]], red },
    ];
  };

  // ---- 地面：整片人行道的地磚（國館挖掉）
  {
    // 往外多鋪一點：站在邊上看出去不會看到地面的盡頭（霧裡面）
    const [x0, y0, x1, y1] = [D.box[0] - 1000, D.box[1] - 1000, D.box[2] + 1000, D.box[3] + 1000];
    const acc = new Acc();
    fillRing(acc, [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      [...o.outline].reverse(),
    ], 0);
    const ground = new THREE.Mesh(acc.geometry(), M.ground);
    ground.receiveShadow = true;
    ground.renderOrder = LAYER.ground;
    ground.matrixAutoUpdate = false;
    group.add(ground);
  }

  // ---- 一格一格：走近才讀、才蓋
  interface Chunk {
    key: string;
    i: number;
    j: number;
    c: Pt;
    /** 0 還沒讀、1 在讀、2 讀到了還沒整理好、3 整理好了 */
    state: 0 | 1 | 2 | 3;
    /** 讀失敗：等一下再讀 */
    retryAt: number;
    hilly: boolean;
    blds: Bld[];
    roads: Array<{ road: Road; i: number; start: number }>;
    crosses: Cross[];
    greens: Area[];
    waters: Area[];
    paths: Array<{ w: number; a: Pt; b: Pt }>;
    trees: Tree[];
    kits: Kit[];
    signals: Signal[];
    lamps: Pt[];
    slamps: StreetLamp[];
    skies: Array<{ w: number; a: Pt; b: Pt }>;
    pillars: Pt[];
    posts: Pt[];
    decks: Deck[];
    legs: Array<[number, number, number]>;
    /** 樹林的樹（第一次蓋的時候才種） */
    woods: Array<[number, number, number]> | null;
    /** 整理到一半、蓋到一半 */
    job: Generator<'step' | 'mesh', void> | null;
    built: boolean;
    root: THREE.Group | null;
    /** 走近才畫的：小東西、樹、樹林 */
    small: THREE.Object3D[];
    treeM: THREE.Object3D[];
    woodM: THREE.Object3D[];
  }
  const chunks = new Map<string, Chunk>();
  const keyOf = (p: Pt): string => `${Math.floor(p[0] / CHUNK)}_${Math.floor(p[1] / CHUNK)}`;
  const chunkOf = (key: string, state: 0 | 3): Chunk => {
    let ch = chunks.get(key);
    if (!ch) {
      const [i, j] = key.split('_').map(Number);
      const c: Pt = [(i + 0.5) * CHUNK, (j + 0.5) * CHUNK];
      ch = { key, i, j, c, state, retryAt: 0, hilly: false, blds: [], roads: [], crosses: [], greens: [], waters: [], paths: [], trees: [], kits: [], signals: [], lamps: [], slamps: [], skies: [], pillars: [], posts: [], decks: [], legs: [], woods: null, job: null, built: false, root: null, small: [], treeM: [], woodM: [] };
      ch.hilly = G.hilly([c[0] - CHUNK / 2, c[1] - CHUNK / 2, c[0] + CHUNK / 2, c[1] + CHUNK / 2]);
      chunks.set(key, ch);
    }
    return ch;
  };
  for (const key of D.cells) chunkOf(key, 0);
  // 只有山坡、沒有別的東西的格子
  for (let j = 0; j < (D.box[3] - D.box[1]) / CHUNK; j++)
    for (let i = 0; i < (D.box[2] - D.box[0]) / CHUNK; i++) {
      const c: Pt = [D.box[0] + (i + 0.5) * CHUNK, D.box[1] + (j + 0.5) * CHUNK];
      if (G.hilly([c[0] - CHUNK / 2, c[1] - CHUNK / 2, c[0] + CHUNK / 2, c[1] + CHUNK / 2])) chunkOf(keyOf(c), 3);
    }
  for (const road of roads) {
    let start = 0;
    for (let i = 0; i + 1 < road.pts.length; i++) {
      const [a, b] = [road.pts[i], road.pts[i + 1]];
      chunkOf(keyOf([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), 3).roads.push({ road, i, start });
      start += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
  }
  const chunkList = [...chunks.values()];

  /** 開始讀一格 */
  function request(ch: Chunk): void {
    if (ch.state !== 0 || performance.now() < ch.retryAt) return;
    ch.state = 1;
    o.cell(ch.key).then(
      (raw) => {
        ch.state = 2;
        ch.job = read(ch, raw);
      },
      () => {
        ch.state = 0;
        ch.retryAt = performance.now() + 4000;
      },
    );
  }
  /** 整理讀到的一格（一小步一小步，每一步 1 毫秒上下） */
  function* read(ch: Chunk, raw: EarthCell): Generator<'step', void> {
    let n = 0;
    for (const s of list(raw.b ?? '')) {
      const b = readBld(s, ch.hilly);
      if (b) ch.blds.push(b);
      if (++n % 25 === 0) yield 'step';
    }
    yield 'step';
    for (const s of list(raw.x ?? '')) {
      const [x1, y1, x2, y2, w, sig] = nums(s);
      const c: Cross = { a: [x1, y1], b: [x2, y2], w, sig: sig === 1 };
      ch.crosses.push(c);
      xGrid.add([Math.min(c.a[0], c.b[0]) - 6, Math.min(c.a[1], c.b[1]) - 6, Math.max(c.a[0], c.b[0]) + 6, Math.max(c.a[1], c.b[1]) + 6], c);
      for (const g of signalsOf(c)) {
        ch.signals.push(g);
        addPole(g.at, 0.12);
      }
    }
    ch.greens = areas(raw.g ?? '');
    ch.waters = areas(raw.w ?? '');
    for (const w of ch.waters) wGrid.add(w.box, w);
    yield 'step';
    for (const s of list(raw.f ?? '')) {
      const i = s.indexOf(':');
      const [a, b] = dec(s.slice(i + 1));
      ch.paths.push({ w: Number(s.slice(0, i)), a, b });
    }
    for (const s of list(raw.t ?? '')) {
      const [x, y, r, h] = nums(s);
      ch.trees.push({ at: [x, y], r, h });
      addPole([x, y], Math.max(0.12, Math.min(0.35, r * 0.08)));
    }
    for (const s of list(raw.y ?? '')) {
      const k = readKit(s);
      ch.kits.push(k);
      for (const [at, r] of kitPoles(k)) addPole(at, r);
    }
    yield 'step';
    for (const s of list(raw.l ?? '')) {
      ch.lamps.push(nums(s) as Pt);
      addPole(nums(s) as Pt, 0.15);
    }
    for (const s of list(raw.s ?? '')) {
      const [x, y, fx, fy, h, arm] = nums(s);
      ch.slamps.push({ at: [x, y], face: [fx, fy], h, arm });
      addPole([x, y], 0.15);
    }
    for (const s of list(raw.k ?? '')) {
      const [w, x1, y1, x2, y2] = nums(s);
      ch.skies.push({ w, a: [x1, y1], b: [x2, y2] });
    }
    for (const s of list(raw.kp ?? '')) {
      ch.pillars.push(nums(s) as Pt);
      addPole(nums(s) as Pt, 0.5);
    }
    ch.posts = list(raw.ko ?? '').map((s) => nums(s) as Pt);
    for (const s of list(raw.v ?? '')) {
      const [kind, ...v] = s.split(',');
      const [w, x1, y1, h1, x2, y2, h2] = v.map(Number);
      const [a, b]: [Pt, Pt] = [[x1, y1], [x2, y2]];
      const d: Deck = { rail: kind === 't', w, a, ha: h1 + G.heightAt(a), b, hb: h2 + G.heightAt(b) };
      ch.decks.push(d);
      if (Math.min(h1, h2) < PASS_H + 0.5) dGrid.add([Math.min(a[0], b[0]) - w / 2, Math.min(a[1], b[1]) - w / 2, Math.max(a[0], b[0]) + w / 2, Math.max(a[1], b[1]) + w / 2], d);
    }
    for (const s of list(raw.p ?? '')) {
      const [x, y, h] = nums(s);
      ch.legs.push([x, y, h]);
      addPole([x, y], 0.75);
    }
  }
  const ready = (ch: Chunk | undefined): boolean => !ch || ch.state === 3;
  /** 可以蓋了：自己和旁邊八格都整理好了（邊上的房子、斑馬線才查得到） */
  const canBuild = (ch: Chunk): boolean => {
    if (ch.state !== 3) return false;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!ready(chunks.get(`${ch.i + a}_${ch.j + b}`))) return false;
    return true;
  };
  /** 離 p 多遠（格子的邊算起） */
  const away = (ch: Chunk, p: Pt): number => Math.hypot(Math.max(0, Math.abs(p[0] - ch.c[0]) - CHUNK / 2), Math.max(0, Math.abs(p[1] - ch.c[1]) - CHUNK / 2));

  /** 樹林：一格格亂亂地種，避開馬路、步道、房子、水（位置固定，第一次蓋的時候種） */
  function* plant(ch: Chunk): Generator<'step', Array<[number, number, number]>> {
    const out: Array<[number, number, number]> = [];
    const flat = ch.greens.filter((g) => g.k === 'w');
    if (!ch.hilly && !flat.length) return out;
    const [x0, y0] = [ch.c[0] - CHUNK / 2, ch.c[1] - CHUNK / 2];
    const N = Math.floor(CHUNK / WOOD_GAP);
    const lookouts = o.lookouts ?? [];
    // 這一格和旁邊格子的步道
    const near = new Grid<{ w: number; a: Pt; b: Pt }>(20);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const q of chunks.get(`${ch.i + a}_${ch.j + b}`)?.paths ?? []) near.add([Math.min(q.a[0], q.b[0]) - 4, Math.min(q.a[1], q.b[1]) - 4, Math.max(q.a[0], q.b[0]) + 4, Math.max(q.a[1], q.b[1]) + 4], q);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const [gx, gy] = [x0 + (i + 0.5) * WOOD_GAP, y0 + (j + 0.5) * WOOD_GAP];
        const p: Pt = [gx + (hashAt(gx, gy, 11) - 0.5) * WOOD_GAP * 0.8, gy + (hashAt(gx, gy, 12) - 0.5) * WOOD_GAP * 0.8];
        const c = G.coverAt(...G.quad(p));
        if (c === ' ' ? !flat.some((g) => inBox(p, g.box) && inRing(p, g.rings[0]) && !g.rings.slice(1).some((h) => inRing(p, h))) : c !== 'w') continue;
        if (lookouts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 28)) continue;
        if (inPark(p) || roadNear(p, 2.2) || inBuilding(p, 2) || inWater(p) || near.at(p).some((q) => segDist(p, q.a, q.b) < q.w / 2 + 0.9)) continue;
        out.push([p[0], p[1], hashAt(gx, gy, 13)]);
      }
      if (i % 6 === 5) yield 'step';
    }
    for (const [x, y] of out) addPole([x, y], 0.22);
    return out;
  }

  /** 一條粗線（一段一段的長方形，轉彎、接頭的地方補一個圓） */
  const strip = (acc: Acc, a: Pt, b: Pt, hw: number, y: number, capA: boolean, capB: boolean): void => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.01) return;
    const n: Pt = [(-(b[1] - a[1]) / L) * hw, ((b[0] - a[0]) / L) * hw];
    acc.quad([a[0] + n[0], a[1] + n[1]], [a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], y);
    const cap = (p: Pt): void => {
      const N = 12;
      for (let k = 0; k < N; k++) {
        const [t0, t1] = [(k / N) * Math.PI * 2, ((k + 1) / N) * Math.PI * 2];
        acc.flat(p, [p[0] + Math.cos(t0) * hw, p[1] + Math.sin(t0) * hw], [p[0] + Math.cos(t1) * hw, p[1] + Math.sin(t1) * hw], y);
      }
    };
    if (capA) cap(a);
    if (capB) cap(b);
  };
  /** 一段標線：從 a 到 b、往左偏 off 公尺，寬 w；dash 是 [畫, 空]（公尺，沒有就實線）；start 是這一段前面已經多長（虛線接得起來） */
  const line = (acc: Acc, a: Pt, b: Pt, off: number, w: number, dash: [number, number] | null, start: number): void => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) return;
    const d: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const n: Pt = [-d[1], d[0]];
    const step = dash ? dash[0] + dash[1] : 4;
    const piece = dash ? dash[0] : 4;
    let s = dash ? (step - (start % step)) % step : 0;
    for (; s < L; s += step) {
      const [s0, s1] = [s, Math.min(L, s + piece)];
      if (s1 - s0 < 0.2) continue;
      const mid: Pt = [a[0] + d[0] * (s0 + s1) / 2 + n[0] * off, a[1] + d[1] * (s0 + s1) / 2 + n[1] * off];
      if (noLine(mid)) continue;
      const P = (t: number, k: number): Pt => [a[0] + d[0] * t + n[0] * (off + k), a[1] + d[1] * t + n[1] * (off + k)];
      acc.quad(P(s0, -w / 2), P(s1, -w / 2), P(s1, w / 2), P(s0, w / 2), 0);
    }
  };

  // ---- 特別的：招牌（金色的字）、市議會的圓筒
  const signTex = (lines: Array<{ text: string; size: number }>, vertical: boolean, wM: number, hM: number): THREE.CanvasTexture => {
    const S = 64;
    const [cv, g] = canvas(wM * S, hM * S);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const font = (px: number, latin: boolean): string => (latin ? `600 ${px}px "Times New Roman", "Noto Serif", serif` : `700 ${px}px "Noto Serif TC", "Noto Serif CJK TC", "Songti TC", "PMingLiU", "MingLiU", serif`);
    const draw = (t: string, x: number, y: number, px0: number): void => {
      const latin = /^[\x20-\x7e]+$/.test(t);
      g.font = font(px0, latin);
      // 字比招牌寬就縮小（左右各留一點邊）
      const wide = g.measureText(t).width;
      const px = wide > cv.width * 0.94 ? (px0 * cv.width * 0.94) / wide : px0;
      g.font = font(px, latin);
      g.fillStyle = 'rgba(40,24,8,0.55)';
      g.fillText(t, x + px * 0.04, y + px * 0.05);
      const grd = g.createLinearGradient(0, y - px / 2, 0, y + px / 2);
      grd.addColorStop(0, '#f3d98c');
      grd.addColorStop(0.55, '#c99a3e');
      grd.addColorStop(1, '#8d6522');
      g.fillStyle = grd;
      g.fillText(t, x, y);
    };
    if (vertical) {
      const t = lines[0].text;
      const px = lines[0].size * S;
      [...t].forEach((ch, k) => draw(ch, cv.width / 2, (k + 0.5) * (cv.height / t.length), px));
    } else {
      let y = 0;
      const total = lines.reduce((a, l) => a + l.size * 1.25, 0);
      y = (hM - total) / 2;
      for (const l of lines) {
        const px = l.size * S;
        const spaced = /^[\x20-\x7e]+$/.test(l.text) ? l.text : [...l.text].join('\u2002');
        draw(spaced, cv.width / 2, (y + l.size * 0.62) * S, px);
        y += l.size * 1.25;
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = A;
    return t;
  };
  const signMat = (t: THREE.Texture): THREE.MeshLambertMaterial => {
    const m = lambert({ map: t, transparent: true, alphaTest: 0.05, emissive: 0xffd98a, emissiveMap: t, emissiveIntensity: 0, depthWrite: false });
    m.userData.glow = 0.35;
    glowMats.push(m);
    return m;
  };
  /** b 的外圈裡朝 dir 那一面最長的牆：[起點, 終點, 朝外的方向] */
  const faceOf = (b: Bld, dir: Pt): [Pt, Pt, Pt] | null => {
    let best: [Pt, Pt, Pt] | null = null;
    let bestL = 0;
    const r = b.rings[0];
    for (let i = 0; i < r.length; i++) {
      const [a, c] = [r[i], r[(i + 1) % r.length]];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (L < 1) continue;
      const n: Pt = [(c[1] - a[1]) / L, -(c[0] - a[0]) / L];
      if (n[0] * dir[0] + n[1] * dir[1] < 0.9) continue;
      // 同一個方向的牆，取最外面的那一面（最外面、夠長）
      const score = L + (a[0] * dir[0] + a[1] * dir[1]) * 2;
      if (!best || score > bestL) [best, bestL] = [[a, c, n], score];
    }
    return best;
  };
  /** 貼在牆上的一片（平的）：中心在 a→c 那一面的 t 處、離地 y，寬 w、高 h，朝外 n */
  const onWall = (parent: THREE.Object3D, m: THREE.Material, a: Pt, c: Pt, n: Pt, t: number, y: number, w: number, h: number, out = 0.06): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    const p: Pt = [a[0] + (c[0] - a[0]) * t + n[0] * out, a[1] + (c[1] - a[1]) * t + n[1] * out];
    mesh.position.set(p[0], y, -p[1]);
    mesh.rotation.y = Math.atan2(n[0], -n[1]);
    parent.add(mesh);
    return mesh;
  };
  let hall: Bld[] = [];
  let hallC: Pt = [0, 0];
  const doorMat = lambert({ color: 0x23272b });
  const doorGlass = lambert({ color: 0x3f4b54, emissive: 0xffe3b5, emissiveIntensity: 0 });
  doorGlass.userData.glow = 0.5;
  glowMats.push(doorGlass);
  /** 入口那塊朝哪邊（東西南北） */
  const hallDir = (b: Bld): Pt => {
    const v: Pt = [b.c[0] - hallC[0], b.c[1] - hallC[1]];
    return Math.abs(v[0]) > Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])];
  };
  /** 每個方向最外面的那塊入口（東門前面還有一段門廊：門、招牌貼在門廊外面） */
  const hallGates = new Set<Bld>();
  function findHall(): void {
    const now = blds.filter((b) => b.style === 'K' || b.style === 'H');
    if (now.length === hall.length) return;
    hall = now;
    hallC = [hall.reduce((a, b) => a + b.c[0], 0) / hall.length, hall.reduce((a, b) => a + b.c[1], 0) / hall.length];
    hallGates.clear();
    for (const b of hall.filter((x) => x.style === 'K' && x.area >= 250)) {
      const d = hallDir(b);
      const prev = [...hallGates].find((x) => `${hallDir(x)}` === `${d}`);
      if (!prev) hallGates.add(b);
      else if (b.c[0] * d[0] + b.c[1] * d[1] > prev.c[0] * d[0] + prev.c[1] * d[1]) {
        hallGates.delete(prev);
        hallGates.add(b);
      }
    }
  }
  /** 市政府：入口那幾塊（花崗岩）朝外那一面一個大門；西邊、東邊的招牌 */
  const hallExtras = (b: Bld, parent: THREE.Object3D): void => {
    findHall();
    if (!hallGates.has(b)) return;
    const dir = hallDir(b);
    const f = faceOf(b, dir);
    if (!f) return;
    const [a, c, n] = f;
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    // 大門：深色的開口（約 10 公尺寬、7 公尺高），裡面玻璃門
    const dw = Math.min(10, L * 0.45);
    onWall(parent, doorMat, a, c, n, 0.5, 3.6, dw, 7.2, 0.05);
    onWall(parent, doorGlass, a, c, n, 0.5, 2.4, dw - 1.2, 4.6, 0.07);
    if (dir[0] < 0) {
      // 西邊（市民廣場）：「臺北市政府」、下面「TAIPEI CITY HALL」
      const t = signTex(
        [
          { text: '臺北市政府', size: 1.9 },
          { text: 'TAIPEI CITY HALL', size: 1.05 },
        ],
        false,
        15,
        4.4,
      );
      onWall(parent, signMat(t), a, c, n, 0.5, Math.min(b.h - 3.2, 11.6), 15, 4.4, 0.09);
    } else if (dir[0] > 0) {
      // 東邊：直的「臺北市政府」，在右邊（從外面看）
      const t = signTex([{ text: '臺北市政府', size: 1.6 }], true, 2.2, 9.5);
      // 從外面（東邊）看，右邊是北邊
      const tRight = c[1] - a[1] > 0 ? 0.82 : 0.18;
      onWall(parent, signMat(t), a, c, n, tRight, Math.min(b.h - 5.5, 10.5), 2.2, 9.5, 0.09);
    }
  };
  /** 市議會的圓筒：用圓筒那一圈的點找圓心、半徑（最小平方法），正面是離大樓最遠的那個方向 */
  const drumExtras = (b: Bld, parent: THREE.Object3D, acc: Record<string, Acc>): void => {
    const council = blds.filter((x) => x.style === 'C').sort((x, y) => y.area - x.area)[0] as Bld | undefined;
    const ring = b.rings[0];
    // 圓筒接著大樓那一邊是直的：只用離大樓中心比較遠的點算圓
    const far = council ? ring.filter((p) => Math.hypot(p[0] - council.c[0], p[1] - council.c[1]) > Math.hypot(b.c[0] - council.c[0], b.c[1] - council.c[1]) * 0.6) : ring;
    const pts = far.length >= 5 ? far : ring;
    // Kasa 圓：x² + y² + Dx + Ey + F = 0
    let [sx, sy, sxx, syy, sxy, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
    const [mx, my] = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
    for (const [px, py] of pts) {
      const [x, y] = [px - mx, py - my];
      const z = x * x + y * y;
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
      sxz += x * z;
      syz += y * z;
      sz += z;
    }
    const N = pts.length;
    // 解 [sxx sxy sx; sxy syy sy; sx sy N] [D E F] = -[sxz syz sz]
    const m3 = new THREE.Matrix3().set(sxx, sxy, sx, sxy, syy, sy, sx, sy, N);
    const inv = m3.clone().invert();
    const rhs = new THREE.Vector3(-sxz, -syz, -sz).applyMatrix3(inv);
    const cx = mx - rhs.x / 2;
    const cy = my - rhs.y / 2;
    const R = Math.sqrt(Math.max(1, rhs.x * rhs.x / 4 + rhs.y * rhs.y / 4 - rhs.z));
    if (!Number.isFinite(R) || R > 60) return;
    const front = council ? Math.atan2(b.c[1] - council.c[1], b.c[0] - council.c[0]) : -Math.PI / 2;
    const theta = (phi: number): number => Math.atan2(Math.cos(phi), -Math.sin(phi));
    const H = b.h;
    const lift = 4.2;
    const c0: Pt = [cx, cy];
    // 圓筒：底下 lift 公尺是柱子和裡面的大廳（玻璃），上面石材，再上面一圈往裡縮的藍綠色窗、最上面一圈石材
    walls(acc.C, ring, lift, H - 4.1, new THREE.Color(0xffffff));
    walls(acc.ribbon, scaleRing(ring, c0, -0.35), H - 4.1, H - 2.7, new THREE.Color(0xffffff));
    const top = scaleRing(ring, c0, 0.25);
    walls(acc.C, top, H - 2.7, H, new THREE.Color(0xffffff));
    fillRing(acc.roof, [top], H, new THREE.Color(0xdedbd4));
    fillRing(acc.C, [ring], lift, new THREE.Color(0xd5d2cb), true);
    fillRing(acc.C, [scaleRing(ring, c0, -0.35)], H - 2.7, new THREE.Color(0xd5d2cb), true);
    walls(acc.lobby, scaleRing(ring, c0, -3), 0, lift, new THREE.Color(0xffffff));
    // 柱子：圓筒邊往裡 1 公尺，6 公尺一根（前面那一半），灰色石材
    const pillar = new THREE.CylinderGeometry(0.55, 0.55, lift, 12);
    const stoneMat = lambert({ color: 0xbdb8ae });
    for (let k = -6; k <= 6; k++) {
      const phi = front + (k * 6) / R;
      const p: Pt = [cx + Math.cos(phi) * (R - 1), cy + Math.sin(phi) * (R - 1)];
      if (!inRing(p, ring)) continue;
      const m = new THREE.Mesh(pillar, stoneMat);
      m.position.set(p[0], lift / 2, -p[1]);
      m.castShadow = true;
      parent.add(m);
      poleGrid.add([p[0] - 0.6, p[1] - 0.6, p[0] + 0.6, p[1] + 0.6], [p[0], p[1], 0.55]);
    }
    // 「臺北市議會」：貼著圓筒正面的金色字（一段圓弧），下面正中間一個深色的開口
    // 圓筒的外框是多邊形，有些點比算出來的圓凸出去：字貼在正面那一段最外面的點外面一點，才不會被牆吃掉
    const signW = 14;
    const span = signW / R / 2 + 0.05;
    const Rout = ring.reduce((m, p) => {
      const d = Math.atan2(p[1] - cy, p[0] - cx) - front;
      const dd = Math.atan2(Math.sin(d), Math.cos(d));
      return Math.abs(dd) <= span ? Math.max(m, Math.hypot(p[0] - cx, p[1] - cy)) : m;
    }, R);
    const t = signTex([{ text: '臺北市議會', size: 2.1 }], false, signW, 2.8);
    const arc = signW / (Rout + 0.12);
    const sign = new THREE.Mesh(new THREE.CylinderGeometry(Rout + 0.12, Rout + 0.12, 2.8, 24, 1, true, theta(front) - arc / 2, arc), signMat(t));
    sign.position.set(cx, lift + (H - 4.1 - lift) * 0.55, -cy);
    parent.add(sign);
    const openW = 11 / (Rout + 0.06);
    const open = new THREE.Mesh(new THREE.CylinderGeometry(Rout + 0.06, Rout + 0.06, 2.6, 24, 1, true, theta(front) - openW / 2, openW), doorGlass);
    open.position.set(cx, lift + 1.5, -cy);
    parent.add(open);
  };

  // ---- 蓋一格
  const color = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.75, 1, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  /**
   * 樹林的樹：一根樹幹、兩團樹冠合成一個形狀，高 1、樹冠半徑 1，種的時候再放大。一座山有上萬棵，三角形要少（一棵 46 個）：
   * 法線照圓球的（打起光來是圓的），底下暗、上面亮
   */
  const woodGeo = (() => {
    const blob = (x: number, y: number, z: number, r: number, h: number): THREE.BufferGeometry => {
      const g = new THREE.IcosahedronGeometry(1, 0);
      const [pos, nor] = [g.getAttribute('position'), g.getAttribute('normal')];
      const col = new Float32Array(pos.count * 3);
      for (let k = 0; k < pos.count; k++) {
        const v = new THREE.Vector3().fromBufferAttribute(pos, k).normalize();
        nor.setXYZ(k, v.x, v.y, v.z);
        col.fill(0.8 + 0.28 * v.y, k * 3, k * 3 + 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.scale(r, h, r);
      // 壓扁的球：法線照圓的就好
      for (let k = 0; k < pos.count; k++) nor.setXYZ(k, ...(new THREE.Vector3(pos.getX(k) / r, pos.getY(k) / h, pos.getZ(k) / r).normalize().toArray() as V3));
      g.translate(x, y, z);
      return g;
    };
    const stem = new THREE.CylinderGeometry(0.045, 0.065, 0.55, 3, 1, true).toNonIndexed();
    stem.translate(0, 0.275, 0);
    const n = stem.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) col.set([0.75, 0.42, 0.3], k * 3);
    stem.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return mergeGeometries([blob(-0.2, 0.6, 0.1, 0.8, 0.27), blob(0.28, 0.76, -0.16, 0.66, 0.24), stem])!;
  })();
  /** 山坡這一點的法線（看旁邊的高低） */
  const slopeN = (i: number, j: number): V3 => {
    const n = new THREE.Vector3((G.node(i - 1, j) - G.node(i + 1, j)) / (2 * G.step), 1, (G.node(i, j + 1) - G.node(i, j - 1)) / (2 * G.step)).normalize();
    return [n.x, n.y, n.z];
  };
  const mats: Record<string, THREE.Material> = {
    g: M.g,
    o: M.o,
    r: M.r,
    H: M.H,
    K: M.K,
    C: M.C,
    M: M.M,
    shop: M.shop,
    roof: M.roof,
    ribbon: M.ribbon,
    lobby: doorGlass,
    road: M.road,
    white: M.white,
    yellow: M.yellow,
    zebra: M.zebra,
    grass: M.grass,
    court: M.court,
    track: M.track,
    play: M.play,
    kit: M.kit,
    path: M.path,
    water: M.water,
    sigPole: M.pole,
    sigBox: M.dark,
    lensG: M.lensG,
    lensR: M.lensR,
    lamp: M.lamp,
    deck: M.deck,
    skyGlass: M.skyGlass,
    span: M.span,
    concrete: M.concrete,
    slope: M.slope,
    slopePave: M.slopePave,
  };
  const SOLID = new Set(['g', 'o', 'r', 'H', 'K', 'C', 'M', 'shop', 'roof', 'ribbon', 'sigPole', 'sigBox', 'deck', 'span', 'concrete', 'kit']);
  const UV0: V2 = [0, 0];
  const kitCol: Record<number, THREE.Color> = {};
  const SMALL = new Set(['sigPole', 'sigBox', 'lensG', 'lensR', 'lamp', 'skyGlass', 'kit']);
  /** 每一種材質先準備好（看不見的一點點）：開車開到第一次出現的樣子才不會停下來等 */
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12).fill(255), 4, true));
    const warm = new THREE.Group();
    for (const [k, m] of [...Object.entries(mats), ...Object.entries(HM)]) {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = SOLID.has(k);
      mesh.receiveShadow = true;
      warm.add(mesh);
    }
    const w = new THREE.InstancedMesh(woodGeo, M.wood, 1);
    w.setColorAt(0, new THREE.Color(1, 1, 1));
    w.receiveShadow = true;
    warm.add(w);
    warm.visible = false;
    group.add(warm);
  }
  function* build(ch: Chunk): Generator<'step' | 'mesh', void> {
    const root = new THREE.Group();
    root.name = `earth-chunk ${ch.key}`;
    ch.root = root;
    group.add(root);
    const acc: Record<string, Acc> = {};
    const A2 = (k: string): Acc => (acc[k] ??= k in LAYER_OF ? new Layer(G) : new Acc());
    acc.C = new Acc();
    acc.ribbon = new Acc();
    acc.lobby = new Acc();
    acc.roof = new Acc();
    let n = 0;
    // 房子
    for (const b of ch.blds) {
      if (b.style === 'D') {
        drumExtras(b, root, acc);
        continue;
      }
      // 每一棟的窗從不同的地方開始（晚上亮的窗才不會每一棟都一樣），樓層照離地算
      const uOff = Math.floor(b.k * 7) * 3.6;
      // 再往後挪整張圖寬的倍數：白天一樣，晚上亮哪幾格每一棟都不同
      const far = Math.floor(hashAt(b.c[0], b.c[1], 9) * 997);
      const tileW = TILE_W[b.style] ?? 0;
      // 屋頂棚子、空橋的屋頂：側邊跟空橋一樣淺灰色
      const style = b.style === 'R' ? 'deck' : b.style;
      const wallCol = b.style === 'R' ? color.set(0xb8b6b1).clone() : b.col;
      const onGround = b.mh - b.y < 0.5;
      const shop = (style === 'o' || style === 'r' || style === 'g') && onGround && b.h - b.y > 7 && Math.abs(b.box[2] - b.box[0]) * Math.abs(b.box[3] - b.box[1]) > 60;
      const y0 = shop ? b.y + SHOP_H : b.mh;
      for (const r of b.rings) {
        // 斜坡上：一樓的地面到最低的地方是水泥的底座
        if (onGround && b.lo < b.y) walls(A2('concrete'), r, b.lo, b.y, white);
        if (shop) walls(A2('shop'), r, b.y, b.y + SHOP_H, white, uOff * 2 + far * 12, -b.y);
        walls(A2(style), r, y0, b.h, wallCol, uOff + far * tileW, -b.y);
      }
      const roofCol = color.copy(b.style === 'H' || b.style === 'K' ? new THREE.Color(0xd9d2c4) : b.col).lerp(new THREE.Color(0xb9b7b2), 0.6).clone();
      fillRing(acc.roof, b.rings, b.h, roofCol);
      if (b.mh - b.y > 0.3) fillRing(b.style === 'R' ? A2('deck') : acc.roof, b.rings, b.mh, white, true);
      if (b.style === 'K') hallExtras(b, root);
      if (++n % 12 === 0) yield 'step';
    }
    yield 'step';
    // 山坡：一格 20 公尺兩個三角形，樹林深綠、草地、房子旁邊的鋪面
    if (ch.hilly) {
      const [i0, j0] = G.quad([ch.c[0] - CHUNK / 2, ch.c[1] - CHUNK / 2]);
      const S = CHUNK / G.step;
      const P = (i: number, j: number): V3 => [G.box[0] + i * G.step, G.node(i, j), -(G.box[1] + j * G.step)];
      const U = (i: number, j: number): V2 => [G.box[0] + i * G.step, G.box[1] + j * G.step];
      for (let j = j0; j < j0 + S; j++) {
        for (let i = i0; i < i0 + S; i++) {
          const c = G.coverAt(i, j);
          if (c === ' ') continue;
          const t = A2(c === '.' ? 'slopePave' : 'slope');
          const k = hashAt(i, j, 21) * 0.08;
          const col = c === '.' ? undefined : c === 'w' ? color.setRGB(0.5 + k, 0.66 + k, 0.46 + k) : color.setRGB(0.94 + k * 0.5, 0.96 + k * 0.5, 0.92);
          t.tri3([P(i, j), P(i + 1, j), P(i + 1, j + 1)], [U(i, j), U(i + 1, j), U(i + 1, j + 1)], [slopeN(i, j), slopeN(i + 1, j), slopeN(i + 1, j + 1)], col);
          t.tri3([P(i, j), P(i + 1, j + 1), P(i, j + 1)], [U(i, j), U(i + 1, j + 1), U(i, j + 1)], [slopeN(i, j), slopeN(i + 1, j + 1), slopeN(i, j + 1)], col);
        }
        if (j % 5 === 4) yield 'step';
      }
    }
    // 馬路、標線
    const road = A2('road');
    const wl = A2('white');
    const yl = A2('yellow');
    n = 0;
    for (const { road: rd, i, start } of ch.roads) {
      if (++n % 20 === 0) yield 'step';
      const [a, b] = [rd.pts[i], rd.pts[i + 1]];
      strip(road, a, b, rd.w / 2, 0, true, i + 2 === rd.pts.length);
      const big = rd.cls === 'p' || rd.cls === 's' || rd.cls === 't';
      if (rd.two && big) {
        // 雙向的大路：中間雙黃線
        line(yl, a, b, 0.14, 0.12, null, start);
        line(yl, a, b, -0.14, 0.12, null, start);
      }
      // 車道線（白虛線）：單向的照車道分，雙向的每一邊照一半的車道分
      if (rd.lanes >= 2 && rd.cls !== 'v') {
        const lw = rd.w / rd.lanes;
        if (!rd.two) for (let k = 1; k < rd.lanes; k++) line(wl, a, b, -rd.w / 2 + k * lw, 0.12, [4, 6], start);
        else
          for (let k = 1; k < Math.floor(rd.lanes / 2); k++) {
            line(wl, a, b, k * lw, 0.12, [4, 6], start);
            line(wl, a, b, -k * lw, 0.12, [4, 6], start);
          }
      }
      // 大路的路邊白線
      if ((rd.cls === 'p' || rd.cls === 's') && rd.w >= 6) {
        line(wl, a, b, rd.w / 2 - 0.35, 0.12, null, start);
        line(wl, a, b, -rd.w / 2 + 0.35, 0.12, null, start);
      }
    }
    // 斑馬線：橫條跟車子走的方向一樣（人一條條跨過去），40 多公分一條
    const zb = A2('zebra');
    for (const c of ch.crosses) {
      const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
      const d: Pt = [(c.b[0] - c.a[0]) / L, (c.b[1] - c.a[1]) / L];
      const n: Pt = [-d[1], d[0]];
      const P = (s: number, k: number): Pt => [c.a[0] + d[0] * s + n[0] * k, c.a[1] + d[1] * s + n[1] * k];
      for (let s = 0.3; s + 0.45 <= L - 0.2; s += 0.9) zb.quad(P(s, -c.w / 2), P(s + 0.45, -c.w / 2), P(s + 0.45, c.w / 2), P(s, c.w / 2), 0);
    }
    yield 'step';
    // 草地、步道、水（山坡上的綠地就是山坡那一層，不用再畫）
    for (const g of ch.greens) if (!ch.hilly || g.k === 't' || g.k === 'c' || g.k === 'p' || !G.hilly(g.box) || G.heightAt([(g.box[0] + g.box[2]) / 2, (g.box[1] + g.box[3]) / 2]) < 0.05) fillRing(A2(g.k === 't' ? 'track' : g.k === 'c' ? 'court' : g.k === 'p' ? 'play' : 'grass'), g.rings, 0);
    for (const p of ch.paths) strip(A2('path'), p.a, p.b, p.w / 2, 0, true, true);
    for (const w of ch.waters) fillRing(A2('water'), w.rings, 0);
    yield 'step';
    // 行人號誌：灰色的桿子、黑色的燈箱（朝對面），燈是綠的或紅的小人
    const sig = A2('sigPole');
    const box = A2('sigBox');
    const lensG = A2('lensG');
    const lensR = A2('lensR');
    const boxGeo = (at: Pt, face: Pt, y: number, w: number, h: number, dpt: number, target: Acc, front?: Acc): void => {
      const g = new THREE.BoxGeometry(w, h, dpt);
      const ang = Math.atan2(face[0], -face[1]);
      g.rotateY(ang);
      g.translate(at[0], y, -at[1]);
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const idx = g.getIndex()!;
      for (let k = 0; k < idx.count; k += 3) {
        const v = [0, 1, 2].map((m) => idx.getX(k + m));
        const P = (j: number): [number, number, number] => [pos.getX(j), pos.getY(j), pos.getZ(j)];
        const n: [number, number, number] = [nor.getX(v[0]), nor.getY(v[0]), nor.getZ(v[0])];
        target.tri(P(v[0]), P(v[1]), P(v[2]), [0, 0], [1, 0], [1, 1], n);
      }
      if (front) {
        // 燈：朝 face 那一面貼一片
        const c: Pt = [at[0] + face[0] * (dpt / 2 + 0.01), at[1] + face[1] * (dpt / 2 + 0.01)];
        const s: Pt = [-face[1] * w * 0.35, face[0] * w * 0.35];
        const [lo, hi] = [y - h * 0.38, y + h * 0.38];
        const nn: [number, number, number] = [face[0], 0, -face[1]];
        const [p1, p2] = [v3([c[0] - s[0], c[1] - s[1]], lo), v3([c[0] + s[0], c[1] + s[1]], lo)];
        const [p3, p4] = [v3([c[0] + s[0], c[1] + s[1]], hi), v3([c[0] - s[0], c[1] - s[1]], hi)];
        front.tri(p1, p3, p2, [0, 0], [1, 1], [1, 0], nn);
        front.tri(p1, p4, p3, [0, 0], [0, 1], [1, 1], nn);
        front.tri(p1, p2, p3, [0, 0], [1, 0], [1, 1], nn);
        front.tri(p1, p3, p4, [0, 0], [1, 1], [0, 1], nn);
      }
    };
    /** 那裡的地面（平地是 0） */
    const T = (p: Pt): number => (ch.hilly ? G.heightAt(p) : 0);
    for (const s of ch.signals) {
      const t = T(s.at);
      boxGeo(s.at, s.face, t + 1.6, 0.12, 3.2, 0.12, sig);
      boxGeo([s.at[0] + s.face[0] * 0.12, s.at[1] + s.face[1] * 0.12], s.face, t + 2.75, 0.32, 0.58, 0.2, box, s.red ? lensR : lensG);
    }
    // 路燈（OSM 有的）
    const lights: Array<{ at: Pt; y: number; r: number }> = [];
    for (const l of ch.lamps) {
      const t = T(l);
      boxGeo(l, [0, 1], t + 4, 0.16, 8, 0.16, sig);
      boxGeo(l, [0, 1], t + 8.1, 0.5, 0.25, 0.5, A2('lamp'));
      lights.push({ at: l, y: t + 7.9, r: 7 });
    }
    // 路邊的路燈：灰色的燈桿，上面一支燈臂伸到路上，前端扁扁的燈頭
    yield 'step';
    n = 0;
    for (const l of ch.slamps) {
      if (++n % 40 === 0) yield 'step';
      const t = T(l.at);
      const head: Pt = [l.at[0] + l.face[0] * l.arm, l.at[1] + l.face[1] * l.arm];
      boxGeo(l.at, l.face, t + l.h / 2, 0.18, l.h, 0.18, sig);
      boxGeo([l.at[0] + (l.face[0] * l.arm) / 2, l.at[1] + (l.face[1] * l.arm) / 2], l.face, t + l.h - 0.08, 0.1, 0.1, l.arm, sig);
      boxGeo(head, l.face, t + l.h - 0.2, 0.3, 0.14, 0.7, A2('lamp'));
      lights.push({ at: head, y: t + l.h - 0.32, r: l.h * 0.95 });
    }
    // 晚上：燈頭旁邊一圈光、地上一圈暖黃色的光（加上去的，不是真的燈光，再多也不會變慢；跟國館的路燈一樣）
    if (lights.length) {
      const pos: number[] = [];
      const uv: number[] = [];
      for (const { at, r } of lights) {
        const [x0, x1, z0, z1] = [at[0] - r, at[0] + r, -at[1] - r, -at[1] + r];
        const Y = (x: number, z: number): number => T([x, -z]) + 0.06;
        for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) pos.push(x, Y(x, z), z);
        uv.push(0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1);
      }
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const pools = new THREE.Mesh(pg, lampGlow.pool);
      pools.renderOrder = 1;
      pools.matrixAutoUpdate = false;
      root.add(pools);
      const hg = new THREE.BufferGeometry();
      hg.setAttribute('position', new THREE.Float32BufferAttribute(lights.flatMap(({ at, y }) => [at[0], y, -at[1]]), 3));
      const halos = new THREE.Points(hg, lampGlow.halo);
      halos.renderOrder = 2;
      halos.matrixAutoUpdate = false;
      root.add(halos);
    }
    // 人行空橋：橋面（底 SKY_Y0、頂 SKY_Y1）、兩邊玻璃欄杆和扶手、底下的柱子、屋頂的撐桿
    for (const k of ch.skies) {
      const L = Math.hypot(k.b[0] - k.a[0], k.b[1] - k.a[1]);
      if (L < 0.1) continue;
      const d: Pt = [(k.b[0] - k.a[0]) / L, (k.b[1] - k.a[1]) / L];
      const n: Pt = [-d[1], d[0]];
      const mid: Pt = [(k.a[0] + k.b[0]) / 2, (k.a[1] + k.b[1]) / 2];
      // 轉彎的地方兩段疊一點，才不會有縫
      const t = Math.max(T(k.a), T(k.b), T(mid));
      boxGeo(mid, d, t + (SKY_Y0 + SKY_Y1) / 2, k.w, SKY_Y1 - SKY_Y0, L + k.w * 0.5, A2('deck'));
      for (const side of [-1, 1]) {
        const e: Pt = [mid[0] + n[0] * side * (k.w / 2 - 0.05), mid[1] + n[1] * side * (k.w / 2 - 0.05)];
        boxGeo(e, d, t + SKY_Y1 + 0.6, 0.04, 1.2, L, A2('skyGlass'));
        boxGeo(e, d, t + SKY_Y1 + 1.22, 0.1, 0.08, L, A2('deck'));
      }
    }
    for (const p of ch.pillars) boxGeo(p, [0, 1], T(p) + SKY_Y0 / 2, 0.8, SKY_Y0, 0.8, A2('deck'));
    for (const p of ch.posts) boxGeo(p, [0, 1], T(p) + (SKY_Y1 + SKY_ROOF0) / 2, 0.12, SKY_ROOF0 - SKY_Y1, 0.12, A2('deck'));
    yield 'step';
    // 高架：橋面、兩邊的護欄、底下，柱子
    for (const d of ch.decks) {
      const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
      if (L < 0.1) continue;
      const u: Pt = [(d.b[0] - d.a[0]) / L, (d.b[1] - d.a[1]) / L];
      const v: Pt = [-u[1], u[0]];
      const hw = d.w / 2;
      // 兩段接起來的地方疊一點，轉彎才不會有縫
      const [e, k] = [Math.min(0.6, L / 4), (d.hb - d.ha) / L];
      const at = (s: number, w: number, y: number): V3 => [d.a[0] + u[0] * s + v[0] * w, d.ha + k * s + y, -(d.a[1] + u[1] * s + v[1] * w)];
      const [s0, s1] = [-e, L + e];
      /** 一片：s0→s1 的長條，兩邊是 (w, y)；朝 n（打光照 lit） */
      const slab = (t: Acc, w0: number, y0: number, w1: number, y1: number, n: V3, lit: V3 = n): void => {
        const [p1, p2, p3, p4] = [at(s0, w0, y0), at(s1, w0, y0), at(s1, w1, y1), at(s0, w1, y1)];
        const uv = (p: V3): V2 => [p[0], -p[2]];
        // 照法線決定哪一面朝外
        const c = new THREE.Vector3(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]).cross(new THREE.Vector3(p3[0] - p1[0], p3[1] - p1[1], p3[2] - p1[2]));
        const out = c.x * n[0] + c.y * n[1] + c.z * n[2] > 0;
        const [q2, q4] = out ? [p2, p4] : [p4, p2];
        t.tri(p1, q2, p3, uv(p1), uv(q2), uv(p3), lit);
        t.tri(p1, p3, q4, uv(p1), uv(p3), uv(q4), lit);
      };
      const con = A2('concrete');
      const [thick, rail] = [d.rail ? 1.6 : 1.2, d.rail ? 1 : 0.85];
      slab(d.rail ? con : A2('span'), -hw, 0, hw, 0, [0, 1, 0]);
      // 底下：打光照側面算（照朝下的算會被草地的反光染成綠的）
      slab(con, -hw, -thick, hw, -thick, [0, -1, 0], [v[0], 0, -v[1]]);
      for (const g of [1, -1]) {
        const n: V3 = [v[0] * g, 0, -v[1] * g];
        slab(con, hw * g, -thick, hw * g, rail, n);
        slab(con, (hw - 0.25) * g, 0, (hw - 0.25) * g, rail, [-n[0], 0, -n[2]]);
        slab(con, hw * g, rail, (hw - 0.25) * g, rail, [0, 1, 0]);
      }
    }
    // 公園裡的遊具、涼亭、長椅
    for (const k of ch.kits) drawKit((a, b, c, nn, hex) => A2('kit').tri(a, b, c, UV0, UV0, UV0, nn, (kitCol[hex] ??= new THREE.Color(hex))), k, T(k.at));
    for (const [x, y, h] of ch.legs) boxGeo([x, y], [0, 1], T([x, y]) + (h - 1) / 2, 1.3, h - 1, 1.3, A2('concrete'));
    yield 'step';
    const order = chunkList.indexOf(ch) * 1e-5;
    const add = (g: Acc, k: string, m: THREE.Material, layer?: number): void => {
      const mesh = new THREE.Mesh(g.geometry(), m);
      mesh.castShadow = SOLID.has(k);
      mesh.receiveShadow = true;
      // 每一格的順序固定：疊到的地方不會因為你走到哪就換上下
      if (layer !== undefined) mesh.renderOrder = layer + order;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      if (SMALL.has(k)) ch.small.push(mesh);
    };
    for (const [k, a] of Object.entries(acc)) {
      if (!a.empty) {
        add(a, k, mats[k], k in LAYER_OF ? LAYER_OF[k] : k === 'slope' || k === 'slopePave' ? HILL : undefined);
        yield 'mesh';
      }
      if (a instanceof Layer && !a.hill.empty) {
        add(a.hill, k, HM[k], LAYER_OF[k] + HILL_UP);
        yield 'mesh';
      }
    }
    // 樹：跟國館的樹一樣的畫法（樹幹、一團樹冠）
    const trees = ch.trees;
    if (trees.length) {
      const trunks = new THREE.InstancedMesh(trunkGeo, M.trunk, trees.length);
      const crowns = new THREE.InstancedMesh(crownGeo, M.crown, trees.length);
      trees.forEach((t, i) => {
        const y = T(t.at);
        const half = Math.min(t.r * 0.8, t.h * 0.38);
        const cy = t.h - half;
        const tr = Math.max(0.1, Math.min(0.35, t.r * 0.06));
        m4.compose(new THREE.Vector3(t.at[0], y, -t.at[1]), q4.identity(), new THREE.Vector3(tr, cy, tr));
        trunks.setMatrixAt(i, m4);
        q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hashAt(t.at[0], t.at[1]) * Math.PI * 2);
        m4.compose(new THREE.Vector3(t.at[0], y + cy, -t.at[1]), q4, new THREE.Vector3(t.r, half, t.r));
        crowns.setMatrixAt(i, m4);
        const k = hashAt(t.at[0], t.at[1], 2);
        crowns.setColorAt(i, color.setHSL(0.27 + (k - 0.5) * 0.06, 0.42 + hashAt(t.at[0], t.at[1], 4) * 0.12, 0.27 + hashAt(t.at[0], t.at[1], 5) * 0.08));
      });
      for (const m of [trunks, crowns]) {
        m.castShadow = m.receiveShadow = true;
        m.computeBoundingSphere();
        root.add(m);
        ch.treeM.push(m);
        yield 'mesh';
      }
    }
    // 樹林
    ch.woods ??= yield* plant(ch);
    if (ch.woods.length) {
      const wood = new THREE.InstancedMesh(woodGeo, M.wood, ch.woods.length);
      ch.woods.forEach(([x, y, k], i) => {
        const [h, r] = [8 + k * 6, 3.6 + ((k * 7) % 1) * 1.8];
        q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), k * 50);
        m4.compose(new THREE.Vector3(x, T([x, y]) - 0.2, -y), q4, new THREE.Vector3(r, h, r));
        wood.setMatrixAt(i, m4);
        wood.setColorAt(i, color.setHSL(0.27 + (k - 0.5) * 0.07, 0.4 + ((k * 13) % 1) * 0.14, 0.2 + ((k * 29) % 1) * 0.1));
      });
      wood.receiveShadow = true;
      wood.computeBoundingSphere();
      root.add(wood);
      ch.woodM.push(wood);
      yield 'mesh';
    }
  }
  const drop = (ch: Chunk): void => {
    if (ch.state === 3) ch.job = null;
    ch.built = false;
    if (!ch.root) return;
    group.remove(ch.root);
    ch.root.traverse((x) => {
      // 樹、樹林的形狀大家共用，不丟
      if (x instanceof THREE.InstancedMesh) x.dispose();
      else if (x instanceof THREE.Mesh || x instanceof THREE.Points) x.geometry.dispose();
    });
    ch.root = null;
    ch.small = [];
    ch.treeM = [];
    ch.woodM = [];
  };
  const seeM = (up: number): number => Math.min(SEE_MAX, SEE_M + up * 4);
  /** 讀附近的格子；離得很遠的拆掉 */
  const loadNear = (p: Pt, m: number): void => {
    for (const ch of chunkList) {
      const d = away(ch, p);
      if (ch.state === 0 && d < m) request(ch);
      else if (ch.root && d > m + DROP_M) drop(ch);
    }
  };
  /**
   * 整理、蓋 maxM 以內的格子，近的先，做到 budgetMs 毫秒或交了 meshes 個形狀就停（一格蓋到一半下次接著蓋）；
   * 回傳有沒有做、最近做到離你多近
   */
  const work = (p: Pt, maxM: number, budgetMs: number, meshes: number): { any: boolean; near: number } => {
    const t0 = performance.now();
    let any = false;
    let near = Infinity;
    const late = (): boolean => performance.now() - t0 > budgetMs || meshes <= 0;
    // 先整理讀到的（查得到房子才走得過去），多整理一圈，再蓋
    for (const reading of [true, false]) {
      const todo = chunkList
        .map((ch) => [away(ch, p), ch] as const)
        .filter(([d, ch]) => (reading ? ch.state === 2 && d < maxM + CHUNK * 1.5 : !ch.built && d < maxM && canBuild(ch)))
        .sort((x, y) => x[0] - y[0]);
      for (const [d, ch] of todo) {
        ch.job ??= build(ch);
        for (;;) {
          const s = ch.job.next();
          any = true;
          if (s.done) {
            ch.job = null;
            if (reading) {
              ch.state = 3;
              o.onCell?.();
            } else {
              ch.built = true;
              near = Math.min(near, d);
              shownAt = [NaN, NaN, NaN];
            }
            break;
          }
          if (s.value === 'mesh') meshes--;
          if (late()) break;
        }
        if (late()) return { any, near };
      }
    }
    return { any, near };
  };
  let shownAt: [number, number, number] = [NaN, NaN, NaN];
  /** up：你多高（爬 101、上山）：越高霧越遠（park3d.ts altFog 一公尺遠 4 公尺），遠的街道也要畫 */
  const showNear = (p: Pt, up: number): boolean => {
    if (Math.hypot(p[0] - shownAt[0], p[1] - shownAt[1], up - shownAt[2]) < 20) return false;
    shownAt = [p[0], p[1], up];
    let changed = false;
    const set = (x: THREE.Object3D, v: boolean): void => {
      if (x.visible !== v) [x.visible, changed] = [v, true];
    };
    for (const ch of chunkList) {
      if (!ch.root) continue;
      const d = away(ch, p);
      set(ch.root, d < seeM(up));
      for (const x of ch.small) set(x, d < SMALL_M);
      for (const x of ch.treeM) set(x, d < TREE_M + up * 2);
      for (const x of ch.woodM) set(x, d < WOOD_M + up * 2);
    }
    return changed;
  };
  let loadAt: [number, number, number] = [NaN, NaN, NaN];
  let loadT = -Infinity;
  let glow = -1;
  let litAt0 = -Infinity;
  // ---- 地圖（小地圖、大地圖；2026-12-21 使用者說「3D也提供小地圖 也提供瞬間移動的功能」）：照 OSM 畫綠地、水、馬路、房子、國館，
  // 走得到的範圍外面蓋淡（瞬間移動、車子只能去走得到的地方；地標、路名另外畫，earth-map-labels.ts）。拉遠看整個範圍的時候只畫大條的路
  const drawPark = parkMapDrawer(o.parkMap, o.outline);
  const roadBox = roads.map((r) => boxOf(r.pts));
  /** 山坡：一格一個像素，樹林綠色、朝西北的亮一點 */
  const hillCv = (() => {
    const [cv, g] = canvas(G.nx - 1, G.ny - 1);
    const img = g.createImageData(cv.width, cv.height);
    for (let j = 0; j < cv.height; j++)
      for (let i = 0; i < cv.width; i++) {
        const c = G.coverAt(i, j);
        if (c === ' ') continue;
        const k = ((cv.height - 1 - j) * cv.width + i) * 4;
        const lit = Math.max(-1, Math.min(1, (G.node(i + 1, j) - G.node(i, j) - (G.node(i, j + 1) - G.node(i, j))) / 14));
        const [cr, cg, cb] = c === '.' ? [232, 228, 218] : c === 'w' ? [170, 206, 146] : [188, 220, 156];
        img.data.set([cr + lit * 22, cg + lit * 18, cb + lit * 22, 255], k);
      }
    g.putImageData(img, 0, 0);
    return cv;
  })();
  function drawMap(g: CanvasRenderingContext2D, c: Pt, mpp: number, w: number, h: number): void {
    const view: Box = [c[0] - (w / 2) * mpp, c[1] - (h / 2) * mpp, c[0] + (w / 2) * mpp, c[1] + (h / 2) * mpp];
    const seen = (b: Box, m = 0): boolean => b[0] - m <= view[2] && b[2] + m >= view[0] && b[1] - m <= view[3] && b[3] + m >= view[1];
    const X = (x: number): number => w / 2 + (x - c[0]) / mpp;
    const Y = (y: number): number => h / 2 - (y - c[1]) / mpp;
    const ring = (r: Pt[]): void => {
      r.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.closePath();
    };
    const rect = (b: Box): void => {
      g.rect(X(b[0]), Y(b[3]), (b[2] - b[0]) / mpp, (b[3] - b[1]) / mpp);
    };
    // 畫的那一塊以外：還沒做（淡灰）
    g.fillStyle = '#d9d6cf';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#eeebe4';
    g.beginPath();
    rect(D.box);
    g.fill();
    g.fillStyle = '#bcdc9c';
    g.beginPath();
    for (const a of bigGreens) if (seen(a.box)) a.rings.forEach(ring);
    g.fill('evenodd');
    g.imageSmoothingEnabled = true;
    g.drawImage(hillCv, X(D.box[0]), Y(D.box[3]), (D.box[2] - D.box[0]) / mpp, (D.box[3] - D.box[1]) / mpp);
    // 讀到的格子才有的：小片的綠地、水、房子（拉很遠看不出來就不畫）；沒讀到的開始讀
    const shown = mpp < 5 ? chunkList.filter((ch) => seen([ch.c[0] - CHUNK / 2, ch.c[1] - CHUNK / 2, ch.c[0] + CHUNK / 2, ch.c[1] + CHUNK / 2], 60)) : [];
    if (mpp < 1.7) for (const ch of shown) request(ch);
    g.beginPath();
    for (const ch of shown) for (const a of ch.greens) if (a.k !== 't' && !(ch.hilly && a.k === 'w')) a.rings.forEach(ring);
    g.fill('evenodd');
    g.fillStyle = '#a6d2e4';
    g.beginPath();
    for (const a of bigWaters) if (seen(a.box)) a.rings.forEach(ring);
    g.fill('evenodd');
    g.beginPath();
    for (const ch of shown) for (const a of ch.waters) a.rings.forEach(ring);
    g.fill('evenodd');
    // 馬路：白色，照路寬（太細的至少 1 像素），外面一圈淡灰的邊
    g.lineCap = g.lineJoin = 'round';
    // 一樣寬的合在一起畫（有上萬條）；拉遠了不畫巷子、停車場的通道
    const wide = new Map<number, number[]>();
    roads.forEach((r, i) => {
      if ((mpp > 3 && (r.cls === 'v' || r.cls === 'b')) || (mpp > 6 && r.cls === 'm') || !seen(roadBox[i], r.w)) return;
      const w = Math.max(1, Math.round((r.w / mpp) * 2) / 2);
      const l = wide.get(w);
      if (l) l.push(i);
      else wide.set(w, [i]);
    });
    const order = [...wide].sort((a, b) => a[0] - b[0]);
    for (const [k, col] of [
      [1.6, '#c9c4b8'],
      [0, '#ffffff'],
    ] as Array<[number, string]>) {
      g.strokeStyle = col;
      for (const [w1, l] of order) {
        g.lineWidth = w1 + k;
        g.beginPath();
        for (const i of l) roads[i].pts.forEach(([x, y], j) => (j ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
        g.stroke();
      }
    }
    g.fillStyle = '#cfc5b4';
    g.beginPath();
    if (mpp < 3) for (const ch of shown) for (const b of ch.blds) if (seen(b.box)) b.rings.forEach(ring);
    g.fill('evenodd');
    // 高架：蓋在房子、馬路上面
    g.strokeStyle = 'rgba(176, 168, 152, 0.9)';
    g.lineCap = 'butt';
    if (mpp < 3)
      for (const ch of shown)
        for (const d of ch.decks) {
          g.lineWidth = Math.max(1, d.w / mpp);
          g.beginPath();
          g.moveTo(X(d.a[0]), Y(d.a[1]));
          g.lineTo(X(d.b[0]), Y(d.b[1]));
          g.stroke();
        }
    drawPark(g, X, Y, mpp, view);
    // 走得到的範圍外面蓋淡
    g.fillStyle = 'rgba(236, 233, 226, 0.68)';
    g.beginPath();
    g.rect(0, 0, w, h);
    G.rings.forEach(ring);
    g.fill('evenodd');
  }
  const inReach = (p: Pt): boolean => G.inReach(p);
  /** 在房子裡、離牆不到 m 公尺 */
  function inBuilding(p: Pt, m = BODY): boolean {
    return bGrid.at(p).some((b) => inBox(p, b.box, m) && ((inRing(p, b.rings[0]) && !b.rings.slice(1).some((h) => inRing(p, h))) || b.rings.some((r) => r.some((a, i) => segDist(p, a, r[(i + 1) % r.length]) < m))));
  }
  // 河上的橋（基隆河，畫成平的）走得過去
  function inWater(p: Pt): boolean {
    return !roadNear(p, 0.2) && wGrid.at(p).some((w) => inBox(p, w.box) && inRing(p, w.rings[0]) && !w.rings.slice(1).some((h) => inRing(p, h)));
  }
  /** 高架下來的斜坡，低到走不過去的地方 */
  const underRamp = (p: Pt): boolean =>
    dGrid.at(p).some((d) => {
      const [dx, dy] = [d.b[0] - d.a[0], d.b[1] - d.a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - d.a[0]) * dx + (p[1] - d.a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const h = d.ha + (d.hb - d.ha) * t - G.heightAt(p);
      return h > 0.35 && h < PASS_H + 1.2 && Math.hypot(d.a[0] + dx * t - p[0], d.a[1] + dy * t - p[1]) < d.w / 2 + BODY;
    });
  const hitPole = (p: Pt): boolean => poleGrid.at(p).some(([x, y, r]) => Math.hypot(p[0] - x, p[1] - y) < r + BODY);
  return {
    group,
    bounds: D.box,
    inReach,
    roads,
    heightAt: (p) => G.heightAt(p),
    load: (p) => loadNear(p, SEE_M + CHUNK),
    ready: (p, m) => chunkList.every((ch) => ch.state === 3 || away(ch, p) > m),
    inBuilding: (p) => inBuilding(p),
    sees(a, b) {
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5);
      const own = new Set(sGrid.at([b[0], b[1]]).filter((x) => inRing([b[0], b[1]], x.rings[0])));
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const z = a[2] + (b[2] - a[2]) * t;
        for (const x of sGrid.at(p)) if (z < x.h && z > x.mh && !own.has(x) && inBox(p, x.box) && inRing(p, x.rings[0]) && !x.rings.slice(1).some((h) => inRing(p, h))) return false;
      }
      return true;
    },
    roofAt: (p) => sGrid.at(p).reduce((h, x) => (x.h > h && inBox(p, x.box) && inRing(p, x.rings[0]) && !x.rings.slice(1).some((r) => inRing(p, r)) ? x.h : h), 0),
    noCar: (p) => !inReach(p) || inPark(p) || inBuilding(p) || inWater(p),
    canStand: (p) => inReach(p) && ready(chunks.get(keyOf(p))) && !inPark(p) && !inBuilding(p) && !inWater(p) && !hitPole(p) && !underRamp(p),
    update(you, night, up) {
      const m = seeM(up);
      if (Math.hypot(you[0] - loadAt[0], you[1] - loadAt[1], up - loadAt[2]) > 15 || performance.now() - loadT > 1500) {
        loadAt = [you[0], you[1], up];
        loadT = performance.now();
        loadNear(you, m + CHUNK);
      }
      const did = work(you, m, BUILD_MS, BUILD_MESHES);
      let changed = did.any;
      if (showNear(you, up)) changed = true;
      if (Math.abs(night - glow) > 0.02) {
        glow = night;
        for (const m of glowMats) m.emissiveIntensity = night * (m.userData.glow as number);
        M.lamp.emissiveIntensity = night * 0.9;
        lampGlow.pool.opacity = night;
        lampGlow.halo.opacity = night;
        lampGlow.pool.visible = lampGlow.halo.visible = night > 0.02;
        changed = true;
      }
      // 窗戶的燈照現在幾點（一分鐘看一次）
      const now = Date.now();
      if (now - litAt0 > 60_000) {
        litAt0 = now;
        const h = taipeiHour();
        for (const l of litMats) {
          const v = l.litP * litAt(l.curve, h);
          if (Math.abs(v - l.u.value) > 0.002) {
            l.u.value = v;
            changed = true;
          }
        }
      }
      return { draw: changed, near: did.near < 260 };
    },
    prebuild(p, radiusM, budgetMs) {
      loadNear(p, SEE_M + CHUNK);
      work(p, radiusM, budgetMs, Infinity);
      showNear(p, 0);
    },
    left: (p) => chunkList.filter((c) => !c.built && away(c, p) < SEE_M).length,
    pending: () => chunkList.filter((c) => !c.built && away(c, Number.isFinite(loadAt[0]) ? [loadAt[0], loadAt[1]] : [0, 0]) < SEE_M).length,
    drawMap,
  };
}
