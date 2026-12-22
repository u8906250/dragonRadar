import { describe, expect, it } from 'vitest';
import { BASE_TOP, climbStep, grab, groundBelow, HALF_GROUND, LEDGES, place, ray, SEG_H, toLocal, toWorld, TOP, walkLedge, wallPoint, type Hold } from '../src/tower101';

/** 爬 101（2026-12-22 使用者說的）：照著外牆爬、平台站得上去、放手滑到下一層 */
describe('爬 101', () => {
  it('外框：正面、缺角、法線', () => {
    expect(ray('notch', 0)).toMatchObject({ r: 1, n: [1, -0] });
    expect(ray('notch', Math.PI / 4).r).toBeCloseTo(0.875 * Math.SQRT2, 6);
    expect(ray('square', Math.PI / 4).r).toBeCloseTo(Math.SQRT2, 6);
    expect(ray('round', 1).r).toBe(1);
    const p = toWorld([3, 4]);
    expect(toLocal(p)[0]).toBeCloseTo(3, 9);
    expect(toLocal(p)[1]).toBeCloseTo(4, 9);
  });

  it('平台：第 1～7 節頂上、91 樓、頂部方塊、尖塔底下、最頂端', () => {
    expect(LEDGES.map((l) => Math.round(l.z * 10) / 10)).toEqual([150.8, 184.4, 218, 251.6, 285.2, 318.8, 352.4, 391, 439, 448, 508]);
    expect(LEDGES.map((l) => l.name)).toEqual([...[1, 2, 3, 4, 5, 6, 7].map((n) => `第 ${n} 節頂上的平台`), '91 樓的平台', '頂部方塊上面', '尖塔底下', '101 的最頂端']);
  });

  it('地上靠著牆才能爬；一直往上爬到第 1 節頂上的平台', () => {
    const east = toWorld([HALF_GROUND + 0.8, 0]);
    expect(grab(east, 0, null)).toMatchObject({ dir: 'up', hold: { on: 'wall', z: 0 } });
    expect(grab(toWorld([HALF_GROUND + 5, 0]), 0, null)).toBeNull();
    expect(grab(east, 2, null)).toBeNull();
    let h: Hold = grab(east, 0, null)!.hold;
    // 停著不動不會掉下去
    expect(climbStep(h, 0, 0, 1).hold).toEqual(h);
    let t = 0;
    let landed: number | undefined;
    while (h.on !== 'ledge' && t < 200) {
      const r = climbStep(h, 1, 0, 0.1);
      h = r.hold!;
      landed ??= r.landed;
      t += 0.1;
    }
    expect(landed).toBe(0);
    expect(t).toBeGreaterThan(49);
    expect(t).toBeLessThan(51);
    expect(place(h).z).toBeCloseTo(BASE_TOP + SEG_H, 6);
  });

  it('平台上走不出外緣、穿不過牆；靠牆往上爬、外緣往下爬', () => {
    const h: Hold = { on: 'ledge', i: 2, p: [23, 0] };
    // 往外走 10 公尺：停在原地；沿著平台走可以
    const out = walkLedge(h, toWorld([10, 0]).map((v, i) => v - toWorld([0, 0])[i]) as [number, number]) as Hold & { p: [number, number] };
    expect(out.p[0]).toBeCloseTo(23, 6);
    expect(Math.abs(out.p[1])).toBeLessThan(1e-6);
    const along = walkLedge(h, [0, 1]);
    expect(along).not.toEqual(h);
    expect(grab(toWorld([21.4, 0]), LEDGES[2].z, 2)).toMatchObject({ dir: 'up', hold: { z: LEDGES[2].z } });
    expect(grab(toWorld([24.4, 0]), LEDGES[2].z, 2)).toMatchObject({ dir: 'down', hold: { z: LEDGES[2].z - 1.7 } });
    expect(grab(toWorld([23, 0]), LEDGES[2].z, 2)).toBeNull();
  });

  it('放手：沿著牆滑到下一層平台；最下面滑到地上', () => {
    let h: Hold = { on: 'slide', th: 0.3, z: 300 };
    let r = climbStep(h, 0, 0, 0.1);
    for (let i = 0; i < 100 && r.hold?.on === 'slide'; i++) r = climbStep(r.hold, 0, 0, 0.1);
    expect(r.hold).toMatchObject({ on: 'ledge', i: 4 });
    h = { on: 'slide', th: 0.3, z: 100 };
    r = climbStep(h, 0, 0, 0.1);
    for (let i = 0; i < 400 && r.hold; i++) r = climbStep(r.hold, 0, 0, 0.1);
    expect(r.hold).toBeNull();
    const g = toLocal(r.ground!);
    expect(Math.hypot(g[0], g[1])).toBeGreaterThan(HALF_GROUND);
    // 記住站哪：牆外面的地上
    const b = toLocal(groundBelow({ on: 'wall', th: 0, z: 400 }));
    expect(b[0]).toBeGreaterThan(HALF_GROUND + 1);
  });

  it('尖塔爬到頂站在最上面；左右沿著牆繞', () => {
    let h: Hold = { on: 'wall', th: 0, z: TOP - 1 };
    const r = climbStep(h, 1, 0, 1);
    expect(r).toMatchObject({ hold: { on: 'ledge', i: LEDGES.length - 1, p: [0, 0] }, landed: LEDGES.length - 1 });
    h = { on: 'wall', th: 0, z: 10 };
    const s = climbStep(h, 0, 1, 1).hold as Hold & { th: number };
    // 往 th 增加的方向走 2 公尺
    const [a, b] = [wallPoint(0, 10).q, wallPoint(s.th, 10).q];
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(2, 1);
  });
});
