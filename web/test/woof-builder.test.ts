import { describe, expect, it } from 'vitest';
import type { Pt } from '../src/woof-land';
import { CIVIC_NEAR_M, civicNear, shotsOf } from '../src/woof-builder3d';

const hut = { c: [100, 50] as Pt, base: 2, far: 3, hi: 4, heading: 90 };
const flat = (): number => 2;
describe('拍作品給建造小幫手看', () => {
  it('五張：前面、上面、後面、近看、晚上；都對著作品中間', () => {
    const s = shotsOf(hut, flat, () => true);
    expect(s).toHaveLength(5);
    expect(s.map((x) => x.hour)).toEqual([10, 10, 10, 10, 21]);
    for (const x of s) {
      expect(x.to).toEqual([100, 50, 4]);
      // 離得夠遠，整個作品看得到；不低於眼睛的高度
      expect(Math.hypot(x.from[0] - 100, x.from[1] - 50, x.from[2] - 4)).toBeGreaterThan(2.7);
      expect(x.from[2]).toBeGreaterThanOrEqual(3.6);
    }
    // 面向東：前面那張在東邊，後面那張在西邊
    expect(s[0].from[0]).toBeGreaterThan(100);
    expect(s[2].from[0]).toBeLessThan(100);
  });
  it('有生物的：一樣五張，有牠站著的、晚上睡著的', () => {
    const s = shotsOf({ ...hut, beast: { c: [101, 50], z: 2, r: 1, hi: 1.4, heading: 90 } }, flat, () => true);
    expect(s).toHaveLength(5);
    expect(s.filter((x) => x.asleep).map((x) => x.hour)).toEqual([23]);
    expect(s.filter((x) => x.to[0] === 101).length).toBe(3);
  });
  it('被房子擋住的換旁邊的角度，都擋住就照原本的', () => {
    const open = shotsOf(hut, flat, () => true)[0].from;
    const moved = shotsOf(hut, flat, (a) => Math.hypot(a[0] - open[0], a[1] - open[1]) > 1)[0].from;
    expect(Math.hypot(moved[0] - open[0], moved[1] - open[1])).toBeGreaterThan(1);
    expect(shotsOf(hut, flat, () => false)[0].from).toEqual(open);
  });
});

describe('市政小幫手什麼時候出現', () => {
  it('附近有市政問題才出現，沒有就不出現', () => {
    expect(civicNear(30, false)).toBe(true);
    expect(civicNear(CIVIC_NEAR_M + 1, false)).toBe(false);
    expect(civicNear(Infinity, false)).toBe(false);
    expect(civicNear(Infinity, true)).toBe(false);
  });
  it('出現以後站在邊邊不會一直閃，走遠了才收', () => {
    expect(civicNear(CIVIC_NEAR_M + 10, true)).toBe(true);
    expect(civicNear(CIVIC_NEAR_M * 1.2 + 1, true)).toBe(false);
  });
});
