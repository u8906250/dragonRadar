/**
 * 叫來的車的樣子（2026-12-22 使用者說「外型像robotaxi(金色那台)」）：香檳金色的兩人座小車，車頭低、車頂一路滑到車尾、
 * 前後各一條細細的燈、金色的圓盤輪圈、門往上掀開、裡面沒有方向盤。照那種樣子自己做的，不放廠牌的標誌和名字。
 * 拉近可以坐進車裡看（2026-12-22 使用者說「車子有辦法拉近視角到車內嗎」）：車身是兩層，外面那層只畫朝外的面（金色、黑玻璃），
 * 裡面那層是內裝、窗戶挖空，所以從外面看玻璃是黑的、坐在裡面看得出去。
 * 車身是一圈一圈的斷面接起來的（車頭在 -z），顏色、玻璃、燈照每一點在車上的位置畫在一張圖上；怎麼開在 taxi-road.ts
 */
import * as THREE from 'three';
import { CAR_L, CAR_W, WHEEL_BASE } from './taxi-road';

/** 沿著車長的幾個點內插（平滑）；先算成一張表，畫圖時要查幾十萬次 */
function curve(keys: Array<[number, number]>): (z: number) => number {
  const at = spline(keys);
  const [z0, n] = [keys[0][0], 1024];
  const step = (keys[keys.length - 1][0] - z0) / n;
  const t = Float32Array.from({ length: n + 1 }, (_, i) => at(z0 + step * i));
  return (z) => {
    const k = Math.max(0, Math.min(n - 1e-6, (z - z0) / step));
    const i = Math.floor(k);
    return t[i] + (t[i + 1] - t[i]) * (k - i);
  };
}
function spline(keys: Array<[number, number]>): (z: number) => number {
  return (z) => {
    if (z <= keys[0][0]) return keys[0][1];
    for (let i = 0; i + 1 < keys.length; i++) {
      const [z0, a] = keys[i];
      const [z1, b] = keys[i + 1];
      if (z > z1) continue;
      const slope = (j: number): number => {
        const [p, q] = [keys[Math.max(0, j - 1)], keys[Math.min(keys.length - 1, j + 1)]];
        return (q[1] - p[1]) / (q[0] - p[0] || 1);
      };
      const [t, d] = [(z - z0) / (z1 - z0), z1 - z0];
      const [t2, t3] = [t * t, t * t * t];
      return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * d * slope(i) + (-2 * t3 + 3 * t2) * b + (t3 - t2) * d * slope(i + 1);
    }
    return keys[keys.length - 1][1];
  };
}
const END = CAR_L / 2;
/** 車頂的線、車底的線、腰線（車身和玻璃交界）、半寬 */
const TOP = curve([[-END, 0.6], [-1.95, 0.72], [-1.5, 0.86], [-1.05, 0.99], [-0.55, 1.2], [-0.05, 1.34], [0.4, 1.36], [0.9, 1.29], [1.4, 1.14], [1.85, 0.99], [END, 0.88]]);
const BOTTOM = curve([[-END, 0.34], [-1.95, 0.22], [-1.4, 0.18], [1.4, 0.18], [1.9, 0.26], [END, 0.42]]);
const BELT = curve([[-END, 0.5], [-1.9, 0.62], [-1.2, 0.74], [-0.4, 0.8], [0.6, 0.84], [1.4, 0.84], [END, 0.76]]);
const HALF = curve([[-END, 0.74], [-1.95, 0.85], [-1.4, 0.93], [-0.8, 0.945], [1.0, 0.95], [1.6, 0.93], [1.95, 0.86], [END, 0.76]]);
/** 車頭、車尾從上面看是圓的：兩側往後（前）收多少 */
const BOW = 0.2;
const WHEEL_R = 0.36;
const WHEEL_Z = WHEEL_BASE / 2;

