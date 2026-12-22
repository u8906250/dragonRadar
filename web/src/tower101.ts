/**
 * 台北 101 的形狀（純資料、純函式，不用 three.js）：taipei101.ts 照這個畫，爬 101 照這個算。
 * 爬 101（2026-12-22 使用者說「除了跑跳跟蹲下有沒有辦法新增攀爬的技能 可以先從101做」，選了：牆邊出現「爬」按鈕、
 * 約 3 分鐘到頂（每秒約 3 公尺）、放手沿著牆慢慢滑到下一層平台、照舊第一人稱）：
 * 貼在外牆上往上下左右爬；每節頂上那一圈平台、91 樓的平台、頂部方塊上面、尖塔底下站得上去、走一圈；一路爬到尖塔頂端 508 公尺。
 * 座標：park3d 的公尺 [東, 北]（world）；101 自己的座標（local）是轉正、中心在原點的
 */
import { GRAVITY, JUMP_V } from './body-motion';

export type Pt = [number, number];

/** 中心（公尺，往東、往北，跟 park3d 同一個原點） */
export const CENTER: Pt = [525.4, -633.8];
/** 整棟轉了幾度（往東、往北的平面上逆時針為正） */
export const TURN = (-1.46 * Math.PI) / 180;
/** 一層樓幾公尺、一節幾層、幾節 */
export const FLOOR = 4.2;
export const SEG_FLOORS = 8;
export const SEG_N = 8;
export const SEG_H = SEG_FLOORS * FLOOR;
/** 八節的最上面（OSM 主體的高度）、最下面（底座的頂） */
export const SEG_TOP = 386;
export const BASE_TOP = SEG_TOP - SEG_N * SEG_H;
/** 半寬（公尺）：地面（OSM 主體外框）、每節上面（照 386 公尺的平台）、每節底下（往外斜 7 度） */
export const HALF_GROUND = 27;
export const HALF_SEG_TOP = 25;
export const HALF_SEG_BOTTOM = HALF_SEG_TOP - SEG_H * Math.tan((7 * Math.PI) / 180);
/** 平台、頂部、上面那節：[底, 頂, 半寬] */
export const DECK: [number, number, number] = [SEG_TOP, 391, 24.5];
export const CROWN: [number, number, number] = [391, 439, 10.75];
export const CAP: [number, number, number] = [439, 448, 7];
/** 上面那節頂上縮到多少（八角形） */
export const CAP_TOP_K = 0.82;
/** 尖塔：底、頂、底下和上面的半徑 */
export const SPIRE: [number, number, number, number] = [448, 508, 1.6, 0.45];
/** 轉角兩階缺角（半寬的比例）：第一階往內到 CORNER_IN、第二階到 CORNER_MID（OSM 外框：21.2、23.6 公尺／27 公尺） */
export const CORNER_IN = 0.79;
export const CORNER_MID = 0.875;

// ---- 外框（半寬 1、逆時針的多邊形；尖塔當圓的）
export type Shape = 'notch' | 'square' | 'oct' | 'round';
const rot = (p: Pt, k: number): Pt => {
  const [c, s] = [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)];
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
const POLY: Record<Exclude<Shape, 'round'>, Pt[]> = {
  notch: [0, 1, 2, 3].flatMap((k) =>
    (
      [
        [1, -CORNER_IN],
        [1, CORNER_IN],
        [CORNER_MID, CORNER_IN],
        [CORNER_MID, CORNER_MID],
        [CORNER_IN, CORNER_MID],
      ] as Pt[]
    ).map((p) => rot(p, k)),
  ),
  square: [
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ],
  oct: Array.from({ length: 8 }, (_, k): Pt => [Math.cos((k * Math.PI) / 4 + Math.PI / 8), Math.sin((k * Math.PI) / 4 + Math.PI / 8)]),
};
/** 從中心往 th 方向，碰到半寬 1 的外框有多遠、那裡往外的法線 */
export function ray(shape: Shape, th: number): { r: number; n: Pt } {
  const d: Pt = [Math.cos(th), Math.sin(th)];
  if (shape === 'round') return { r: 1, n: d };
  const poly = POLY[shape];
  let best = { r: Infinity, n: d };
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = [poly[i], poly[(i + 1) % poly.length]];
    const e: Pt = [b[0] - a[0], b[1] - a[1]];
    // 射線 t·d 跟線段 a + u·e 相交
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-12) continue;
    const t = (a[0] * e[1] - a[1] * e[0]) / den;
    const u = (a[0] * d[1] - a[1] * d[0]) / den;
    if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && t < best.r) {
      const L = Math.hypot(e[0], e[1]);
      best = { r: t, n: [e[1] / L, -e[0] / L] };
    }
  }
  return best;
}
/** 這一點（local）在這個形狀放大幾倍的外框上 */
const gauge = (shape: Shape, q: Pt): number => Math.hypot(q[0], q[1]) / ray(shape, Math.atan2(q[1], q[0])).r;

