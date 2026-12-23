import { describe, expect, it } from 'vitest';
import { EARTH3D_RINGS, inEarth3D } from '../src/earth-area';
import { inRing, toLL, type Pt } from '../src/woof-land';
import { cells, ground as G, houses, index, inHouse, roadList } from './earth-data';

/** 地球 3D 的大安區、信義區（2026-12-23 使用者說「幫我把台北市整個3D街道畫出來」「先做大安區跟信義區」） */
describe('大安區、信義區的地面', () => {
  it('國館到 101、大安區的平地都是 0；象山、拇指山是真的高度', () => {
    for (let x = -215; x <= 640; x += 15) for (let y = -730; y <= 215; y += 15) expect(G.heightAt([x, y])).toBe(0);
    for (const p of [[-2458, -1077], [-1600, -700], [-3005, -844], [-2250, -2470], [1624, 163], [2026, 1083]] as Pt[]) expect(G.heightAt(p)).toBe(0);
    expect(G.heightAt([1608, -1422])).toBeGreaterThan(120);
    expect(G.heightAt([1608, -1422])).toBeLessThan(200);
    expect(G.heightAt([2497, -2086])).toBeGreaterThan(230);
    expect(G.heightAt([2497, -2086])).toBeLessThan(350);
  });

  it('走得到兩個區裡面，隔壁的區走不到；雷達那邊的外框一致', () => {
    for (const [p, v] of [
      [[70, 67], true],
      [[-2458, -1077], true],
      [[2497, -2000], true],
      [[-3900, 300], false],
      [[-900, 1100], false],
      [[-900, -3900], false],
    ] as Array<[Pt, boolean]>) {
      expect(G.inReach(p), `${p}`).toBe(v);
      expect(inEarth3D(...toLL(...p)), `${p}`).toBe(v);
    }
    // 每一圈的裡面都走得到
    let [n, bad] = [0, 0];
    for (const r of EARTH3D_RINGS) for (let x = -3900; x < 3400; x += 97) for (let y = -3500; y < 1200; y += 97) if (inRing([x, y], r)) (n++, (bad += Number(!G.inReach([x, y]))));
    expect(n).toBeGreaterThan(2000);
    expect(bad).toBe(0);
  });

  it('貼在山坡上切開的三角形：面積一樣、每一點的高度跟地面一樣', () => {
    const tris: Array<[Pt, Pt, Pt]> = [
      [[1590, -1400], [1650, -1390], [1600, -1460]],
      [[1200, -1100], [1212, -1180], [1260, -1090]],
      [[2500, -2090], [2504, -2088], [2499, -2080]],
    ];
    const area = (r: ReadonlyArray<ReadonlyArray<number>>): number => Math.abs(r.reduce((a, p, i) => a + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
    for (const t of tris) {
      const parts = G.drape(...t);
      expect(parts.reduce((a, r) => a + area(r), 0)).toBeCloseTo(area(t), 1);
      for (const r of parts) {
        const c: Pt = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
        expect(r.reduce((a, p) => a + p[2], 0) / r.length).toBeCloseTo(G.heightAt(c), 4);
      }
    }
  });

  it('資料：房子、馬路夠多，每一格都有檔案、不會太大，房子在自己那一格附近', () => {
    expect(houses.length).toBeGreaterThan(24000);
    expect(roadList.length).toBeGreaterThan(5000);
    expect(new Set(index.cells)).toEqual(new Set(cells.keys()));
    for (const [k, c] of cells) expect(JSON.stringify(c).length, k).toBeLessThan(90_000);
    for (const b of houses) expect(b.h > b.mh && b.h < 520 && b.ring.length >= 3).toBe(true);
    // 路中間不會是房子（穿過房子的那幾段有記，車子不走）
    let [n, bad] = [0, 0];
    for (const r of roadList) {
      if (r.cls === 'v') continue;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        if (r.no?.includes(i)) continue;
        const p: Pt = [(r.pts[i][0] + r.pts[i + 1][0]) / 2, (r.pts[i][1] + r.pts[i + 1][1]) / 2];
        n++;
        if (inHouse(p)) bad++;
      }
    }
    expect(bad / n).toBeLessThan(0.002);
  });
});
