import { describe, expect, it } from 'vitest';
import { badness, poseOn, type TaxiPath } from '../src/taxi-road';
import type { Pt } from '../src/woof-land';
import { ground, inHouse, roads as R } from './earth-data';

/** 地球 3D 在大安區、信義區叫車、自動開（2026-12-23） */
const free = (p: Pt): boolean => !inHouse(p);
const fits = (z: Parameters<typeof badness>[0]): boolean => badness(z, (a) => R.off(a), (a) => inHouse(a)) < 0.5;
/** 看起來亂的、每次一樣的點 */
const spots = (n: number): Pt[] => {
  const out: Pt[] = [];
  const [x0, y0, x1, y1] = ground.box;
  for (let i = 1; out.length < n; i++) {
    const p: Pt = [x0 + ((i * 0.754877) % 1) * (x1 - x0), y0 + ((i * 0.56984) % 1) * (y1 - y0)];
    if (ground.inReach(p) && ground.heightAt(p) === 0 && !inHouse(p)) out.push(p);
  }
  return out;
};
/** 一路都在馬路上（給一點邊）、不會原地急轉 */
function check(path: TaxiPath): { off: number; sharp: number } {
  let [off, sharp, was] = [0, 0, NaN];
  for (let s = 0; s <= path.len; s += 1) {
    const q = poseOn(path, s);
    off = Math.max(off, R.off(q.at));
    if (Number.isFinite(was)) sharp = Math.max(sharp, Math.abs(Math.atan2(Math.sin(q.h - was), Math.cos(q.h - was))));
    was = q.h;
  }
  return { off, sharp };
}

describe('大安區、信義區開車', () => {
  it('平地的路邊大多叫得到車', () => {
    let [n, ok] = [0, 0];
    for (const p of spots(900)) {
      if (!R.canHail(p) || R.off(p) === 0) continue;
      n++;
      const path = R.hail(p, fits);
      if (path) ok++;
    }
    expect(n).toBeGreaterThan(60);
    expect(ok / n).toBeGreaterThan(0.85);
  }, 40000);

  it('從哪裡上車都開得到另一頭，一路都在馬路上', () => {
    const goals: Pt[] = [[416, -208], [-2239, -1080], [2052, 1085], [1100, -1083]];
    let [n, ok, worst, sharp] = [0, 0, 0, 0];
    for (const p of spots(130)) {
      const h = R.canHail(p) ? R.hail(p, fits) : null;
      if (!h) continue;
      const from = poseOn(h, h.len);
      // 每個上車的地方輪流開到兩個地方
      for (const to of [goals[n % 4], goals[(n + 1) % 4]]) {
        const r = R.route(from, to, free, fits);
        n++;
        if (!r) continue;
        ok++;
        if (r === 'here') continue;
        const c = check(r);
        worst = Math.max(worst, c.off);
        sharp = Math.max(sharp, c.sharp);
      }
    }
    expect(n).toBeGreaterThan(50);
    expect(ok / n).toBeGreaterThan(0.93);
    expect(worst).toBeLessThan(1.2);
    // 巷子的轉角很小（一公尺轉不到 50 度）
    expect(sharp).toBeLessThan(0.85);
  }, 40000);
});
