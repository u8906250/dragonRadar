import { describe, expect, it } from 'vitest';
import X from '../public/earth3d/xinyi.json';
import { autoSpeed, badness, CAR_W, DRIVE_FAST, DRIVE_MAX, driveStep, exitSpot, HAIL_M, poseOn, TaxiRoads, type Drive, type TaxiRoad } from '../src/taxi-road';
import { decodeQ, type Pt } from '../src/woof-land';

/** 叫車（2026-12-22 使用者說的）：真的馬路（OpenStreetMap，國館到 101） */
const roads: TaxiRoad[] = X.r.split(';').map((s) => {
  const i = s.indexOf(':');
  const [cls, w, , two] = s.slice(0, i).split(',');
  return { cls, w: Number(w), two: two === '1', pts: decodeQ(s.slice(i + 1), X.q) };
});
const R = new TaxiRoads(roads);
const never = (): boolean => false;
const cross = (h: number, d: Pt): number => Math.cos(h) * d[0] - Math.sin(h) * d[1];

describe('叫車的路線', () => {
  it('一條雙向的馬路：從你那一側的車道開過來、靠邊停；中間那一側也一樣', () => {
    const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -300], [0, 300]] }]);
    for (const x of [8, -8]) {
      const path = one.hail([x, 0])!;
      const end = poseOn(path, path.len);
      expect(Math.abs(end.at[0] - Math.sign(x) * (6 - CAR_W / 2 - 0.35))).toBeLessThan(0.25);
      expect(Math.abs(end.at[1])).toBeLessThan(0.05);
      // 你在車子的右邊
      expect(cross(end.h, [x - end.at[0], 0])).toBeGreaterThan(0);
      expect(path.len).toBeGreaterThan(130);
    }
    expect(one.canHail([6 + HAIL_M - 0.1, 0])).toBe(true);
    expect(one.canHail([6 + HAIL_M + 0.1, 0])).toBe(false);
    expect(one.hail([30, 0])).toBeNull();
  });

  it('單行道照方向來；停車場的通道叫不到', () => {
    const one = new TaxiRoads([{ cls: 't', w: 8, two: false, pts: [[-300, 0], [300, 0]] }, { cls: 'v', w: 4, two: true, pts: [[0, 100], [300, 100]] }]);
    for (const y of [6, -6]) {
      const path = one.hail([50, y])!;
      expect(poseOn(path, path.len).h).toBeCloseTo(Math.PI / 2, 1);
      expect(Math.sign(poseOn(path, path.len).at[1])).toBe(Math.sign(y));
    }
    expect(one.canHail([100, 104])).toBe(false);
  });

  it('真的馬路：走得到的地方大多叫得到，一路都在馬路上、不會急轉，最後停在你旁邊', () => {
    let [n, ok, long, near] = [0, 0, 0, 0];
    let worst = 0;
    const [x0, y0, x1, y1] = X.walk;
    for (let x = x0 + 5; x < x1; x += 37)
      for (let y = y0 + 5; y < y1; y += 41) {
        const p: Pt = [x, y];
        if (!R.canHail(p) || R.off(p) === 0) continue;
        n++;
        const path = R.hail(p);
        if (!path) continue;
        ok++;
        if (path.len >= 100) long++;
        const end = poseOn(path, path.len);
        const d = Math.hypot(end.at[0] - p[0], end.at[1] - p[1]);
        // 在路口叫的車會停在路口前面一點
        expect(d).toBeLessThan(34);
        if (d < 12) near++;
        for (let s = 0; s < path.len; s += 2) worst = Math.max(worst, R.off(poseOn(path, s).at));
        // 開到定位停下來
        let [s, v, t] = [0, 9, 0];
        while (s < path.len - 0.05 && t < 90) {
          v = autoSpeed(path, s, v, 0.05, true);
          s += Math.max(0.05, v) * 0.05;
          t += 0.05;
        }
        expect(t).toBeLessThan(75);
        const go = R.leave(end);
        expect(go.len).toBeGreaterThan(20);
      }
    expect(n).toBeGreaterThan(30);
    expect(ok / n).toBeGreaterThan(0.9);
    expect(near / ok, String(near / ok)).toBeGreaterThan(0.7);
    expect(long / n).toBeGreaterThan(0.85);
    expect(worst).toBeLessThan(0.7);
  });
});

describe('自己開', () => {
  const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -500], [0, 500]] }]);
  const off = (p: Pt): number => one.off(p);
  const run = (d: Drive, gas: number, turn: number, s: number, fast = false, o = off, solid: (p: Pt) => boolean = never): Drive & { hit?: boolean } => {
    let c: Drive & { hit?: boolean } = d;
    let hit = false;
    for (let t = 0; t < s; t += 0.02) {
      c = driveStep(c, gas, turn, 0.02, fast, o, solid);
      hit ||= !!c.hit;
    }
    return { ...c, hit };
  };
  const start: Drive = { at: [3, -400], h: 0, v: 0, steer: 0 };
  it('往前加速到 50 公里、快一點 70 公里；放開慢慢停；按後面煞車再倒車', () => {
    const a = run(start, 1, 0, 8);
    expect(a.v).toBeGreaterThan(DRIVE_MAX - 1.5);
    expect(a.v).toBeLessThanOrEqual(DRIVE_MAX);
    expect(a.at[0]).toBeCloseTo(3, 5);
    expect(run(start, 1, 0, 12, true).v).toBeGreaterThan(DRIVE_FAST - 2);
    expect(run(a, 0, 0, 8).v).toBe(0);
    const b = run(a, -1, 0, 1.6);
    expect(Math.abs(b.v)).toBeLessThan(1.5);
    expect(run(a, -1, 0, 5).v).toBeCloseTo(-4, 1);
  });
  it('往右打方向盤往右轉；開到馬路邊擋住，車子一直在馬路上', () => {
    const r = run({ ...start, v: 5 }, 0.3, 1, 0.8);
    expect(r.at[0]).toBeGreaterThan(3);
    expect(r.h).toBeGreaterThan(0);
    let c: Drive = { ...start, v: 8 };
    for (let i = 0; i < 600; i++) {
      c = driveStep(c, 1, Math.sin(i / 40), 0.02, true, off, never);
      expect(badness(c, off, never)).toBeLessThan(1e-3);
    }
    // 正面開向馬路邊：停下來
    const wall = run({ at: [0, 0], h: Math.PI / 2, v: 3, steer: 0 }, 1, 0, 3);
    expect(wall.v).toBe(0);
    expect(wall.hit).toBe(true);
    expect(wall.at[0]).toBeLessThan(6);
    // 再倒車開得出來
    expect(run(wall, -1, 0, 1.5).at[0]).toBeLessThan(wall.at[0] - 1);
  });
  it('房子擋住；下車站在右邊的人行道', () => {
    const c = run({ ...start, v: 10 }, 1, 0, 10, false, off, (p) => p[1] > -350);
    expect(c.at[1]).toBeLessThan(-350);
    expect(c.v).toBe(0);
    const p = exitSpot({ at: [4, 0], h: 0 }, off, () => true)!;
    expect(p[0]).toBeGreaterThan(6);
    expect(p[1]).toBeCloseTo(0, 6);
    expect(exitSpot({ at: [4, 0], h: 0 }, off, (q) => q[0] < 0)![0]).toBeLessThan(0);
    expect(exitSpot({ at: [4, 0], h: 0 }, off, never)).toBeNull();
  });
});