/** world ↔ local */
export function toLocal(p: Pt): Pt {
  const [x, y] = [p[0] - CENTER[0], p[1] - CENTER[1]];
  const [c, s] = [Math.cos(TURN), Math.sin(TURN)];
  return [x * c + y * s, -x * s + y * c];
}
export function toWorld(q: Pt): Pt {
  const [c, s] = [Math.cos(TURN), Math.sin(TURN)];
  return [CENTER[0] + q[0] * c - q[1] * s, CENTER[1] + q[0] * s + q[1] * c];
}
const turnVec = (v: Pt): Pt => {
  const [c, s] = [Math.cos(TURN), Math.sin(TURN)];
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
};

// ---- 外牆一段一段（由下往上）、站得上去的平台
interface Sec {
  z0: number;
  z1: number;
  w0: number;
  w1: number;
  shape: Shape;
}
/**
 * 塔的四周被購物中心的裙樓整圈圍住（OSM，25 公尺高、外牆離中心 32.35 公尺），從街上碰不到塔的牆（2026-12-22 使用者說
 * 「101牆邊沒有出現爬 或是沒有地方可以靠近」）：從裙樓的外牆爬起，站上屋頂再走到塔邊往上爬
 */
export const PODIUM_TOP = 25;
export const HALF_PODIUM = 32.35;
export const SECS: Sec[] = [
  { z0: 0, z1: PODIUM_TOP, w0: HALF_PODIUM, w1: HALF_PODIUM, shape: 'square' },
  { z0: PODIUM_TOP, z1: BASE_TOP, w0: HALF_GROUND + ((HALF_SEG_BOTTOM - HALF_GROUND) * PODIUM_TOP) / BASE_TOP, w1: HALF_SEG_BOTTOM, shape: 'notch' },
  ...Array.from({ length: SEG_N }, (_, k): Sec => ({ z0: BASE_TOP + k * SEG_H, z1: BASE_TOP + (k + 1) * SEG_H, w0: HALF_SEG_BOTTOM, w1: HALF_SEG_TOP, shape: 'notch' })),
  { z0: DECK[0], z1: DECK[1], w0: DECK[2], w1: DECK[2], shape: 'notch' },
  { z0: CROWN[0], z1: CROWN[1], w0: CROWN[2], w1: CROWN[2], shape: 'square' },
  { z0: CAP[0], z1: CAP[1], w0: CAP[2], w1: CAP[2] * CAP_TOP_K, shape: 'oct' },
  { z0: SPIRE[0], z1: SPIRE[1], w0: SPIRE[2], w1: SPIRE[3], shape: 'round' },
];
export const TOP = SPIRE[1];
export interface Ledge {
  z: number;
  outer: { w: number; shape: Shape };
  /** 往上那一段的牆（尖塔頂端沒有） */
  inner: { w: number; shape: Shape } | null;
  name: string;
}
/** 一段的頂上比上面那一段寬 1.5 公尺以上就是平台（第八節頂上到 91 樓的平台只差 0.5 公尺，算同一面牆） */
export const LEDGES: Ledge[] = [
  ...SECS.slice(0, -1).flatMap((s, i): Ledge[] => {
    const up = SECS[i + 1];
    if (s.w1 - up.w0 < 1.5) return [];
    const name = i === 0 ? '購物中心的屋頂' : i >= 2 && i <= SEG_N + 1 ? `第 ${i - 1} 節頂上的平台` : s.z1 === DECK[1] ? '91 樓的平台' : s.z1 === CROWN[1] ? '頂部方塊上面' : '尖塔底下';
    return [{ z: s.z1, outer: { w: s.w1, shape: s.shape }, inner: { w: up.w0, shape: up.shape }, name }];
  }),
  { z: TOP, outer: { w: SPIRE[3], shape: 'round' }, inner: null, name: '101 的最頂端' },
];
/** z 在哪一段（剛好在兩段中間的算上面那段） */
export function secAt(z: number): number {
  for (let i = 0; i < SECS.length; i++) if (z < SECS[i].z1) return i;
  return SECS.length - 1;
}
/** 牆在 z 這個高度的半寬、形狀 */
export function wallAt(z: number): { w: number; shape: Shape } {
  const s = SECS[secAt(z)];
  const k = Math.max(0, Math.min(1, (z - s.z0) / (s.z1 - s.z0)));
  return { w: s.w0 + (s.w1 - s.w0) * k, shape: s.shape };
}
/** 牆上 th 方向、z 高度的那一點和往外的法線（local） */
export function wallPoint(th: number, z: number): { q: Pt; n: Pt } {
  const { w, shape } = wallAt(z);
  const { r, n } = ray(shape, th);
  return { q: [Math.cos(th) * r * w, Math.sin(th) * r * w], n };
}
// ---- 爬不得的地方：旁邊接著別的房子（OSM 的位置，local 座標）
/** [到多高為止, 從多高, 從哪個方向, 逆時針到哪個方向] */
const NO_WALL: Array<[number, number, number, number]> = [
  // 裙樓：西北邊整片連著購物中心的其他棟；南邊中間的門廳；東邊的雨遮下面
  [PODIUM_TOP, 0, Math.atan2(HALF_PODIUM, 15.4), Math.atan2(-HALF_PODIUM, -31.5)],
  [PODIUM_TOP, 0, Math.atan2(-HALF_PODIUM, -10.2), Math.atan2(-HALF_PODIUM, 10.2)],
  [4, 0, Math.atan2(-6.6, HALF_PODIUM), Math.atan2(6.6, HALF_PODIUM)],
  // 塔的西北角：貼著 66 公尺高的圓頂那幾棟
  [68, PODIUM_TOP, (113 * Math.PI) / 180, (158 * Math.PI) / 180],
];
const TAU = 2 * Math.PI;
const mod = (a: number): number => ((a % TAU) + TAU) % TAU;
/** 牆上 th、z 這裡被別的房子擋住：離哪一邊的出口近、差多少弧度（正的是逆時針）；沒擋住是 0 */
export function wayOut(th: number, z: number): number {
  for (const [z1, z0, a, b] of NO_WALL) {
    if (z >= z1 || z < z0) continue;
    const [k, w] = [mod(th - a), mod(b - a)];
    if (k < w) return k < w / 2 ? -k - 1e-3 : w - k + 1e-3;
  }
  return 0;
}
/** 離 th 最近、從地上爬得到的方向（相鄰的兩塊都要避開，多算幾次） */
function freeTh(th: number): number {
  for (let i = 0; i < 4; i++) th += wayOut(th, 0);
  return th;
}
/** 裙樓屋頂上站不得的地方：西北邊比較高的那幾棟、南邊的門廳 */
const roofBlocked = (q: Pt): boolean => (q[1] > 11.5 && q[0] < -12) || (Math.abs(q[0]) < 6.4 && q[1] < -29.6);