/** 斷面（右半邊，從車底中間往上到車頂中間）：u 0～1 */
const RING = 44;
/** 斷面 u 的地方照寬、高怎麼算（x = 寬×a + b，y = 車底×c + 腰線×d + 車頂×e + f）：畫圖要查幾十萬次，每個 u 只算一次 */
const COEF = new Map<number, [number, number, number, number, number, number]>();
function coefOf(u: number): [number, number, number, number, number, number] {
  let v = COEF.get(u);
  if (v) return v;
  if (u < 0.16) v = [(u / 0.16) * 0.84, 0, 1, 0, 0, 0];
  else if (u < 0.24) {
    const a = ((u - 0.16) / 0.08) * (Math.PI / 2);
    v = [0.84 + 0.16 * Math.sin(a), 0, 1, 0, 0, 0.12 * (1 - Math.cos(a))];
  } else if (u < 0.5) {
    const t = (u - 0.24) / 0.26;
    v = [1 - 0.018 * t * t, -0.012 * Math.sin(t * Math.PI), 1 - t, t, 0, 0.12 * (1 - t)];
  } else {
    // 腰線以上：越靠中間（駕駛艙）窗戶越往裡斜
    const a = ((u - 0.5) / 0.5) * (Math.PI / 2);
    const k = Math.sin(a) ** 0.92;
    v = [0.982 * Math.max(0, Math.cos(a)) ** 0.86, 0, 0, 1 - k, k, 0];
  }
  COEF.set(u, v);
  return v;
}
function section(z: number, u: number, pinch: number): [number, number, number] {
  const [w, y0, yb, h] = [HALF(z), BOTTOM(z), BELT(z), TOP(z)];
  const f = coefOf(u);
  const [x, y] = [w * f[0] + f[1], y0 * f[2] + yb * f[3] + h * f[4] + f[5]];
  const yc = (y0 + h) / 2;
  const k = z < 0 ? Math.max(0, (-z - 1.3) / (END - 1.3)) : Math.max(0, (z - 1.45) / (END - 1.45));
  return [x * (1 - 0.06 * (1 - pinch)), yc + (y - yc) * pinch, z - Math.sign(z) * BOW * k * k * (x / 0.9) ** 2];
}
/** 每一圈在哪裡：頭尾多幾圈收起來（圓圓的，不是平的） */
const STATIONS: Array<[number, number]> = (() => {
  const out: Array<[number, number]> = [];
  for (const [d, p] of [[0.075, 0.02], [0.072, 0.35], [0.062, 0.6], [0.042, 0.82], [0.016, 0.95]] as Array<[number, number]>) out.push([-END - d, p]);
  const n = 64;
  for (let i = 0; i <= n; i++) out.push([-END + (CAR_L * i) / n, 1]);
  for (const [d, p] of [[0.016, 0.95], [0.042, 0.82], [0.062, 0.6], [0.072, 0.35], [0.075, 0.02]] as Array<[number, number]>) out.push([END + d, p]);
  return out;
})();
const at = (si: number, u: number): [number, number, number] => {
  const i = Math.max(0, Math.min(STATIONS.length - 2, Math.floor(si)));
  const t = si - i;
  const [z0, p0] = STATIONS[i];
  const [z1, p1] = STATIONS[i + 1];
  const z = z0 + (z1 - z0) * t;
  const [x, y, zz] = section(Math.max(-END, Math.min(END, z)), u, p0 + (p1 - p0) * t);
  return [x, y, zz + (z < -END ? z + END : z > END ? z - END : 0)];
};
/** 車門：第幾圈到第幾圈、斷面的哪一段 */
const stationOf = (z: number): number => STATIONS.findIndex(([s]) => s >= z);
const DOOR = { s0: stationOf(-0.86), s1: stationOf(0.78), u0: 11, u1: 37 };

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 圖上這一點：顏色（sRGB 0～255）、粗糙、金屬、發光 */
interface Paint {
  c: [number, number, number];
  rough: number;
  metal: number;
  glow: [number, number, number];
}
const GOLD: Paint = { c: [214, 176, 106], rough: 0.3, metal: 0.72, glow: [0, 0, 0] };
const GLASS: Paint = { c: [15, 17, 21], rough: 0.08, metal: 0.25, glow: [0, 0, 0] };
const TRIM: Paint = { c: [30, 30, 32], rough: 0.75, metal: 0, glow: [0, 0, 0] };
const mix = (a: Paint, b: Paint, k: number): Paint => {
  if (k <= 0) return a;
  const m = (p: number, q: number): number => p + (q - p) * k;
  return { c: [m(a.c[0], b.c[0]), m(a.c[1], b.c[1]), m(a.c[2], b.c[2])], rough: m(a.rough, b.rough), metal: m(a.metal, b.metal), glow: [m(a.glow[0], b.glow[0]), m(a.glow[1], b.glow[1]), m(a.glow[2], b.glow[2])] };
};
/** 離擋風玻璃的邊多遠（公尺，裡面是正的）：車頭蓋後面到車頂前面，從上面看是彎的，A 柱留一條 */
const windOf = (x: number, z: number): number => Math.min(z - (-1.12 + 0.2 * x * x), -0.12 - 0.12 * x * x - z, 0.74 - 0.2 * smooth(-1, -0.2, z) - Math.abs(x));
/** 離側窗的邊多遠：腰線上面一點到車頂邊，前後收尖 */
function sideOf(x: number, y: number, z: number, wind: number): number {
  if (x <= 0.3) return -1;
  const belt = BELT(z);
  return Math.min(y - (belt + 0.035), belt + (TOP(z) - belt) * 0.8 - y, z + 0.8 - (y - belt) * 1.35, 1.12 - z - (y - belt) * 1.5, x - 0.42, -wind - 0.05);
}
function paint(x: number, y: number, z: number, u: number, si: number): Paint {
  const E = 0.006;
  let p = GOLD;
  const belt = BELT(z);
  const wind = windOf(x, z);
  p = mix(p, GLASS, smooth(-E, E, Math.max(wind, sideOf(x, y, z, wind))));
  // 車底、門檻、前後保險桿下面：黑的
  const low = z < -1.6 ? 0.36 : z > 1.6 ? 0.5 : 0.26;
  p = mix(p, TRIM, smooth(low + E, low - E, y));
  // 輪拱：比輪子大一圈，黑的
  if (x > 0.5) for (const wz of [-WHEEL_Z, WHEEL_Z]) p = mix(p, TRIM, smooth(WHEEL_R + 0.055, WHEEL_R + 0.045, Math.hypot(z - wz, y - WHEEL_R)));
  // 車門縫、車頭蓋和後車廂的縫
  const line = (d: number): void => {
    p = mix(p, { ...TRIM, c: [84, 66, 36] }, 0.85 * smooth(0.0075, 0.0035, Math.abs(d)));
  };
  if (wind < -0.02 && si > DOOR.s0 - 0.6 && si < DOOR.s1 + 0.6 && u >= DOOR.u0 / RING - 0.004 && u <= DOOR.u1 / RING + 0.004) {
    if (u > DOOR.u0 / RING) for (const s of [DOOR.s0, DOOR.s1]) line((si - s) * (CAR_L / 64));
    for (const e of [DOOR.u0, DOOR.u1]) line((u - e / RING) * 2.6);
  }
  if (y > belt && x < 0.72 && z > 1.0) line(z - 1.02 - 0.05 * x * x);
  if (y > belt && x < 0.7 && z > 1.0) line(x - 0.68);
  if (y > belt - 0.02 && z < -1.2) line(z + 1.86 - 0.2 * x * x);
  // 前面一條白色的燈、後面一條紅色的燈（兩側往後面、前面彎過去）
  if (z < -1.5) p = mix(p, { c: [245, 248, 255], rough: 0.4, metal: 0, glow: [235, 242, 255] }, smooth(0.016, 0.01, Math.abs(y - 0.565)) * smooth(0.8, 0.78, x) * smooth(0.02, 0.03, x));
  if (z > 1.6) p = mix(p, { c: [200, 24, 20], rough: 0.4, metal: 0, glow: [255, 38, 24] }, smooth(0.017, 0.011, Math.abs(y - 0.74)) * smooth(0.82, 0.8, x));
  return p;
}
/** 內裝的這一點：車頂、柱子淺灰，門板米色、上緣和下面深灰，窗戶邊一圈黑的；窗戶透明（最後一個數字 0） */
function lining(x: number, y: number, z: number, si: number): [number, number, number, number] {
  const wind = windOf(x, z);
  const d = Math.max(wind, sideOf(x, y, z, wind));
  const belt = BELT(z);
  type C3 = [number, number, number];
  const blend = (a: C3, b: C3, k: number): C3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const dark: C3 = [44, 44, 47];
  // 腰線上面：車頂比較暗（光從窗戶進來），越後面越暗
  const roof = 0.9 - 0.18 * smooth(0.45, 0, x) - 0.2 * smooth(0.2, 1.1, z);
  let c: C3 = [206 * roof, 201 * roof, 191 * roof];
  // 門板：上緣深灰、中間米色（越下面越暗）、扶手的陰影、腳邊深灰
  const door = 0.62 + 0.36 * smooth(0.3, belt, y);
  c = blend(c, dark, smooth(belt + 0.03, belt + 0.015, y));
  c = blend(c, [201 * door, 184 * door, 155 * door], smooth(belt - 0.07, belt - 0.08, y));
  c = blend(c, [96, 88, 76], 0.75 * smooth(0.022, 0.004, Math.abs(y - 0.585)));
  c = blend(c, dark, smooth(0.4, 0.385, y));
  // 前面車頭蓋底下、後面
  c = blend(c, [26, 26, 28], Math.max(smooth(-1.0, -1.06, z) * smooth(0.02, -0.02, wind), smooth(0.98, 1.02, z)));
  for (const s of [DOOR.s0, DOOR.s1]) c = blend(c, [22, 22, 24], 0.8 * smooth(0.008, 0.004, Math.abs((si - s) * (CAR_L / 64))));
  c = blend(c, [20, 20, 22], smooth(-0.038, -0.02, d));
  return [...c, 255 * (1 - smooth(-0.009, 0.009, d))];
}
/** 四張圖：顏色、粗糙（綠）金屬（藍）、發光、內裝。左右對稱，只畫右半邊；畫一次就留著 */
const [MAP_W, MAP_H] = [384, 896];
const maps4 = [0, 1, 2, 3].map(() => new Uint8Array(0));
let painted = 0;
/** 先畫好車子的圖：一次畫 budgetMs 毫秒（手機整張要一秒多，叫車那一下才不會停住）；畫完了回傳 true */
export function prepareTaxi(budgetMs = Infinity): boolean {
  const t0 = performance.now();
  if (!maps4[0].length) maps4.forEach((_, k) => (maps4[k] = new Uint8Array(MAP_W * MAP_H * 4)));
  const [c, m, g, n] = maps4;
  for (; painted < MAP_H && performance.now() - t0 < budgetMs; painted++) {
    const si = ((painted + 0.5) / MAP_H) * (STATIONS.length - 1);
    for (let i = 0; i < MAP_W; i++) {
      const u = (i + 0.5) / MAP_W;
      const [x, y, z] = at(si, u);
      const p = paint(x, y, z, u, si);
      const k = (painted * MAP_W + i) * 4;
      c.set([p.c[0], p.c[1], p.c[2], 255], k);
      m.set([0, p.rough * 255, p.metal * 255, 255], k);
      g.set([p.glow[0], p.glow[1], p.glow[2], 255], k);
      n.set(lining(x, y, z, si), k);
    }
  }
  return painted === MAP_H;
}
function paintMaps(): { map: THREE.DataTexture; mr: THREE.DataTexture; glow: THREE.DataTexture; inner: THREE.DataTexture } {
  prepareTaxi();
  const [c, m, g, n] = maps4;
  const tex = (d: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, MAP_W, MAP_H);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(c, true), mr: tex(m, false), glow: tex(g, true), inner: tex(n, true) };
}
/** 車身的一片：第 s0～s1 圈、斷面 u0～u1 格；skip 的格子不要（門的洞） */
function shell(side: 1 | -1, s0: number, s1: number, u0: number, u1: number, skip?: (s: number, u: number) => boolean): { pos: number[]; uv: number[]; idx: number[] } {
  const [pos, uv, idx]: number[][] = [[], [], []];
  const n = u1 - u0 + 1;
  for (let s = s0; s <= s1; s++)
    for (let u = u0; u <= u1; u++) {
      const [x, y, z] = at(s, u / RING);
      pos.push(x * side, y, z);
      uv.push(u / RING, s / (STATIONS.length - 1));
    }
  for (let s = 0; s < s1 - s0; s++)
    for (let u = 0; u < n - 1; u++) {
      if (skip?.(s + s0, u + u0)) continue;
      const [a, b, c, d] = [s * n + u, s * n + u + 1, (s + 1) * n + u, (s + 1) * n + u + 1];
      if (side === 1) idx.push(a, b, d, a, d, c);
      else idx.push(a, d, b, a, c, d);
    }
  return { pos, uv, idx };
}
/** 每一點的法線照整個車身算（門和車身接起來才看不出來） */
function normalAt(s: number, u: number, side: 1 | -1): [number, number, number] {
  const d = 0.02;
  const [a, b] = [at(Math.max(0, s - 0.3), u), at(Math.min(STATIONS.length - 1.001, s + 0.3), u)];
  const [lo, hi] = [at(Math.min(s, STATIONS.length - 1.001), Math.max(0, u - d)), at(Math.min(s, STATIONS.length - 1.001), Math.min(1, u + d))];
  const p = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const q = new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  // 車頂、車底中間左右對稱：不往旁邊歪
  if (u >= 1 - 1e-6 || u <= 1e-6) q.set(u > 0.5 ? -1 : 1, 0, 0);
  const n = q.cross(p).normalize();
  return [n.x * side, n.y, n.z];
}
function geometry(parts: Array<{ side: 1 | -1; s0: number; s1: number; u0: number; u1: number; skip?: (s: number, u: number) => boolean }>): THREE.BufferGeometry {
  const [pos, uv, nor, idx]: number[][] = [[], [], [], []];
  for (const p of parts) {
    const base = pos.length / 3;
    const g = shell(p.side, p.s0, p.s1, p.u0, p.u1, p.skip);
    pos.push(...g.pos);
    uv.push(...g.uv);
    for (let s = p.s0; s <= p.s1; s++) for (let u = p.u0; u <= p.u1; u++) nor.push(...normalAt(s, u / RING, p.side));
    for (const i of g.idx) idx.push(i + base);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [w, h];
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** 金屬反射的環境：上面天空、中間地平線亮亮的、下面地面（不照真的天色，晚上調暗） */
function envMap(): THREE.CubeTexture {
  const face = (kind: 'side' | 'up' | 'down'): HTMLCanvasElement => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    if (kind === 'side') {
      const l = g.createLinearGradient(0, 0, 0, 64);
      for (const [k, c] of [[0, '#b9d3ea'], [0.4, '#e9f1f6'], [0.49, '#ffffff'], [0.53, '#8d8a84'], [0.7, '#6f6c67'], [1, '#5c5a56']] as Array<[number, string]>) l.addColorStop(k, c);
      g.fillStyle = l;
    } else g.fillStyle = kind === 'up' ? '#a9c8e6' : '#5a5854';
    g.fillRect(0, 0, 64, 64);
    return cv;
  };
  const t = new THREE.CubeTexture([face('side'), face('side'), face('up'), face('down'), face('side'), face('side')]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** 坐在車裡，眼睛在哪裡（左邊的位子；往右、往上、往後，公尺） */
export const CABIN_EYE = [-0.37, 1.15, 0.24] as const;
/** 直的手機畫面：坐中間前面一點，路看得多、螢幕不被切掉 */
export const CABIN_EYE_TALL = [-0.16, 1.18, 0.08] as const;
/** 顏色照每一面朝哪裡先算好明暗（車裡不照外面的太陽，太陽會穿過車頂） */
function shaded(geo: THREE.BufferGeometry, hex: number, k = 1): THREE.BufferGeometry {
  const n = geo.getAttribute('normal');
  const c = new THREE.Color();
  const out = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    c.setHex(hex).multiplyScalar(k * (0.6 + 0.3 * n.getY(i) - 0.16 * n.getZ(i)));
    out.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geo;
}
/** 側面的形狀（z, y）往左右拉成 w 寬、邊角圓圓的一塊，中間在 x */
function slab(pts: Array<[number, number]>, w: number, x: number, round: number): THREE.BufferGeometry {
  // 角磨圓：每個角換成一小段弧
  const shape = new THREE.Shape();
  pts.forEach((p, i) => {
    const [a, b] = [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]];
    const toward = (q: [number, number]): [number, number] => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const r = Math.min(round, l * 0.45) / l;
      return [p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r];
    };
    const [s, e] = [toward(a), toward(b)];
    if (i) shape.lineTo(...s);
    else shape.moveTo(...s);
    shape.quadraticCurveTo(p[0], p[1], e[0], e[1]);
  });
  const bevel = Math.min(0.035, round * 0.6);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 5 });
  // 形狀畫在 (z, y)、往 z 拉：轉成往 x 拉
  geo.translate(0, 0, -(w - 2 * bevel) / 2);
  geo.rotateY(-Math.PI / 2);
  geo.translate(x, 0, 0);
  return geo;
}

