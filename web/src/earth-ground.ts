/**
 * 地球 3D 街道的地面（2026-12-23 使用者說「先做大安區跟信義區」，12-28 加中山區；純函式，不用 three.js）：
 * 走得到哪裡（大安、信義、中山三個區）、多高（平地是 0，象山、拇指山、劍潭山這些真的山坡才有高度）。資料是 earth3d/index.json（gen-earth3d-city.py）。
 * 高度是 20 公尺一格的方格，每一格沿著西南—東北的對角線分成兩個三角形；畫出來的山坡就是這些三角形，
 * 所以 heightAt 跟畫面上的完全一樣，貼在山坡上的馬路切成一樣的三角形就不會穿出來（drape）。
 * 座標是公尺 [東, 北]，跟國館同一個原點
 */
import { decodeQ, type Box, type Pt } from './woof-land';

/** earth3d/index.json 裡這裡用到的 */
export interface EarthGroundData {
  q: number;
  box: Box;
  mask: number;
  /** 走得到的範圍：一格 mask 公尺、一個位元 */
  walk: string;
  /** 這幾個區的外框 */
  ring: string;
  tStep: number;
  /** 高度（分米，Uint16 小端） */
  terrain: string;
  /** 每一格山坡是什麼：w 樹林、g 草地、. 鋪面，空的是平地 */
  cover: string;
}
const bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class EarthGround {
  readonly box: Box;
  readonly step: number;
  /** 高度有幾個點（東西、南北）：格子少一 */
  readonly nx: number;
  readonly ny: number;
  /** 這幾個區的外框 */
  readonly rings: Pt[][];
  private readonly h: Uint16Array;
  private readonly cov: string;
  private readonly bits: Uint8Array;
  private readonly mask: number;
  private readonly mx: number;
  private readonly my: number;
  constructor(D: EarthGroundData) {
    this.box = D.box;
    this.step = D.tStep;
    const [w, h] = [D.box[2] - D.box[0], D.box[3] - D.box[1]];
    [this.nx, this.ny] = [w / D.tStep + 1, h / D.tStep + 1];
    [this.mask, this.mx, this.my] = [D.mask, w / D.mask, h / D.mask];
    this.bits = bytes(D.walk);
    const t = bytes(D.terrain);
    this.h = new Uint16Array(this.nx * this.ny);
    for (let i = 0; i < this.h.length; i++) this.h[i] = t[i * 2] | (t[i * 2 + 1] << 8);
    this.cov = D.cover;
    this.rings = D.ring.split('/').map((s) => decodeQ(s, D.q));
  }
  /** 走得到的範圍裡 */
  inReach(p: Pt): boolean {
    const [i, j] = [Math.floor((p[0] - this.box[0]) / this.mask), Math.floor((p[1] - this.box[1]) / this.mask)];
    if (!(i >= 0 && j >= 0 && i < this.mx && j < this.my)) return false;
    const k = j * this.mx + i;
    return (this.bits[k >> 3] & (1 << (k & 7))) !== 0;
  }
  /** 第 i 行、第 j 列那個點多高（公尺；超出範圍照邊上的） */
  node(i: number, j: number): number {
    return this.h[Math.max(0, Math.min(this.ny - 1, j)) * this.nx + Math.max(0, Math.min(this.nx - 1, i))] / 10;
  }
  /** 那一格是什麼（w、g、.，平地是空白） */
  coverAt(i: number, j: number): string {
    return i >= 0 && j >= 0 && i < this.nx - 1 && j < this.ny - 1 ? this.cov[j * (this.nx - 1) + i] : ' ';
  }
  /** p 在哪一格 */
  quad(p: Pt): [number, number] {
    return [Math.floor((p[0] - this.box[0]) / this.step), Math.floor((p[1] - this.box[1]) / this.step)];
  }
  heightAt(p: Pt): number {
    const [x, y] = [(p[0] - this.box[0]) / this.step, (p[1] - this.box[1]) / this.step];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    if (!(i >= 0 && j >= 0 && i < this.nx - 1 && j < this.ny - 1)) return 0;
    if (this.cov[j * (this.nx - 1) + i] === ' ') return 0;
    return this.inQuad(i, j, x - i, y - j);
  }
  private inQuad(i: number, j: number, fx: number, fy: number): number {
    const [a, b, c, d] = [this.node(i, j), this.node(i + 1, j), this.node(i, j + 1), this.node(i + 1, j + 1)];
    return fx >= fy ? a + fx * (b - a) + fy * (d - b) : a + fy * (c - a) + fx * (d - c);
  }
  /** 這個方框裡有山坡嗎 */
  hilly(b: Box): boolean {
    const [i0, j0] = this.quad([b[0], b[1]]);
    const [i1, j1] = this.quad([b[2], b[3]]);
    for (let j = Math.max(0, j0); j <= Math.min(this.ny - 2, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(this.nx - 2, i1); i++) if (this.cov[j * (this.nx - 1) + i] !== ' ') return true;
    return false;
  }
  /**
   * 一個三角形貼在地面上：沿著山坡的三角形切開，每一小塊（凸的，逆時針）都在同一個平面上，回傳一塊塊的點和高度。
   * 平地那幾格也切出來（高度 0），跟旁邊接得起來
   */
  drape(a: Pt, b: Pt, c: Pt): Array<Array<[number, number, number]>> {
    const out: Array<Array<[number, number, number]>> = [];
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [b, c] = [c, b];
    const S = this.step;
    const g = (p: Pt): Pt => [(p[0] - this.box[0]) / S, (p[1] - this.box[1]) / S];
    const tri = [g(a), g(b), g(c)];
    const xs = tri.map((p) => p[0]);
    const ys = tri.map((p) => p[1]);
    for (let j = Math.floor(Math.min(...ys)); j <= Math.floor(Math.max(...ys)); j++)
      for (let i = Math.floor(Math.min(...xs)); i <= Math.floor(Math.max(...xs)); i++) {
        // 切在這一格裡
        let cell = cut(tri, (p) => p[0] - i);
        cell = cut(cell, (p) => i + 1 - p[0]);
        cell = cut(cell, (p) => p[1] - j);
        cell = cut(cell, (p) => j + 1 - p[1]);
        if (cell.length < 3) continue;
        const inside = i >= 0 && j >= 0 && i < this.nx - 1 && j < this.ny - 1 && this.cov[j * (this.nx - 1) + i] !== ' ';
        for (const s of inside ? [1, -1] : [0]) {
          const half = s ? cut(cell, (p) => s * (p[0] - i - (p[1] - j))) : cell;
          if (half.length < 3) continue;
          out.push(half.map((p) => [this.box[0] + p[0] * S, this.box[1] + p[1] * S, inside ? this.inQuad(i, j, p[0] - i, p[1] - j) : 0]));
        }
      }
    return out;
  }
}
/** 凸多邊形切掉 side < 0 的那一半 */
function cut(r: Pt[], side: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < r.length; i++) {
    const [a, b] = [r[(i + r.length - 1) % r.length], r[i]];
    const [sa, sb] = [side(a), side(b)];
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (sb >= 0) out.push(b);
  }
  return out;
}