const ledgeAt = (z: number): number => LEDGES.findIndex((l) => Math.abs(l.z - z) < 1e-6);

// ---- 人在 101 上：貼在牆上、滑下去、站在平台上
export type Hold = { on: 'wall' | 'slide'; th: number; z: number } | { on: 'ledge'; i: number; p: Pt } | Fall;
/** 跳下去：從 from（world）、z0 高，水平 v（公尺／秒，不變）、往上 JUMP_V 起跳，重力往下；t 過了幾秒、end 幾秒落地；land 落在第幾個平台（-1 是地上） */
export interface Fall {
  on: 'fall';
  from: Pt;
  z0: number;
  v: Pt;
  t: number;
  end: number;
  land: number;
}
/** 身體離牆多遠（公尺） */
const OFF = 0.4;
/** 爬的速度（公尺／秒）：上下、左右、快一點的倍數；放手滑下去 */
export const CLIMB_V = 3;
export const SIDE_V = 2;
export const FAST_K = 1.5;
export const SLIDE_V = 6;
/** 平台上離邊、離牆多近就不能再走過去；多近出現「爬」（公尺） */
const EDGE_M = 0.3;
const REACH_M = 0.95;
/** 從平台外緣往下爬：腳在平台下面多少（手抓著邊） */
const HANG_M = 1.7;