export interface Taxi3d {
  group: THREE.Group;
  /** 儀表台的螢幕：時速、自動開到哪裡、還有多遠 */
  screen(kmh: number, to: string, left: string, max?: number): void;
  /** 放在哪裡（公尺）、面向、前輪轉多少、這一格走了多遠（輪子轉）、門開多少（0～1 是右邊那一扇、0～-1 是左邊那一扇）、晚上多暗；y 地面多高、tilt 車頭往上多少（坡上） */
  pose(at: [number, number], h: number, steer: number, rolled: number, door: number, night: number, y?: number, tilt?: number): void;
  /** 0 看不見～1（開走的時候慢慢不見） */
  fade(a: number): void;
  dispose(): void;
}
export function buildTaxi(): Taxi3d {
  const group = new THREE.Group();
  const maps = paintMaps();
  const env = envMap();
  const skin = new THREE.MeshStandardMaterial({ map: maps.map, roughnessMap: maps.mr, metalnessMap: maps.mr, roughness: 1, metalness: 1, emissive: 0xffffff, emissiveMap: maps.glow, emissiveIntensity: 0.9, envMap: env });
  // 內裝：從裡面看才有，窗戶挖空
  const inner = new THREE.MeshBasicMaterial({ map: maps.inner, side: THREE.BackSide, alphaTest: 0.5, alphaToCoverage: true });
  // 窗戶的邊用抗鋸齒的格子變柔和；畫布本身的透明度不要動（不然邊上會透出網頁的底色）
  Object.assign(inner, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const cabin = new THREE.MeshBasicMaterial({ vertexColors: true });
  const mats: THREE.Material[] = [skin, inner, cabin];
  const geos: THREE.BufferGeometry[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group): THREE.Mesh => {
    geos.push(geo);
    const x = new THREE.Mesh(geo, m);
    parent.add(x);
    return x;
  };
  const last = STATIONS.length - 1;
  const hole = (s: number, u: number): boolean => s >= DOOR.s0 && s < DOOR.s1 && u >= DOOR.u0 && u < DOOR.u1;
  const hull = geometry([
    { side: 1, s0: 0, s1: last, u0: 0, u1: RING, skip: hole },
    { side: -1, s0: 0, s1: last, u0: 0, u1: RING, skip: hole },
  ]);
  add(hull, skin);
  group.add(new THREE.Mesh(hull, inner));
  // 門：鉸鏈在前面上面，往外往上掀
  const doors = ([1, -1] as const).map((side) => {
    const hinge = new THREE.Group();
    const [hx, hy, hz] = at(DOOR.s0, DOOR.u1 / RING);
    hinge.position.set(hx * side, hy, hz);
    const geo = geometry([{ side, ...DOOR }]);
    geo.translate(-hx * side, -hy, -hz);
    add(geo, skin, hinge);
    hinge.add(new THREE.Mesh(geo, inner));
    group.add(hinge);
    return { side, hinge };
  });
  // 裡面：地板、兩張椅子、儀表台上一塊螢幕（沒有方向盤）
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, k = 1): void => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    add(shaded(g, hex, k), cabin);
  };
  const part = (pts: Array<[number, number]>, w: number, x: number, round: number, hex: number, k = 1): void => void add(shaded(slab(pts, w, x, round), hex, k), cabin);
  const [DARK, SEAT] = [0x3a3a3e, 0xd8c9ae];
  box(1.62, 0.05, 2.1, 0, 0.27, 0, DARK, 0.7);
  box(1.6, 0.65, 0.06, 0, 0.57, 1.0, DARK, 0.7);
  box(1.0, 0.95, 0.06, 0, 0.72, 1.0, DARK, 0.7);
  // 儀表台：上面深灰、面向你的一條米色飾板、下面收進去
  part([[-1.24, 0.3], [-1.24, 0.83], [-0.74, 0.8], [-0.7, 0.72], [-0.86, 0.56], [-0.92, 0.3]], 1.6, 0, 0.05, DARK);
  part([[-0.75, 0.765], [-0.66, 0.735], [-0.675, 0.675], [-0.78, 0.64]], 1.56, 0, 0.02, SEAT, 0.95);
  // 中間的扶手、兩張椅子（椅墊、椅背、頭枕）
  part([[-0.1, 0.3], [-0.1, 0.56], [0.52, 0.6], [0.6, 0.3]], 0.13, 0, 0.05, DARK, 1.1);
  for (const x of [-0.38, 0.38]) {
    part([[-0.12, 0.36], [-0.1, 0.52], [0.5, 0.47], [0.52, 0.3]], 0.58, x, 0.07, SEAT);
    part([[0.42, 0.42], [0.62, 1.0], [0.76, 0.97], [0.6, 0.36]], 0.56, x, 0.07, SEAT, 0.96);
    part([[0.62, 1.0], [0.67, 1.17], [0.78, 1.14], [0.74, 0.98]], 0.3, x, 0.05, SEAT, 0.9);
  }
  // 螢幕：立在儀表台中間、微微往上仰；字有變才重畫
  const face = canvasTex(512, 320, () => undefined);
  const lcd = new THREE.MeshBasicMaterial({ map: face });
  mats.push(lcd);
  const stand = new THREE.Group();
  stand.position.set(0, 0.93, -0.76);
  stand.rotation.x = -0.16;
  group.add(stand);
  add(shaded(new THREE.BoxGeometry(0.47, 0.3, 0.022), 0x1b1c20), cabin, stand).position.z = -0.013;
  add(new THREE.PlaneGeometry(0.448, 0.28), lcd, stand);
  let shown = '';
  const screen = (kmh: number, to: string, left: string, max = 0): void => {
    const key = `${kmh}|${to}|${left}|${max}`;
    if (key === shown) return;
    shown = key;
    const g = (face.image as HTMLCanvasElement).getContext('2d')!;
    const font = (px: number, w = 700): string => `${w} ${px}px system-ui, 'Noto Sans TC', sans-serif`;
    g.fillStyle = '#12161c';
    g.fillRect(0, 0, 512, 320);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#f4f1ea';
    g.font = font(150);
    g.fillText(String(kmh), 256, to ? 158 : 200);
    g.fillStyle = '#8f99a6';
    g.font = font(30, 500);
    g.fillText(max ? `km/h・最快 ${max}` : 'km/h', 256, to ? 200 : 246);
    if (to) {
      g.fillStyle = '#232a33';
      g.fillRect(0, 226, 512, 94);
      g.fillStyle = '#ea611d';
      g.beginPath();
      g.arc(42, 273, 11, 0, Math.PI * 2);
      g.fill();
      g.textAlign = 'left';
      g.fillStyle = '#f4f1ea';
      g.font = font(34);
      g.fillText(to, 66, 285, 262);
      g.textAlign = 'right';
      g.fillStyle = '#b9c1cb';
      g.font = font(30, 500);
      g.fillText(left, 490, 284, 150);
    }
    face.needsUpdate = true;
  };
  screen(0, '', '');
  // 輪子：金色的圓盤、一圈細溝，外面是黑色的胎
  const disc = canvasTex(256, 256, (g) => {
    g.fillStyle = '#1b1b1d';
    g.fillRect(0, 0, 256, 256);
    g.translate(128, 128);
    const l = g.createLinearGradient(-90, -90, 90, 90);
    l.addColorStop(0, '#e9cf94');
    l.addColorStop(0.5, '#cda55e');
    l.addColorStop(1, '#a88243');
    g.fillStyle = l;
    g.beginPath();
    g.arc(0, 0, 104, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(60, 44, 18, 0.55)';
    g.lineWidth = 4;
    for (const r of [96, 30]) {
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();
    }
    for (let i = 0; i < 9; i++) {
      g.rotate((Math.PI * 2) / 9);
      g.beginPath();
      g.moveTo(8, 40);
      g.lineTo(20, 86);
      g.stroke();
    }
  });
  const tire = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95 });
  const cap = new THREE.MeshStandardMaterial({ map: disc, roughness: 0.38, metalness: 0.55, envMap: env });
  mats.push(tire, cap);
  const wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.24, 36);
  wheelGeo.rotateZ(-Math.PI / 2);
  geos.push(wheelGeo);
  const wheels = [-WHEEL_Z, WHEEL_Z].flatMap((z) =>
    [1, -1].map((side) => {
      const turn = new THREE.Group();
      turn.position.set(side * (CAR_W / 2 - 0.1), WHEEL_R, z);
      const w = new THREE.Mesh(wheelGeo, [tire, cap, cap]);
      turn.add(w);
      group.add(turn);
      return { front: z < 0, turn, w };
    }),
  );
  // 車底下一塊軟軟的影子（影子的圖不用每一格重畫）、晚上車頭前面照亮的地
  const blob = canvasTex(64, 128, (g) => {
    const l = g.createRadialGradient(32, 32, 6, 32, 32, 32);
    l.addColorStop(0, 'rgba(0,0,0,0.62)');
    l.addColorStop(0.6, 'rgba(0,0,0,0.42)');
    l.addColorStop(1, 'rgba(0,0,0,0)');
    g.scale(1, 2);
    g.fillStyle = l;
    g.fillRect(0, 0, 64, 64);
  });
  const beam = canvasTex(128, 128, (g) => {
    const l = g.createRadialGradient(64, 84, 4, 64, 66, 62);
    l.addColorStop(0, 'rgba(255,246,222,0.5)');
    l.addColorStop(0.35, 'rgba(255,245,218,0.3)');
    l.addColorStop(0.7, 'rgba(255,244,214,0.08)');
    l.addColorStop(1, 'rgba(255,244,214,0)');
    g.fillStyle = l;
    g.fillRect(0, 0, 128, 128);
  });
  const flat = (w: number, d: number, z: number, m: THREE.Material, order: number): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const x = add(geo, m);
    x.position.set(0, 0.03, z);
    x.renderOrder = order;
    return x;
  };
  const under = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 } as const;
  const shade = new THREE.MeshBasicMaterial({ map: blob, ...under });
  const glow = new THREE.MeshBasicMaterial({ map: beam, ...under, blending: THREE.AdditiveBlending, fog: false });
  mats.push(shade, glow);
  flat(CAR_W + 0.9, CAR_L + 0.9, 0, shade, 2);
  const light = flat(8, 17, -END - 6.2, glow, 3);
  let [spin, a] = [0, 1];
  const solid = [skin, inner, cabin, lcd, tire, cap];
  return {
    group,
    screen,
    pose(p, h, steer, rolled, door, night, y = 0, tilt = 0) {
      group.position.set(p[0], y, -p[1]);
      group.rotation.set(tilt, -h, 0, 'YXZ');
      spin = (spin + rolled / WHEEL_R) % (Math.PI * 2);
      for (const w of wheels) {
        w.w.rotation.x = -spin;
        if (w.front) w.turn.rotation.y = -steer;
      }
      const o = Math.abs(door);
      const e = o * o * (3 - 2 * o);
      for (const d of doors) {
        const k = d.side * door > 0 ? e : 0;
        d.hinge.rotation.set(-0.5 * k, 0, 1.05 * k * d.side);
      }
      skin.envMapIntensity = cap.envMapIntensity = 1 - 0.78 * night;
      skin.emissiveIntensity = 0.75 + 0.9 * night;
      // 晚上車裡只剩螢幕亮
      inner.color.setScalar(1 - 0.74 * night);
      cabin.color.setScalar(1 - 0.74 * night);
      lcd.color.setScalar(1 - 0.25 * night);
      glow.opacity = night * 0.85 * a;
      light.visible = night > 0.05;
    },
    fade(k) {
      a = k;
      for (const m of solid) {
        m.transparent = k < 1;
        m.opacity = k;
      }
      shade.opacity = k;
    },
    dispose() {
      group.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of [maps.map, maps.mr, maps.glow, maps.inner, face, disc, blob, beam, env]) t.dispose();
    },
  };
}
