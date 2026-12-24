import { describe, expect, it } from 'vitest';
import { drawKit, kitPoles, readKit } from '../src/park-kit3d';
import { decodeQ, inRing, segDist, type Pt } from '../src/woof-land';
import { cells, index, inHouse, roadList } from './earth-data';

/** 地球 3D 的小公園（2026-12-24 使用者說「3D 小公園沒有畫出來」） */
const greens = [...cells.values()].flatMap((c) => (c.g ? c.g.split(';') : []).map((s) => ({ k: s.slice(0, s.indexOf(':')), rings: s.slice(s.indexOf(':') + 1).split('/').map((r) => decodeQ(r, index.q)) })));
const kits = [...cells.values()].flatMap((c) => (c.y ? c.y.split(';').map(readKit) : []));
const trees = [...cells.values()].flatMap((c) => (c.t ? c.t.split(';').map((s) => s.split(',').map(Number)) : []));
const segs = roadList.filter((r) => r.cls !== 'v').flatMap((r) => r.pts.slice(1).map((b, i): [Pt, Pt, number] => [r.pts[i], b, r.w / 2]));
const onRoad = (p: Pt, m = 0): boolean => segs.some(([a, b, hw]) => Math.abs(a[0] - p[0]) < 400 && Math.abs(a[1] - p[1]) < 400 && segDist(p, a, b) < hw + m);

describe('地球 3D 的小公園', () => {
  it('以前沒畫的小公園都有草地、有樹', () => {
    // 通化、光信、延吉、正和、中興、景新公園
    for (const c of [[-514, -795], [-378, -421], [-371, 360], [-32, -371], [-34, -569], [279, -979]] as Pt[]) {
      const near = greens.filter((g) => g.k === 'g' && g.rings[0].some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 45));
      expect(near.length, `${c} 草地`).toBeGreaterThan(0);
      expect(trees.filter((t) => Math.hypot(t[0] - c[0], t[1] - c[1]) < 40).length, `${c} 樹`).toBeGreaterThan(2);
    }
  });

  it('遊具、涼亭、長椅夠多，不在馬路上、不在房子裡，彼此不疊在一起', () => {
    for (const k of ['S', 'W', 'H', 'B', 'F']) expect(kits.filter((t) => t.k === k).length, k).toBeGreaterThan(10);
    expect(greens.filter((g) => g.k === 'p').length).toBeGreaterThan(50);
    for (const t of kits) {
      expect([...t.at, t.a, t.w, t.d].every(Number.isFinite), JSON.stringify(t)).toBe(true);
      expect(onRoad(t.at), JSON.stringify(t)).toBe(false);
      expect(inHouse(t.at), JSON.stringify(t)).toBe(false);
      expect(kits.every((o) => o === t || Math.hypot(o.at[0] - t.at[0], o.at[1] - t.at[1]) > 0.8), JSON.stringify(t)).toBe(true);
    }
    // 會擋路的柱子也不能站到馬路上
    const bad = kits.flatMap((t) => kitPoles(t).filter(([p, r]) => onRoad(p, r)));
    expect(bad).toEqual([]);
  });

  it('樹不種在馬路上、遊戲場的軟墊上', () => {
    const mats = greens.filter((g) => g.k === 'p').map((g) => g.rings[0]);
    let bad = 0;
    for (const m of mats) for (const t of trees) if (Math.abs(t[0] - m[0][0]) < 60 && Math.abs(t[1] - m[0][1]) < 60 && inRing([t[0], t[1]], m)) bad++;
    expect(bad / trees.length).toBeLessThan(0.002);
  });

  it('每一種畫出來的都在地上、不會太大，面朝外', () => {
    for (const k of ['S', 'L', 'W', 'E', 'F', 'H', 'B']) {
      let [n, lo, hi, far] = [0, 9, 0, 0];
      drawKit(
        (a, b, c, nn) => {
          n++;
          for (const p of [a, b, c]) [lo, hi, far] = [Math.min(lo, p[1]), Math.max(hi, p[1]), Math.max(far, Math.hypot(p[0] - 10, p[2] + 20))];
          // 三角形的正面跟法線同一邊（不然會看不到）
          const [u, v] = [b, c].map((q) => q.map((x, i) => x - a[i]));
          const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          expect(cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2], k).toBeGreaterThan(0);
          expect(Math.hypot(...nn)).toBeCloseTo(1, 4);
        },
        readKit(`${k},10,20,0.7`),
        5,
      );
      expect(n, k).toBeGreaterThan(20);
      expect(n, k).toBeLessThan(400);
      expect(lo, k).toBeGreaterThanOrEqual(4.99);
      expect(hi, k).toBeLessThan(5 + 4.2);
      expect(far, k).toBeLessThan(3.6);
    }
  });
});