/** 人在哪（world）、腳多高、面向牆的方向（照 park3d 的 yaw：0 是往北、往東是正；站在平台上沒有） */
export function place(h: Hold): { at: Pt; z: number; face: number | null } {
  if (h.on === 'ledge') return { at: toWorld(h.p), z: LEDGES[h.i].z, face: null };
  if (h.on === 'fall') return { at: [h.from[0] + h.v[0] * h.t, h.from[1] + h.v[1] * h.t], z: h.z0 + JUMP_V * h.t - (GRAVITY * h.t * h.t) / 2, face: null };
  const { q, n } = wallPoint(h.th, h.z);
  const nw = turnVec(n);
  return { at: toWorld([q[0] + n[0] * OFF, q[1] + n[1] * OFF]), z: h.z, face: Math.atan2(-nw[0], -nw[1]) };
}
/** 牆上往 th 增加的方向（world、單位長度）和一個弧度走幾公尺 */
export function tangent(th: number, z: number): { t: Pt; len: number } {
  const e = 1e-4;
  const [a, b] = [wallPoint(th - e, z).q, wallPoint(th + e, z).q];
  const d: Pt = [(b[0] - a[0]) / (2 * e), (b[1] - a[1]) / (2 * e)];
  const len = Math.hypot(d[0], d[1]) || 1;
  return { t: turnVec([d[0] / len, d[1] / len]), len };
}
/** 平台上這一點（local）離外緣、離往上那面牆多遠（公尺，沿著從中心出去的方向量） */
function ledgeGap(l: Ledge, q: Pt): { out: number; wall: number } {
  const th = Math.atan2(q[1], q[0]);
  const g = Math.hypot(q[0], q[1]);
  const ro = ray(l.outer.shape, th).r;
  const out = l.outer.w * ro - g;
  const wall = l.inner ? g - l.inner.w * ray(l.inner.shape, th).r : Infinity;
  return { out, wall };
}
/** 平台上站得住 */
function ledgeOk(l: Ledge, q: Pt): boolean {
  if (!l.inner) return Math.hypot(q[0], q[1]) < 0.2;
  if (l.z === PODIUM_TOP && roofBlocked(q)) return false;
  const { out, wall } = ledgeGap(l, q);
  return out >= EDGE_M && wall >= EDGE_M;
}
/** 牆上 th、z 這裡踏上平台 l：站在離邊（往上爬上來的）或離牆（往下爬下來的）0.7 公尺的地方 */
function onLedge(i: number, th: number, from: 'below' | 'above'): Hold {
  const l = LEDGES[i];
  if (!l.inner) return { on: 'ledge', i, p: [0, 0] };
  const d: Pt = [Math.cos(th), Math.sin(th)];
  const g = from === 'below' ? l.outer.w * ray(l.outer.shape, th).r - 0.7 : l.inner.w * ray(l.inner.shape, th).r + 0.7;
  return { on: 'ledge', i, p: [d[0] * g, d[1] * g] };
}

/**
 * 按「爬」會怎樣：在地上（feet 是腳多高）101 的牆邊、站在平台上靠著往上那面牆是往上爬，站在平台外緣是往下爬；不行是 null。
 * 回傳抓住以後的樣子
 */
