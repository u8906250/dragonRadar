/**
 * 地球 3D 小公園裡的東西（2026-12-24 使用者說「3D 小公園沒有畫出來」）：溜滑梯組、溜滑梯、鞦韆、翹翹板、健身架、涼亭、長椅。
 * 在哪裡照 OpenStreetMap（gen-earth3d-city.py 整理），長什麼樣子、朝哪裡是估的。
 * 這裡只算三角形，earth-city3d.ts 收進那一格的一包裡畫
 */
import type { Pt } from './woof-land';

type V3 = [number, number, number];
export interface Kit {
  /** S 溜滑梯組、L 溜滑梯、W 鞦韆、E 翹翹板、F 健身架、H 涼亭、B 長椅 */
  k: string;
  at: Pt;
  /** 長的那一邊朝哪裡（弧度，從東往北） */
  a: number;
  /** 涼亭的寬、深 */
  w: number;
  d: number;
}
/** 「種類,東,北,方向(,寬,深)」 */
export function readKit(s: string): Kit {
  const [k, ...v] = s.split(',');
  const [x, y, a, w, d] = v.map(Number);
  return { k, at: [x, y], a, w: w || 3.6, d: d || 3.6 };
}
/** 這個東西上的一點（沿著長邊 x、往旁邊 z）在地圖上的哪裡 */
const place = (t: Kit, x: number, z: number): Pt => [t.at[0] + Math.cos(t.a) * x - Math.sin(t.a) * z, t.at[1] + Math.sin(t.a) * x + Math.cos(t.a) * z];

/** 會擋路的柱子：[在哪裡, 半徑] */
export function kitPoles(t: Kit): Array<[Pt, number]> {
  const at = (list: Array<[number, number, number]>): Array<[Pt, number]> => list.map(([x, z, r]) => [place(t, x, z), r]);
  switch (t.k) {
    case 'S':
      return at([[0, 0, 0.95], [1.5, 0, 0.35], [2.3, 0, 0.35]]);
    case 'L':
      return at([[-1.2, 0, 0.4], [-0.3, 0, 0.4], [0.6, 0, 0.35]]);
    case 'W':
      return at([[-1.7, 0, 0.3], [1.7, 0, 0.3]]);
    case 'E':
      return at([[0, 0, 0.3]]);
    case 'F':
      return at([[-0.9, 0, 0.12], [0.9, 0, 0.12]]);
    case 'H':
      return at([[-1, -1, 0.14], [1, -1, 0.14], [-1, 1, 0.14], [1, 1, 0.14]].map(([x, z, r]) => [x * (t.w / 2 - 0.25), z * (t.d / 2 - 0.25), r]));
    default:
      return at([[-0.45, 0, 0.28], [0.45, 0, 0.28]]);
  }
}

const [BLUE, RED, YELLOW, TEAL, WOOD, STEEL, TILE, POST, SEAT] = [0x4f86c6, 0xe0604c, 0xf2c14e, 0x4fae9a, 0xa97c50, 0x8f979c, 0x8a4b3a, 0x7a5a42, 0x3b4046];

