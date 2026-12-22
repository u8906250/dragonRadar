import { describe, expect, it } from 'vitest';
import { atEdge, BASE_TOP, fallStep, leap, climbStep, grab, groundBelow, HALF_PODIUM, wayOut, LEDGES, place, ray, SEG_H, toLocal, toWorld, TOP, walkLedge, wallPoint, type Hold } from '../src/tower101';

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
    expect(LEDGES.map((l) => Math.round(l.z * 10) / 10)).toEqual([25, 150.8, 184.4, 218, 251.6, 285.2, 318.8, 352.4, 391, 439, 448, 508]);
    expect(LEDGES.map((l) => l.name)).toEqual(['購物中心的屋頂', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `第 ${n} 節頂上的平台`), '91 樓的平台', '頂部方塊上面', '尖塔底下', '101 的最頂端']);
  });

  it('地上靠著牆才能爬；一直往上爬到第 1 節頂上的平台', () => {
    const east = toWorld([HALF_PODIUM + 0.4, 15]);
    expect(grab(east, 0, null)).toMatchObject({ dir: 'up', hold: { on: 'wall', z: 0 } });
    expect(grab(toWorld([HALF_PODIUM + 5, 15]), 0, null)).toBeNull();
    expect(grab(east, 2, null)).toBeNull();
    // 接著別棟房子的西北邊、南邊門廳、東邊雨遮下面不能爬
    for (const q of [[-33, 0], [0, 32.8], [0, -32.8], [32.8, 0]] as Array<[number, number]>) expect(grab(toWorld(q), 0, null)).toBeNull();
    let h: Hold = grab(east, 0, null)!.hold;
    // 停著不動不會掉下去
    expect(climbStep(h, 0, 0, 1).hold).toEqual(h);
    let t = 0;
    const up = (): number | undefined => {
      for (; t < 200; t += 0.1) {
        const r = climbStep(h, 1, 0, 0.1);
        h = r.hold!;
        if (r.landed !== undefined) return r.landed;
      }
    };
    // 先站上購物中心的屋頂，走到塔邊再爬
    expect(up()).toBe(0);
    for (let i = 0; i < 100; i++) h = walkLedge(h as Hold & { on: 'ledge' }, [-0.1, 0]);
    const g = grab(place(h).at, 25, 0)!;
    expect(g).toMatchObject({ dir: 'up', hold: { on: 'wall', z: 25 } });
    h = g.hold;
    expect(up()).toBe(1);
    expect(t).toBeGreaterThan(48);
    expect(t).toBeLessThan(52);
    expect(place(h).z).toBeCloseTo(BASE_TOP + SEG_H, 6);
  });

  it('從任何方向滑下去：都站得到屋頂，再下到街上，不會進到旁邊的房子裡', () => {
    for (let d = 0; d < 360; d += 5) {
      const th = (d * Math.PI) / 180;
      let r = climbStep({ on: 'slide', th, z: 120 }, 0, 0, 0.05);
      for (let i = 0; i < 1500 && r.hold?.on === 'slide'; i++) {
        r = climbStep(r.hold, 0, 0, 0.05);
        if (r.hold?.on === 'slide') expect(wayOut(r.hold.th, r.hold.z)).toBe(0);
      }
      expect(r.landed).toBe(0);
      const p = (r.hold as Hold & { on: 'ledge' }).p;
      expect(p[1] > 11.5 && p[0] < -12).toBe(false);
      const g = toLocal(groundBelow({ on: 'wall', th, z: 400 }));
      expect(grab(toWorld(g), 0, null) ?? 'far').toBe('far');
      expect(Math.abs(wayOut(Math.atan2(g[1], g[0]), 0))).toBeLessThan(0.05);
    }
  });

  it('平台上走不出外緣、穿不過牆；靠牆往上爬、外緣往下爬', () => {
    const h: Hold = { on: 'ledge', i: 3, p: [23, 0] };
    // 往外走 10 公尺：停在原地；沿著平台走可以
    const out = walkLedge(h, toWorld([10, 0]).map((v, i) => v - toWorld([0, 0])[i]) as [number, number]) as Hold & { p: [number, number] };
    expect(out.p[0]).toBeCloseTo(23, 6);
    expect(Math.abs(out.p[1])).toBeLessThan(1e-6);
    const along = walkLedge(h, [0, 1]);
    expect(along).not.toEqual(h);
    expect(grab(toWorld([21.4, 0]), LEDGES[3].z, 3)).toMatchObject({ dir: 'up', hold: { z: LEDGES[3].z } });
    expect(grab(toWorld([24.4, 0]), LEDGES[3].z, 3)).toMatchObject({ dir: 'down', hold: { z: LEDGES[3].z - 1.7 } });
    expect(grab(toWorld([23, 0]), LEDGES[3].z, 3)).toBeNull();
  });

  it('放手：沿著牆滑到下一層平台；最下面滑到地上', () => {
    let h: Hold = { on: 'slide', th: 0.3, z: 300 };
    let r = climbStep(h, 0, 0, 0.1);
    for (let i = 0; i < 100 && r.hold?.on === 'slide'; i++) r = climbStep(r.hold, 0, 0, 0.1);
    expect(r.hold).toMatchObject({ on: 'ledge', i: 5 });
    h = { on: 'slide', th: 0.5, z: 20 };
    r = climbStep(h, 0, 0, 0.1);
    for (let i = 0; i < 400 && r.hold; i++) r = climbStep(r.hold, 0, 0, 0.1);
    expect(r.hold).toBeNull();
    const g = toLocal(r.ground!);
    expect(Math.hypot(g[0], g[1])).toBeGreaterThan(HALF_PODIUM);
    // 記住站哪：牆外面的地上
    const b = toLocal(groundBelow({ on: 'wall', th: 0, z: 400 }));
    expect(b[0]).toBeGreaterThan(HALF_PODIUM + 1);
  });

  it('跳下去：照重力掉、不穿過塔；底下是房子就換方向或不跳', () => {
    const deck = LEDGES.findIndex((l) => l.name === '91 樓的平台');
    const h: Hold = { on: 'ledge', i: deck, p: [24, 0] };
    expect(atEdge(h)).toBe(true);
    expect(atEdge({ on: 'ledge', i: deck, p: [18, 0] })).toBe(false);
    const free = (): number => 0;
    const yes = (): boolean => true;
    let f = leap(h, Math.PI / 2, free, yes)!;
    expect(f.land).toBe(-1);
    // 391 公尺：往上跳 3.4 m/s 再掉下來 9.3 秒、時速約 316 公里
    expect(f.end).toBeCloseTo(9.29, 1);
    let r = fallStep(f, 1);
    expect(place(r.fall).z).toBeCloseTo(391 + 3.4 - 4.9, 6);
    for (let i = 0; i < 100 && !r.done; i++) r = fallStep(r.fall, 0.1);
    expect(place(r.fall).z).toBeCloseTo(0, 6);
    expect(r.done!.drop).toBe(391);
    expect(Math.round(r.done!.kmh)).toBeGreaterThan(310);
    // 背對外面也是往外跳；到處都是房子就不跳
    f = leap(h, -Math.PI / 2, free, yes)!;
    expect(f.v[0]).toBeGreaterThan(0);
    expect(leap(h, Math.PI / 2, () => 60, yes)).toBeNull();
    expect(leap(h, Math.PI / 2, free, () => false)).toBeNull();
    // 最頂端跳下去先落在下面的平台；購物中心的屋頂跳到街上
    expect(leap({ on: 'ledge', i: LEDGES.length - 1, p: [0, 0] }, 0, free, yes)!.land).toBeGreaterThan(0);
    expect(leap({ on: 'ledge', i: 0, p: [31.8, 15] }, Math.PI / 2, free, yes)!.land).toBe(-1);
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
