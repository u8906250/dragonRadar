import { describe, expect, it } from 'vitest';
import { GrassTiles } from '../src/grass-tiles';

/** 2026-12-22 使用者說「手機 開車的時候有點頓頓的」：草一塊一塊記著，不要每走幾公尺就全部重算 */
const make = () => {
  const made: string[] = [];
  const g = new GrassTiles(5, 14, (i, j) => (made.push(`${i},${j}`), [new Float32Array([i, j])]));
  return { g, made };
};
describe('草', () => {
  it('剛到的地方一次算完；你在那一塊的任何地方，14 公尺內的都有', () => {
    const { g } = make();
    const out = g.step([12, 7], 0)!;
    const have = new Set(out.map((t) => t[0].join()));
    for (const p of [[10, 5], [14.9, 9.9], [10, 9.9], [12.5, 7.5]])
      for (let a = 0; a < 360; a += 5) for (const r of [3, 9, 13.9]) expect(have).toContain(`${Math.floor((p[0] + r * Math.cos((a * Math.PI) / 180)) / 5)},${Math.floor((p[1] + r * Math.sin((a * Math.PI) / 180)) / 5)}`);
    // 站著不動不用再換
    expect(g.step([13, 8], 0)).toBeNull();
  });

  it('走到隔壁只算新的那幾塊，每一格算一點；都算好才換', () => {
    const { g, made } = make();
    g.step([2, 2], 0);
    const first = made.length;
    let t = 0;
    let [frames, out] = [0, null as unknown];
    while (!out && frames < 50) {
      const before = made.length;
      out = g.step([7, 2], 3, () => (t += 1));
      expect(made.length - before).toBeLessThanOrEqual(3);
      frames++;
    }
    expect(out).not.toBeNull();
    expect(frames).toBeGreaterThan(1);
    expect(made.length - first).toBeLessThanOrEqual(8);
    // 走回去：都記著，不用再算
    const n = made.length;
    expect(g.step([2, 2], 0, () => (t += 1))).not.toBeNull();
    expect(made.length).toBe(n);
  });

  it('草地改了才全部重算；一直往前開不會越記越多', () => {
    const { g, made } = make();
    g.step([2, 2], 0);
    const n = made.length;
    g.reset();
    g.step([2, 2], 0);
    expect(made.length).toBe(n);
    g.reset(true);
    g.step([2, 2], 0);
    expect(made.length).toBe(n * 2);
    for (let x = 0; x < 2000; x += 5) g.step([x, 2], 1e9);
    expect((g as unknown as { tiles: Map<string, unknown> }).tiles.size).toBeLessThan(260);
  });
});
