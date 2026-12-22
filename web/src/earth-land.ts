/**
 * 地球 3D 國館外面那一塊（信義區，web/public/earth3d/xinyi.json，gen-earth3d.py 從 OpenStreetMap 整理的）的土地（純函式，不用 three.js）：
 * 這一點是房子、馬路、水、綠地還是空地（人行道、廣場），附近有哪些房子、行道樹。
 * 2026-12-22 使用者說在 3D 裡放小幫手解決市政問題：worker 檢查提案蓋不蓋得下、給小幫手看的土地說明（woofbuilds.ts）用這個。
 * 地面是平的（高度都是 0）；擋路的房子跟 earth-city3d.ts 一樣（離地 PASS_H 以上的不算，市議會的圓筒只算裡面的大廳）。
 * 座標是公尺 [東, 北]（原點跟 woof-land.ts 的 WOOF_O 一樣）
 */
import { boxOf, decodeQ, Grid, inBox, inRing, LandView, ringDist, segDist, type Box, type LandKind, type Pt } from './woof-land';

/** xinyi.json 裡這裡用到的 */
export interface EarthLandData {
  q: number;
  walk: Box;
  b: string;
  r: string;
  w: string;
  g: string;
  t: string;
}
/** 離地多高以上的房子人走得過去（跟 earth-city3d.ts 一樣） */
const PASS_H = 2.2;
const NEAR_M = 5;
interface Area {
  rings: Pt[][];
  box: Box;
}
interface Bld extends Area {
  c: Pt;
  h: number;
}
const grow = (b: Box, m: number): Box => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const inArea = (a: Area, p: Pt): boolean => inBox(p, a.box) && inRing(p, a.rings[0]) && !a.rings.slice(1).some((h) => inRing(p, h));
const mid = (r: Pt[]): Pt => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];

export class EarthLand extends LandView {
  /** 走得到的那一塊（國館到 101） */
  readonly walk: Box;
  private readonly bs: Bld[] = [];
  private readonly bGrid = new Grid<Bld>(20);
  private readonly rGrid = new Grid<{ a: Pt; b: Pt; hw: number }>(20);
  private readonly wGrid = new Grid<Area>(50);
  private readonly gGrid = new Grid<Area>(50);
  private readonly trees: Array<{ at: Pt; r: number; h: number }> = [];
  private readonly parkBox: Box;
  constructor(
    D: EarthLandData,
    /** 國館的外框（公尺） */
    private readonly park: Pt[],
  ) {
    super();
    this.walk = D.walk;
    this.parkBox = boxOf(park);
    const dec = (s: string): Pt[] => decodeQ(s, D.q);
    const list = (s: string): string[] => (s ? s.split(';') : []);
    const rings = (s: string): Pt[][] =>
      s
        .split('/')
        .map(dec)
        .filter((r) => r.length >= 3);
    for (const s of list(D.b)) {
      const i = s.indexOf(':');
      const [h, mh, style] = s.slice(0, i).split(',');
      let rs = rings(s.slice(i + 1));
      if (!rs.length) continue;
      const c = mid(rs[0]);
      // 市議會的圓筒底下是柱子和大廳：擋的只有裡面（往裡縮 3 公尺）
      if (style === 'D') rs = [rs[0].map(([x, y]): Pt => [c[0] + (x - c[0]) * shrink(rs[0], c), c[1] + (y - c[1]) * shrink(rs[0], c)])];
      else if (Number(mh) >= PASS_H) continue;
      const b: Bld = { rings: rs, box: boxOf(rs[0]), c, h: Number(h) };
      this.bs.push(b);
      this.bGrid.add(grow(b.box, NEAR_M), b);
    }
    for (const s of list(D.r)) {
      const i = s.indexOf(':');
      const hw = Number(s.slice(0, i).split(',')[1]) / 2 || 3;
      const pts = dec(s.slice(i + 1));
      for (let k = 1; k < pts.length; k++) this.rGrid.add(grow(boxOf([pts[k - 1], pts[k]]), hw + NEAR_M), { a: pts[k - 1], b: pts[k], hw });
    }
    for (const [str, grid] of [
      [D.w, this.wGrid],
      [D.g, this.gGrid],
    ] as const)
      for (const one of list(str)) {
        const rs = rings(one);
        if (rs.length) grid.add(grow(boxOf(rs[0]), NEAR_M), { rings: rs, box: boxOf(rs[0]) });
      }
    for (const s of list(D.t)) {
      const [x, y, r, h] = s.split(',').map(Number);
      this.trees.push({ at: [x, y], r, h });
    }
  }
  inPark(p: Pt): boolean {
    return inBox(p, this.parkBox) && inRing(p, this.park);
  }
  /** 離國館的外框多遠（公尺，裡面是 0） */
  parkDist(p: Pt): number {
    return ringDist(p, this.park);
  }
  /** 地面都是平的 */
  heightAt(): number {
    return 0;
  }
  /** 這一點是什麼：國館、走得到的範圍外面（unknown）、房子、水、馬路、綠地、空地（人行道、廣場）；m：離多近也算碰到（最多 NEAR_M） */
  kindAt(p: Pt, m = 0): LandKind {
    if (this.inPark(p) || (m > 0 && this.parkDist(p) < m)) return 'park';
    if (!inBox(p, this.walk)) return 'unknown';
    if (this.bGrid.at(p).some((b) => inArea(b, p) || (m > 0 && inBox(p, b.box, m) && ringDist(p, b.rings[0]) <= m))) return 'building';
    if (this.wGrid.at(p).some((a) => inArea(a, p))) return 'water';
    if (this.rGrid.at(p).some((r) => segDist(p, r.a, r.b) < r.hw + m)) return 'road';
    return this.gGrid.at(p).some((a) => inArea(a, p)) ? 'green' : 'open';
  }
  /** 附近的房子（中心離 c 往東、往北幾公尺，東西寬、南北長，高），近的在前 */
  buildingsNear(c: Pt, r: number): Array<{ e: number; n: number; w: number; l: number; h: number }> {
    return this.bs
      .map((b) => ({ b, d: ringDist(c, b.rings[0]) }))
      .filter((x) => x.d <= r)
      .sort((x, y) => x.d - y.d)
      .map(({ b }) => ({ e: Math.round(b.c[0] - c[0]), n: Math.round(b.c[1] - c[1]), w: Math.round(b.box[2] - b.box[0]), l: Math.round(b.box[3] - b.box[1]), h: Math.round(b.h) }));
  }
  /** 附近的行道樹（離 c 往東、往北幾公尺，樹冠半徑、高），近的在前 */
  treesNear(c: Pt, r: number): Array<{ e: number; n: number; r: number; h: number }> {
    return this.trees
      .map((t) => ({ t, d: Math.hypot(t.at[0] - c[0], t.at[1] - c[1]) }))
      .filter((x) => x.d <= r)
      .sort((x, y) => x.d - y.d)
      .map(({ t }) => ({ e: Math.round(t.at[0] - c[0]), n: Math.round(t.at[1] - c[1]), r: Math.round(t.r * 10) / 10, h: Math.round(t.h) }));
  }
}
/** 往裡縮 3 公尺是原本的幾倍（照外框到中心的平均距離） */
function shrink(r: Pt[], c: Pt): number {
  const avg = r.reduce((a, p) => a + Math.hypot(p[0] - c[0], p[1] - c[1]), 0) / r.length;
  return Math.max(0.2, (avg - 3) / avg);
}