export function grab(p: Pt, feet: number, ledge: number | null): { hold: Hold; dir: 'up' | 'down' } | null {
  const q = toLocal(p);
  const th = Math.atan2(q[1], q[0]);
  if (ledge !== null) {
    const l = LEDGES[ledge];
    if (!l.inner) return { hold: { on: 'wall', th, z: l.z - HANG_M }, dir: 'down' };
    const { out, wall } = ledgeGap(l, q);
    if (wall <= REACH_M) return { hold: { on: 'wall', th, z: l.z }, dir: 'up' };
    if (out <= REACH_M && !wayOut(th, l.z - HANG_M)) return { hold: { on: 'wall', th, z: l.z - HANG_M }, dir: 'down' };
    return null;
  }
  if (feet > 0.6) return null;
  if (wayOut(th, 0)) return null;
  const g = Math.hypot(q[0], q[1]) - HALF_PODIUM * ray('square', th).r;
  return g > -0.5 && g <= REACH_M + OFF ? { hold: { on: 'wall', th, z: 0 }, dir: 'up' } : null;
}

export interface StepOut {
  /** null：下到地面了（ground 是站的地方） */
  hold: Hold | null;
  ground?: Pt;
  /** 剛踏上的平台（第幾個） */
  landed?: number;
}
/**
 * 牆上爬、滑下去過了 dt 秒：up 往上（-1～1）、side 往 th 增加的方向（-1～1）、fast 快一點。
 * 往上爬到平台的邊就踏上去；往下爬、滑到下面有平台就站上去，到地面就下來
 */
export function climbStep(h: Hold, up: number, side: number, dt: number, fast = false): StepOut {
  if (h.on === 'ledge' || h.on === 'fall') return { hold: h };
  const k = fast ? FAST_K : 1;
  const i0 = secAt(h.z);
  const s0 = SECS[i0];
  let th = h.th;
  let z = h.z;
  if (h.on === 'slide') z -= SLIDE_V * dt;
  else {
    z += Math.max(-1, Math.min(1, up)) * CLIMB_V * k * dt;
    if (side) th += (Math.max(-1, Math.min(1, side)) * SIDE_V * k * dt) / tangent(th, h.z).len;
  }
  th = Math.atan2(Math.sin(th), Math.cos(th));
  // 旁邊接著別的房子：往左右走不過去；往下碰到就先沿著牆往旁邊挪開
  if (wayOut(th, z)) {
    if (!wayOut(h.th, z)) th = h.th;
    else {
      const d = wayOut(h.th, z);
      z = h.z;
      th = h.th + Math.sign(d) * Math.min(Math.abs(d), (SLIDE_V * dt) / tangent(h.th, z).len);
    }
  }
  // 往上：到了這一段的頂，上面是平台就踏上去（尖塔頂端也是）
  if (z >= s0.z1 - 1e-9 && h.on === 'wall') {
    const li = ledgeAt(s0.z1);
    if (li >= 0) return { hold: onLedge(li, th, 'below'), landed: li };
    z = Math.min(z, TOP);
  }
  // 往下：到了這一段的底，下面是平台就站上去，是地面就下來（停著不動不算）
  const down = h.on === 'slide' || up < 0;
  if (down && z <= s0.z0 + 1e-9) {
    if (s0.z0 <= 0) {
      const { q, n } = wallPoint(th, 0);
      return { hold: null, ground: toWorld([q[0] + n[0] * (OFF + 0.25), q[1] + n[1] * (OFF + 0.25)]) };
    }
    const li = ledgeAt(s0.z0);
    if (li >= 0) return { hold: onLedge(li, th, 'above'), landed: li };
  }
  return { hold: { on: h.on, th, z: Math.max(0, z) } };
}
/** 平台上走（d 是想走的 world 位移）：走不過去的那一邊沿著滑過去 */
export function walkLedge(h: Hold & { on: 'ledge' }, d: Pt): Hold {
  const l = LEDGES[h.i];
  const [c, s] = [Math.cos(TURN), Math.sin(TURN)];
  const dl: Pt = [d[0] * c + d[1] * s, -d[0] * s + d[1] * c];
  for (const step of [dl, [dl[0], 0] as Pt, [0, dl[1]] as Pt]) {
    const q: Pt = [h.p[0] + step[0], h.p[1] + step[1]];
    if (ledgeOk(l, q)) return { on: 'ledge', i: h.i, p: q };
  }
  return h;
}
/** 記住站哪用的：101 底下、這一面牆外面的地上 */
export function groundBelow(h: Hold): Pt {
  if (h.on === 'fall') return groundBelow({ on: 'wall', th: Math.atan2(...(toLocal(place(h).at).reverse() as Pt)), z: 0 });
  const th = h.on === 'ledge' ? Math.atan2(h.p[1], h.p[0]) : h.th;
  const { q, n } = wallPoint(freeTh(th), 0);
  return toWorld([q[0] + n[0] * 1.5, q[1] + n[1] * 1.5]);
}