/** 畫一個：put 收一個三角形（three.js 的座標、法線、顏色），y 是那裡的地面 */
export function drawKit(put: (a: V3, b: V3, c: V3, n: V3, hex: number) => void, t: Kit, y: number): void {
  const world = ([x, h, z]: V3): V3 => {
    const p = place(t, x, z);
    return [p[0], y + h, -p[1]];
  };
  /** 一個面（三或四個點），法線朝外（離 mid 遠的那一邊） */
  const face = (pts: V3[], mid: V3, hex: number): void => {
    const q = pts.map(world);
    const m = world(mid);
    const [u, v] = [1, 2].map((i): V3 => [q[i][0] - q[0][0], q[i][1] - q[0][1], q[i][2] - q[0][2]]);
    let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const L = Math.hypot(...n);
    if (L < 1e-9) return;
    const out = n[0] * (q[0][0] - m[0]) + n[1] * (q[0][1] - m[1]) + n[2] * (q[0][2] - m[2]) >= 0;
    n = n.map((c) => ((out ? 1 : -1) * c) / L) as V3;
    if (!out) q.reverse();
    for (let i = 1; i + 1 < q.length; i++) put(q[0], q[i], q[i + 1], n, hex);
  };
  /** 八個角的一塊：下面四個、上面四個（同樣的順序繞一圈） */
  const solid = (c: V3[], hex: number): void => {
    const mid = [0, 1, 2].map((k) => c.reduce((s, p) => s + p[k], 0) / 8) as V3;
    for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) face(f.map((i) => c[i]), mid, hex);
  };
  const box = (x0: number, x1: number, h0: number, h1: number, z0: number, z1: number, hex: number): void =>
    solid([[x0, h0, z0], [x1, h0, z0], [x1, h0, z1], [x0, h0, z1], [x0, h1, z0], [x1, h1, z0], [x1, h1, z1], [x0, h1, z1]], hex);
  /** 斜的一片（在 x 方向上下坡）：頭尾的高度、厚度、左右 */
  const ramp = (x0: number, h0: number, x1: number, h1: number, thick: number, z0: number, z1: number, hex: number): void =>
    solid([[x0, h0 - thick, z0], [x1, h1 - thick, z0], [x1, h1 - thick, z1], [x0, h0 - thick, z1], [x0, h0, z0], [x1, h1, z0], [x1, h1, z1], [x0, h0, z1]], hex);
  /** 一根桿子（往旁邊斜的：A 字架） */
  const leg = (x: number, h0: number, z0: number, h1: number, z1: number, hex: number, r = 0.05): void =>
    solid([[x - r, h0, z0 - r], [x + r, h0, z0 - r], [x + r, h0, z0 + r], [x - r, h0, z0 + r], [x - r, h1, z1 - r], [x + r, h1, z1 - r], [x + r, h1, z1 + r], [x - r, h1, z1 + r]], hex);
  /** 四面斜的屋頂 */
  const roof = (w: number, d: number, h0: number, h1: number, hex: number): void => {
    const ring: V3[] = [[-w, h0, -d], [w, h0, -d], [w, h0, d], [-w, h0, d]];
    const mid: V3 = [0, h0, 0];
    ring.forEach((p, i) => face([p, ring[(i + 1) % 4], [0, h1, 0]], mid, hex));
    face(ring, [0, h1, 0], hex);
  };
  const slide = (x0: number, h: number, x1: number): void => {
    ramp(x0, h, x1, 0.22, 0.06, -0.27, 0.27, YELLOW);
    box(x1, x1 + 0.4, 0.16, 0.22, -0.27, 0.27, YELLOW);
    for (const z of [-0.31, 0.27]) ramp(x0, h + 0.16, x1, 0.38, 0.22, z, z + 0.04, RED);
  };

  if (t.k === 'S') {
    for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) box(x - 0.06, x + 0.06, 0, 2.35, z - 0.06, z + 0.06, BLUE);
    box(-0.76, 0.76, 1.12, 1.22, -0.76, 0.76, TEAL);
    for (const z of [-0.72, 0.68]) box(-0.7, 0.7, 1.5, 1.8, z, z + 0.04, YELLOW);
    roof(1, 1, 2.35, 3.05, RED);
    slide(0.72, 1.2, 2.7);
    // 另一邊的梯子
    for (const z of [-0.3, 0.3]) ramp(-1.25, 0.1, -0.72, 1.3, 0.1, z - 0.03, z + 0.03, BLUE);
    for (let i = 1; i <= 4; i++) box(-1.25 + i * 0.11 - 0.03, -1.25 + i * 0.11 + 0.03, i * 0.25, i * 0.25 + 0.05, -0.3, 0.3, STEEL);
  } else if (t.k === 'L') {
    for (const z of [-0.3, 0.3]) ramp(-1.75, 0.1, -1.2, 1.5, 0.1, z - 0.03, z + 0.03, BLUE);
    for (let i = 1; i <= 4; i++) box(-1.75 + i * 0.11 - 0.03, -1.75 + i * 0.11 + 0.03, i * 0.26, i * 0.26 + 0.05, -0.3, 0.3, STEEL);
    box(-1.2, -0.75, 1.34, 1.42, -0.32, 0.32, TEAL);
    for (const z of [-0.3, 0.3]) box(-0.85, -0.77, 0, 1.34, z - 0.04, z + 0.04, BLUE);
    slide(-0.75, 1.4, 1.2);
  } else if (t.k === 'W') {
    for (const x of [-1.7, 1.7]) for (const z of [-0.8, 0.8]) leg(x, 0, z, 2.25, 0, BLUE, 0.05);
    box(-1.78, 1.78, 2.22, 2.32, -0.05, 0.05, RED);
    for (const x of [-0.75, 0.75]) {
      for (const s of [-0.22, 0.22]) box(x + s - 0.012, x + s + 0.012, 0.5, 2.22, -0.012, 0.012, STEEL);
      box(x - 0.26, x + 0.26, 0.45, 0.5, -0.12, 0.12, SEAT);
    }
  } else if (t.k === 'E') {
    box(-0.12, 0.12, 0, 0.5, -0.16, 0.16, BLUE);
    ramp(-1.4, 0.32, 1.4, 0.78, 0.07, -0.13, 0.13, YELLOW);
    for (const [x, h] of [[-1.05, 0.38], [1.05, 0.72]]) {
      box(x - 0.025, x + 0.025, h, h + 0.3, -0.025, 0.025, RED);
      box(x - 0.025, x + 0.025, h + 0.27, h + 0.32, -0.2, 0.2, RED);
    }
  } else if (t.k === 'F') {
    for (const x of [-0.9, 0.9]) box(x - 0.05, x + 0.05, 0, 2.2, -0.05, 0.05, TEAL);
    box(-0.9, 0.9, 2.1, 2.16, -0.03, 0.03, STEEL);
    box(-0.9, 0.9, 1.2, 1.25, -0.025, 0.025, STEEL);
  } else if (t.k === 'H') {
    const [w, d] = [t.w / 2 - 0.25, t.d / 2 - 0.25];
    for (const x of [-w, w]) for (const z of [-d, d]) box(x - 0.09, x + 0.09, 0, 2.5, z - 0.09, z + 0.09, POST);
    for (const z of [-d, d]) box(-w, w, 2.36, 2.52, z - 0.06, z + 0.06, POST);
    roof(t.w / 2 + 0.35, t.d / 2 + 0.35, 2.5, 2.5 + Math.min(1.5, Math.min(t.w, t.d) * 0.32), TILE);
    box(-w + 0.2, w - 0.2, 0.38, 0.45, -d, -d + 0.4, WOOD);
    for (const x of [-w + 0.4, w - 0.4]) box(x - 0.05, x + 0.05, 0, 0.38, -d + 0.05, -d + 0.35, POST);
  } else {
    box(-0.8, 0.8, 0.4, 0.46, -0.22, 0.22, WOOD);
    for (const h of [0.6, 0.76]) box(-0.8, 0.8, h, h + 0.1, 0.2, 0.25, WOOD);
    for (const x of [-0.65, 0.65]) {
      box(x - 0.03, x + 0.03, 0, 0.4, -0.2, 0.2, SEAT);
      box(x - 0.03, x + 0.03, 0.4, 0.86, 0.22, 0.27, SEAT);
    }
  }
}
