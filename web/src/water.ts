/**
 * 3D 裡的水往哪裡流（不碰畫面，測得到；2026-12-17 使用者說水可以讓它流動嗎、先做 3D 裡面的）。畫面上的樣子在 water3d.ts。
 * 長長的水是小溪，順著彎彎的河道流；陡的面往下掉（瀑布）；其他的（池塘、水滴）在原地輕輕晃
 */
import { place, type Piece, type V3 } from './woof-build';
import type { Pt } from './woof-land';

/** 長是寬的幾倍以上才算小溪 */
export const STREAM_RATIO = 3;
/** 多斜算往下掉（法線離正上方的正弦）、整個多高以上才算（公尺） */
const FALL_SIN = 0.5;
const FALL_H = 0.6;

/** 一點在水流的哪裡：往下游多遠、離中間多遠（往右是正的）、水面一半多寬（公尺） */
export interface FlowAt {
  s: number;
  side: number;
  half: number;
}
export interface Stream {
  at(p: Pt): FlowAt;
  length: number;
  width: number;
}

/** 沿著中間的線流（每一點一半多寬） */
function along(mid: Pt[], half: number[]): Stream {
  const cum = [0];
  for (let i = 1; i < mid.length; i++) cum.push(cum[i - 1] + Math.hypot(mid[i][0] - mid[i - 1][0], mid[i][1] - mid[i - 1][1]));
  const length = cum[cum.length - 1];
  return {
    length,
    width: (2 * half.reduce((a, b) => a + b, 0)) / half.length,
    at([x, y]) {
      let best = Infinity;
      let out: FlowAt = { s: 0, side: 0, half: half[0] };
      for (let i = 1; i < mid.length; i++) {
        const [a, b] = [mid[i - 1], mid[i]];
        const l = cum[i] - cum[i - 1];
        if (l < 1e-6) continue;
        const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        const t = (x - a[0]) * ux + (y - a[1]) * uy;
        const k = Math.max(0, Math.min(l, t));
        const d = Math.hypot(x - a[0] - ux * k, y - a[1] - uy * k);
        if (d >= best - 1e-9) continue;
        best = d;
        // 頭尾再過去的照直線接下去
        const go = i === 1 && t < 0 ? t : i === mid.length - 1 && t > l ? t : k;
        out = { s: cum[i - 1] + go, side: (x - a[0]) * uy - (y - a[1]) * ux, half: half[i - 1] + (half[i] - half[i - 1]) * (k / l) };
      }
      return out;
    },
  };
}
/** 一圈的水面：夠長就是小溪（從一圈的第一點那一頭流到另一頭），不然是 null（池塘） */
export function streamOf(ring: Pt[]): Stream | null {
  const n = ring.length;
  // 面積、重心、往哪個方向長
  let [area, cx, cy, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % n]];
    const k = a[0] * b[1] - b[0] * a[1];
    area += k / 2;
    cx += ((a[0] + b[0]) * k) / 6;
    cy += ((a[1] + b[1]) * k) / 6;
    xx += ((a[0] * a[0] + a[0] * b[0] + b[0] * b[0]) * k) / 12;
    yy += ((a[1] * a[1] + a[1] * b[1] + b[1] * b[1]) * k) / 12;
    xy += ((a[0] * b[1] + 2 * a[0] * a[1] + 2 * b[0] * b[1] + b[0] * a[1]) * k) / 24;
  }
  if (Math.abs(area) < 1e-4) return null;
  [cx, cy] = [cx / area, cy / area];
  const turn = 0.5 * Math.atan2(2 * (xy / area - cx * cy), xx / area - cx * cx - (yy / area - cy * cy));
  let [ux, uy] = [Math.cos(turn), Math.sin(turn)];
  if ((ring[0][0] - cx) * ux + (ring[0][1] - cy) * uy > 0) [ux, uy] = [-ux, -uy];
  const local = ring.map(([x, y]): Pt => [(x - cx) * ux + (y - cy) * uy, (x - cx) * uy - (y - cy) * ux]);
  const [lo, hi] = [Math.min(...local.map((p) => p[0])), Math.max(...local.map((p) => p[0]))];
  const long = hi - lo;
  if (long < (STREAM_RATIO * Math.abs(area)) / long) return null;
  // 一段一段切開，找每一段的中間和寬度（切到好幾塊的用最寬的）
  const N = Math.max(8, Math.min(60, Math.ceil(long / 0.5)));
  const cut: Array<[number, number]> = [];
  for (let k = 0; k <= N; k++) {
    const t = lo + long * (0.01 + (0.98 * k) / N);
    const hits: number[] = [];
    for (let i = 0; i < n; i++) {
      const [a, b] = [local[i], local[(i + 1) % n]];
      if (a[0] > t !== b[0] > t) hits.push(a[1] + ((t - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
    }
    hits.sort((a, b) => a - b);
    let best: [number, number] = cut[k - 1] ?? [0, 0.1];
    let wide = 0;
    for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > wide) [wide, best] = [hits[i + 1] - hits[i], [(hits[i] + hits[i + 1]) / 2, (hits[i + 1] - hits[i]) / 2]];
    cut.push(best);
  }
  const soft = (c: 0 | 1, k: number): number => (cut[Math.max(0, k - 1)][c] + 2 * cut[k][c] + cut[Math.min(N, k + 1)][c]) / 4;
  const mid = cut.map((_, k): Pt => {
    const [t, r] = [lo + long * (0.01 + (0.98 * k) / N), soft(0, k)];
    return [cx + t * ux + r * uy, cy + t * uy - r * ux];
  });
  return along(mid, cut.map((_, k) => soft(1, k)));
}

/** 水怎麼動：0 在原地晃、1 小溪、2 往下掉（half 是離底下多高） */
export type Flow = [s: number, side: number, half: number, kind: 0 | 1 | 2];
/**
 * 一個水的零件：每一點（零件自己的座標 [右, 前, 上]、法線）的水怎麼動。有斜的往低的那一頭流；
 * split 是三角形要切多細（公尺；0 不用切）
 */
export function flowOf(p: Piece): { at(v: V3, n: V3): Flow; split: number } {
  const [w, d, h] = p.size;
  const still: Flow = [0, 0, 0, 0];
  if (p.s === 'tube') {
    // 管子、水柱：從第一點流到最後一點（最後比較高的反過來）
    const path = place(p, p.pts[p.pts.length - 1] as V3)[2] > place(p, p.pts[0] as V3)[2] + 0.3 ? [...p.pts].reverse() : p.pts;
    const heights = path.map((q) => place(p, q as V3)[2]);
    const foot = Math.min(...heights);
    const falls = Math.max(...heights) - foot >= FALL_H;
    return {
      split: 0,
      at(v) {
        let [best, s, side, gone] = [Infinity, 0, 0, 0];
        for (let i = 1; i < path.length; i++) {
          const [a, b] = [path[i - 1], path[i]];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1e-6;
          const u = [0, 1, 2].map((c) => (b[c] - a[c]) / l);
          const t = Math.max(0, Math.min(l, u[0] * (v[0] - a[0]) + u[1] * (v[1] - a[1]) + u[2] * (v[2] - a[2])));
          const off = [0, 1, 2].map((c) => v[c] - a[c] - u[c] * t);
          const dd = Math.hypot(off[0], off[1], off[2]);
          if (dd < best) [best, s, side] = [dd, gone + t, off[0] * u[1] - off[1] * u[0] + off[2]];
          gone += l;
        }
        return falls ? [s, side, place(p, v)[2] - foot, 2] : [s, side, 1e3, 1];
      },
    };
  }
  if (p.s !== 'box' && p.s !== 'prism' && p.s !== 'cyl') return { split: 0, at: () => still };
  const ring: Pt[] = p.s === 'prism' ? p.pts.map(([x, y]): Pt => [x, y]) : [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  let stream = p.s === 'cyl' ? null : streamOf(ring);
  const z = (v: V3): number => place(p, v)[2];
  if (stream) {
    // 斜的：往低的那一頭流
    const ends = [ring[0], ring[0]];
    for (const q of ring) {
      if (stream.at(q).s < stream.at(ends[0]).s) ends[0] = q;
      if (stream.at(q).s > stream.at(ends[1]).s) ends[1] = q;
    }
    if (z([...ends[1], h]) > z([...ends[0], h]) + 0.05 * stream.length) {
      const s = stream;
      stream = { ...s, at: (q) => ({ ...s.at(q), s: -s.at(q).s }) };
    }
  }
  const zs = ring.flatMap((q) => [z([...q, 0]), z([...q, h])]);
  const [low, high] = [Math.min(...zs), Math.max(...zs)];
  return {
    split: stream ? Math.max(0.35, Math.sqrt((stream.length * stream.width) / 500)) : 0,
    at(v, n) {
      const o = place(p, v);
      const nn = place(p, [v[0] + n[0], v[1] + n[1], v[2] + n[2]]);
      const [nx, ny, nz] = [nn[0] - o[0], nn[1] - o[1], nn[2] - o[2]];
      const steep = Math.hypot(nx, ny);
      if (steep > FALL_SIN && high - low >= FALL_H) return [(high - o[2]) / steep, (o[0] * ny - o[1] * nx) / steep, o[2] - low, 2];
      if (!stream || nz < 0.3) return still;
      const f = stream.at([v[0], v[1]]);
      return [f.s, f.side, f.half, 1];
    },
  };
}