// ---- 跳下去（2026-12-22 使用者說「新增跳下去 根據重力  自由落體」）：沒有空氣阻力，從 91 樓的平台到街上大約 9 秒
/** 站在平台外緣（按跳是跳下去） */
export function atEdge(h: Hold): boolean {
  if (h.on !== 'ledge') return false;
  const l = LEDGES[h.i];
  return !l.inner || ledgeGap(l, h.p).out <= REACH_M;
}
/** 往前跳多快（公尺／秒）：先試站著跳的，會撞到房子再用跑的 */
const LEAP_V = [3, 4.5, 6];
const LEAP_TURN = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1];
/**
 * 從平台外緣往 yaw 那邊跳（背對外面就往正外面）：roof 那裡的房子多高（沒有是 0）、ok 地上站得住嗎。
 * 先把整條路算過：不會穿過房子、落在站得住的地方才跳；都不行是 null
 */
export function leap(h: Hold, yaw: number, roof: (p: Pt) => number, ok: (p: Pt) => boolean): Fall | null {
  if (h.on !== 'ledge') return null;
  const from = toWorld(h.p);
  const z0 = LEDGES[h.i].z;
  const out = turnVec(h.p);
  const outYaw = Math.atan2(out[0], out[1]);
  const base = LEDGES[h.i].inner && Math.cos(yaw - outYaw) < 0.3 ? outYaw : yaw;
  for (const turn of LEAP_TURN)
    for (const sp of LEAP_V) {
      const f: Fall = { on: 'fall', from, z0, v: [Math.sin(base + turn) * sp, Math.cos(base + turn) * sp], t: 0, end: 0, land: -1 };
      const hit = flight(f, h.i, roof, ok);
      if (hit) return { ...f, ...hit };
    }
  return null;
}
/** 掉到 z 要幾秒 */
const fallTime = (z0: number, z: number): number => (JUMP_V + Math.sqrt(JUMP_V * JUMP_V + 2 * GRAVITY * (z0 - z))) / GRAVITY;
function flight(f: Fall, start: number, roof: (p: Pt) => number, ok: (p: Pt) => boolean): { end: number; land: number } | null {
  const total = fallTime(f.z0, 0);
  // 經過的平台：落在上面站得住就停在那裡，擦到邊的不算
  let end = total;
  let land = -1;
  for (let i = start; i >= 0; i--) {
    const t = fallTime(f.z0, LEDGES[i].z);
    const q = toLocal(place({ ...f, t }).at);
    if (Math.hypot(q[0], q[1]) > LEDGES[i].outer.w * ray(LEDGES[i].outer.shape, Math.atan2(q[1], q[0])).r + 0.3) continue;
    if (i === start || !ledgeOk(LEDGES[i], q)) return null;
    [end, land] = [t, i];
    break;
  }
  for (let t = 0; t < end; t += 1 / 60) {
    const { at, z } = place({ ...f, t });
    const q = toLocal(at);
    const w = wallAt(z);
    if (t > 0 && z < TOP && Math.hypot(q[0], q[1]) < w.w * ray(w.shape, Math.atan2(q[1], q[0])).r) return null;
    for (const [x, y] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) if (roof([at[0] + x, at[1] + y]) > z + 0.1) return null;
  }
  if (land < 0 && !ok(place({ ...f, t: end }).at)) return null;
  return { end, land };
}
/** 掉了 dt 秒：落地 done（掉了幾公尺、幾秒、落地時速幾公里） */
export function fallStep(f: Fall, dt: number): { fall: Fall; done: { drop: number; s: number; kmh: number } | null } {
  const t = Math.min(f.end, f.t + dt);
  const fall = { ...f, t };
  if (t < f.end) return { fall, done: null };
  return { fall, done: { drop: f.z0 - (f.land < 0 ? 0 : LEDGES[f.land].z), s: f.end, kmh: Math.abs(JUMP_V - GRAVITY * f.end) * 3.6 } };
}
