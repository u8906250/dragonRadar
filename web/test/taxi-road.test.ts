import { describe, expect, it } from 'vitest';
import X from '../public/earth3d/xinyi.json';
import { Aside, autoSpeed, badness, CAR_L, CAR_W, carGap, curbSide, dodge, DODGE_M, DRIVE_FAST, DRIVE_MAX, driveStep, exitSpot, HAIL_M, laneGap, poseOn, rideZoom, sideOf, stepKmh, sweep, TAXI_KMH, TAXI_KMH_0, TaxiRoads, type Drive, type TaxiRoad, steerMax, steerStep } from '../src/taxi-road';
import { decodeQ, Grid, inRing, type Pt } from '../src/woof-land';

/** 叫車（2026-12-22 使用者說的）：真的馬路（OpenStreetMap，國館到 101） */
const roads: TaxiRoad[] = X.r.split(';').map((s) => {
  const i = s.indexOf(':');
  const [cls, w, , two] = s.slice(0, i).split(',');
  return { cls, w: Number(w), two: two === '1', pts: decodeQ(s.slice(i + 1), X.q) };
});
const R = new TaxiRoads(roads);
const segDist = (p: Pt, a: Pt, b: Pt): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
};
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

describe('自動開到地圖上選的地方（2026-12-22 使用者說「叫車後 能否指定地圖的位置 自動開過去？」）', () => {
  const houses = new Grid<Pt[]>(20);
  for (const b of X.b.split(';')) {
    const i = b.indexOf(':');
    // 底下是空的（騎樓、天橋）不算
    if (Number(b.slice(0, i).split(',')[1]) >= 2.2) continue;
    const r = decodeQ(b.slice(i + 1).split('/')[0], X.q);
    houses.add([Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))], r);
  }
  const [x0, y0, x1, y1] = X.walk;
  const ok = (p: Pt): boolean => p[0] >= x0 && p[1] >= y0 && p[0] <= x1 && p[1] <= y1 && !houses.at(p).some((r) => inRing(p, r));
  const free = (q: { at: Pt; h: number }): boolean => badness(q, (p) => R.off(p), (p) => !ok(p)) < 0.5;

  it('雙向的馬路：前面的直接開過去靠右停；後面的先迴轉；就在旁邊的不用開', () => {
    const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -300], [0, 300]] }]);
    const q = { at: [4.7, 0] as Pt, h: 0 };
    const a = one.route(q, [9, 100]);
    if (!a || a === 'here') throw new Error('開不到');
    const end = poseOn(a, a.len);
    expect(Math.abs(end.at[1] - 100)).toBeLessThan(2);
    expect(end.at[0]).toBeGreaterThan(4);
    expect(end.h).toBeCloseTo(0, 1);
    const b = one.route(q, [-9, -100]);
    if (!b || b === 'here') throw new Error('開不到');
    const e2 = poseOn(b, b.len);
    expect(Math.abs(e2.at[1] + 100)).toBeLessThan(2);
    expect(e2.at[0]).toBeLessThan(-4);
    expect(Math.abs(e2.h)).toBeCloseTo(Math.PI, 1);
    for (let s = 0; s < b.len; s++) expect(one.off(poseOn(b, s).at)).toBe(0);
    expect(one.route(q, [9, 3])).toBe('here');
  });

  it('單行道不逆向，要繞一圈；照規矩到不了才逆向', () => {
    const P: Pt[] = [[0, 0], [200, 0], [200, 200], [0, 200]];
    const ring = P.map((p, i) => ({ cls: 's', w: 9, two: false, pts: [p, P[(i + 1) % 4]] }));
    const a = new TaxiRoads(ring).route({ at: [100, 0], h: Math.PI / 2 }, [40, -8]);
    if (!a || a === 'here') throw new Error('開不到');
    expect(a.len).toBeGreaterThan(650);
    const b = new TaxiRoads([ring[0]]).route({ at: [100, 0], h: Math.PI / 2 }, [40, -8]);
    if (!b || b === 'here') throw new Error('開不到');
    expect(b.len).toBeLessThan(120);
  });

  it('真的馬路：隨便兩個地方大多開得到，停在最近的馬路邊附近，不穿過房子、不原地打轉；半路換你開不會卡住', { timeout: 30_000 }, () => {
    let seed = 5;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const spot = (): Pt => [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
    let [n, got, near, stuck, tries, slow] = [0, 0, 0, 0, 0, 0];
    while (n < 60) {
      const [a, b] = [spot(), spot()];
      const h = R.canHail(a) && R.hail(a, free);
      if (!h) continue;
      n++;
      const q = poseOn(h, h.len);
      // 有些是你自己開反了
      if (n % 5 === 0) q.h += Math.PI;
      const path = R.route(q, b, ok, free);
      if (!path || path === 'here') continue;
      got++;
      const end = poseOn(path, path.len).at;
      let edge = Infinity;
      for (const r of roads) if (r.cls !== 'v') for (let i = 0; i + 1 < r.pts.length; i++) edge = Math.min(edge, segDist(b, r.pts[i], r.pts[i + 1]) - r.w / 2);
      if (Math.hypot(end[0] - b[0], end[1] - b[1]) < Math.max(0, edge) + 30) near++;
      let was = poseOn(path, 0).h;
      for (let s = 1; s < path.len; s++) {
        const p = poseOn(path, s);
        if (s > 5) expect(R.off(p.at)).toBeLessThan(1);
        if (s > 5) expect(ok(p.at)).toBe(true);
        expect(Math.abs(Math.sin((p.h - was) / 2))).toBeLessThan(0.5);
        was = p.h;
        // 在這裡換你開：往前、往前打方向盤、倒車，總有一個走得動
        if (s % 23 === 7) {
          tries++;
          const goes = [[1, 0], [1, 1], [1, -1], [-1, 0], [-1, 1], [-1, -1]].some(([g, t]) => {
            let d: Drive = { ...p, v: 0, steer: 0 };
            for (let k = 0; k < 60; k++) d = driveStep(d, g, t, 0.033, DRIVE_MAX, (z) => R.off(z), (z) => !ok(z));
            return Math.hypot(d.at[0] - p.at[0], d.at[1] - p.at[1]) > 1.5;
          });
          if (!goes) stuck++;
        }
      }
      // 一路開到停下來
      let [s, v, t] = [0, 0, 0];
      while (s < path.len - 0.02 && t < 600) {
        v = autoSpeed(path, s, v, 0.05, true);
        s += Math.max(0.15, v) * 0.05;
        t += 0.05;
      }
      if (path.len / t < 5) slow++;
    }
    expect(got / n, `開得到 ${got}/${n}`).toBeGreaterThan(0.93);
    expect(near / got, `停在附近 ${near}/${got}`).toBeGreaterThan(0.9);
    expect(stuck, `卡住 ${stuck}/${tries}`).toBe(0);
    expect(slow / got, `太慢 ${slow}/${got}`).toBeLessThan(0.15);
  });

  it('真的路上調到 120 公里：比 70 公里早到，煞車、轉彎一樣不甩，最後停好（2026-12-23）', () => {
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const sum = { 70: 0, 120: 0 };
    const side = { 70: 0, 120: 0 };
    let [n, top, hard, last, faster] = [0, 0, 0, 0, 0];
    const spot = (): Pt => [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
    for (let i = 0; i < 400 && n < 40; i++) {
      const [a, b] = [spot(), spot()];
      const e = R.canHail(a) && R.hail(a, free);
      if (!e) continue;
      const path = R.route(poseOn(e, e.len), b, ok, free);
      if (!path || path === 'here' || path.len < 400) continue;
      n++;
      const took: number[] = [];
      for (const k of [70, 120] as const) {
        let [s, v, t] = [0, 0, 0];
        while (s < path.len - 0.02 && t < 600) {
          const was = v;
          v = autoSpeed(path, s, v, 1 / 30, true, k / 3.6);
          const s1 = Math.min(path.len, s + Math.max(0.15, v) / 30);
          const d = poseOn(path, Math.min(path.len, s1 + 1)).h - poseOn(path, s1 - 1).h;
          side[k] = Math.max(side[k], (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / 2) * v * v);
          if (k === 120) {
            hard = Math.max(hard, (was - v) * 30);
            top = Math.max(top, v * 3.6);
          }
          s = s1;
          t += 1 / 30;
        }
        last = Math.max(last, v);
        sum[k] += t;
        took.push(t);
      }
      if (took[1] < took[0] - 0.5) faster++;
    }
    expect(n).toBeGreaterThan(20);
    const line = `${n} 趟：70 公里平均 ${(sum[70] / n).toFixed(0)} 秒、120 公里 ${(sum[120] / n).toFixed(0)} 秒，最快 ${top.toFixed(0)}，煞車 ${hard.toFixed(1)}，往旁邊 70：${side[70].toFixed(1)}、120：${side[120].toFixed(1)}，早到的 ${faster}，停下來前 ${last.toFixed(2)}`;
    expect(sum[120], line).toBeLessThan(sum[70]);
    expect(top, line).toBeGreaterThan(90);
    expect(hard, line).toBeLessThan(6);
    expect(last, line).toBeLessThan(0.8);
    expect(faster, line).toBe(n);
    expect(side[120], line).toBeLessThan(4);
  }, 60_000);
});

describe('自動開的快慢', () => {
  it('遇到轉彎提早慢慢煞、慢慢加速，彎裡不會甩（2026-12-22 使用者說「坐車的時候 看路上還是卡卡的」）', () => {
    const one = new TaxiRoads([
      { cls: 's', w: 12, two: true, pts: [[0, -300], [0, 0]] },
      { cls: 's', w: 12, two: true, pts: [[0, 0], [300, 0]] },
    ]);
    const path = one.route({ at: [3, -250], h: 0 }, [250, -3], () => true, () => true);
    if (!path || path === 'here') throw new Error('沒有路');
    const dt = 1 / 60;
    let [s, v, hard, spin, top, slow] = [0, 0, 0, 0, 0, 99];
    while (s < path.len - 0.02) {
      const was = v;
      v = autoSpeed(path, s, v, dt, true);
      const h = poseOn(path, s).h;
      s = Math.min(path.len, s + Math.max(0.15, v) * dt);
      const d = poseOn(path, s).h - h;
      spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / dt);
      if (path.len - s > 40) hard = Math.max(hard, (was - v) / dt);
      top = Math.max(top, v);
      if (s > 150 && s < path.len - 150) slow = Math.min(slow, v);
    }
    expect(top).toBeGreaterThan(12.5);
    expect(slow, '轉彎有慢下來').toBeLessThan(8);
    expect(slow, '但不會快停住').toBeGreaterThan(1.7);
    expect(hard, '煞車').toBeLessThan(4.5);
    expect((spin * 180) / Math.PI, '一秒轉幾度').toBeLessThan(75);
  });
});

describe('在車上調速度（2026-12-23 使用者說「坐進車內可以調速度」）', () => {
  it('20 到 120 公里，80 以上一次 20；存壞了從 50 開始', () => {
    expect(stepKmh(50, 1)).toBe(60);
    expect(stepKmh(50, -1)).toBe(40);
    expect(stepKmh(70, 1)).toBe(80);
    expect(stepKmh(80, 1)).toBe(100);
    expect(stepKmh(120, 1)).toBe(120);
    expect(stepKmh(120, -1)).toBe(100);
    expect(stepKmh(20, -1)).toBe(20);
    expect(stepKmh(40, 0)).toBe(40);
    for (const bad of [0, NaN, 55, 999]) expect(stepKmh(bad, 0)).toBe(TAXI_KMH_0);
  });
  it('自動開：直路上開到調的速度；半路調慢慢慢降下來，不急煞；最後照樣停好', () => {
    const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -600], [0, 600]] }]);
    const path = one.route({ at: [3, -550], h: 0 }, [3, 550], () => true, () => true);
    if (!path || path === 'here') throw new Error('沒有路');
    const dt = 1 / 60;
    for (const k of TAXI_KMH) {
      let [s, v, top] = [0, 0, 0];
      while (s < path.len - 0.02) {
        v = autoSpeed(path, s, v, dt, true, k / 3.6);
        s = Math.min(path.len, s + Math.max(0.15, v) * dt);
        top = Math.max(top, v);
      }
      expect(top * 3.6, String(k)).toBeGreaterThan(k - 1);
      expect(top * 3.6, String(k)).toBeLessThanOrEqual(k + 1e-6);
      expect(v).toBeLessThan(0.6);
    }
    let [s, v, hard] = [0, 0, 0];
    for (let i = 0; i < 60 * 30; i++) {
      const was = v;
      v = autoSpeed(path, s, v, dt, true, (i < 60 * 12 ? 70 : 30) / 3.6);
      s += v * dt;
      hard = Math.max(hard, (was - v) / dt);
    }
    expect(v * 3.6).toBeCloseTo(30, 1);
    expect(hard).toBeLessThan(3);
  });
  it('自己開：油門踩到底也只到調的速度', () => {
    const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -900], [0, 900]] }]);
    for (const k of [20, 70, 120]) {
      let c: Drive = { at: [3, -800], h: 0, v: 0, steer: 0 };
      for (let t = 0; t < 14; t += 0.02) c = driveStep(c, 1, 0, 0.02, k / 3.6, (p) => one.off(p), never);
      expect(c.v * 3.6).toBeGreaterThan(k - 6);
      expect(c.v * 3.6).toBeLessThanOrEqual(k + 1e-6);
    }
  });
});

describe('開很快的時候（2026-12-23 使用者說「車速有辦法再快嗎」）', () => {
  const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -900], [0, 900]] }]);
  it('加速、煞車比較有力：120 公里 200 公尺內加速得到九成、60 公尺內煞得住', () => {
    let c: Drive = { at: [3, -800], h: 0, v: 0, steer: 0 };
    while (c.v * 3.6 < 108) c = driveStep(c, 1, 0, 0.02, 120 / 3.6, (p) => one.off(p), never);
    expect(c.at[1] + 800).toBeLessThan(200);
    const from = c.at[1];
    while (c.v > 0.3) c = driveStep(c, -1, 0, 0.02, 120 / 3.6, (p) => one.off(p), never);
    expect(c.at[1] - from).toBeLessThan(60);
  });
  it('畫得慢（一格 0.1 秒）撞到牆也停在牆前面一點點，不會停很遠、不會穿過去', () => {
    let c: Drive & { hit?: boolean } = { at: [3, -200], h: 0, v: 33, steer: 0 };
    let hit = false;
    for (let i = 0; i < 80; i++) {
      c = driveStep(c, 1, 0, 0.1, 120 / 3.6, (p) => one.off(p), (p) => p[1] > 0);
      hit ||= !!c.hit;
    }
    expect(hit).toBe(true);
    expect(c.v).toBeLessThan(1);
    // 車頭離牆（車長的一半約 2 公尺）
    expect(c.at[1]).toBeLessThan(0);
    expect(c.at[1]).toBeGreaterThan(-4.5);
  });
});

describe('自己開', () => {
  const one = new TaxiRoads([{ cls: 's', w: 12, two: true, pts: [[0, -500], [0, 500]] }]);
  const off = (p: Pt): number => one.off(p);
  const run = (d: Drive, gas: number, turn: number, s: number, fast = false, o = off, solid: (p: Pt) => boolean = never): Drive & { hit?: boolean } => {
    let c: Drive & { hit?: boolean } = d;
    let hit = false;
    for (let t = 0; t < s; t += 0.02) {
      c = driveStep(c, gas, turn, 0.02, fast ? DRIVE_FAST : DRIVE_MAX, o, solid);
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
      c = driveStep(c, 1, Math.sin(i / 40), 0.02, DRIVE_FAST, off, never);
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
  it('方向盤：按越久轉越多，放開慢慢回正（2026-12-24 使用者說「車子左右轉可以更貼合真實 例如按久一點可以轉多一點」）', () => {
    // 不同畫面速度都一樣
    for (const dt of [1 / 60, 1 / 20])
      for (const v of [3, 8, 14, 33]) {
        const hold = (steer: number, turn: number, secs: number): number => {
          let s = steer;
          for (let i = 0; i < Math.round(secs / dt); i++) s = steerStep(s, turn, v, dt);
          return s / steerMax(v);
        };
        const [a, b, c, full] = [0.1, 0.3, 0.6, 1].map((t) => hold(0, 1, t));
        expect(a).toBeCloseTo(0.1, 1);
        expect(b).toBeGreaterThan(a * 2.5);
        expect(c).toBeGreaterThan(b * 1.8);
        expect(c).toBeLessThan(0.8);
        expect(full).toBeCloseTo(1, 6);
        expect(hold(0, -1, 0.3)).toBeCloseTo(-b, 6);
        // 放開：不是一下就正，0.4 秒回正；往另一邊打會先回正再過去
        expect(hold(steerMax(v), 0, 0.2)).toBeCloseTo(0.5, 1);
        expect(hold(steerMax(v), 0, 0.5)).toBe(0);
        expect(hold(steerMax(v), -1, 0.2)).toBeGreaterThan(0);
        expect(hold(steerMax(v), -1, 1.5)).toBeCloseTo(-1, 6);
        // 搖桿推一半只打一半；收回來一點就停在那裡
        expect(hold(0, 0.5, 2)).toBeCloseTo(0.5, 6);
        expect(hold(steerMax(v), 0.5, 1)).toBeCloseTo(0.5, 6);
      }
    // 開 50 公里：按 0.3 秒只修一點方向，按 2 秒轉一大彎
    const turned = (secs: number): number => {
      let d: Drive = { at: [0, 0], h: 0, v: 14, steer: 0 };
      for (let t = 0; t < secs + 0.6; t += 0.02) d = driveStep(d, 0.3, t < secs ? 1 : 0, 0.02, DRIVE_MAX, () => 0, never);
      return (d.h * 180) / Math.PI;
    };
    expect(turned(0.3)).toBeLessThan(4);
    expect(turned(1)).toBeGreaterThan(turned(0.3) * 6);
    expect(turned(2)).toBeGreaterThan(45);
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

describe('開哪一邊的門（2026-12-24 使用者說「靠哪邊停車就開那邊的門」）', () => {
  const off = (p: Pt): number => Math.max(0, Math.abs(p[0]) - 6);
  it('靠右停開右邊、靠左停開左邊；車頭朝哪裡都一樣；停在正中間照你站的那一邊', () => {
    expect([curbSide({ at: [4.5, 0], h: 0 }, off), curbSide({ at: [-4.5, 0], h: 0 }, off)]).toEqual([1, -1]);
    expect([curbSide({ at: [4.5, 0], h: Math.PI }, off), curbSide({ at: [-4.5, 0], h: Math.PI }, off)]).toEqual([-1, 1]);
    expect([curbSide({ at: [0, 0], h: 0 }, off, 1), curbSide({ at: [0, 0], h: 0 }, off, -1)]).toEqual([1, -1]);
    expect([sideOf({ at: [0, 0], h: 0 }, [2, 1]), sideOf({ at: [0, 0], h: 0 }, [-2, 1]), sideOf({ at: [0, 0], h: Math.PI }, [2, 1])]).toEqual([1, -1, -1]);
  });
  it('單行道你站哪一邊就靠哪一邊停、開那一邊的門，下車也站在那一邊', () => {
    const one = new TaxiRoads([{ cls: 't', w: 8, two: false, pts: [[-300, 0], [300, 0]] }]);
    for (const y of [6, -6]) {
      const path = one.hail([50, y])!;
      const end = poseOn(path, path.len);
      const side = curbSide(end, (p) => one.off(p));
      expect(side).toBe(sideOf(end, [50, y]));
      expect(sideOf(end, exitSpot(end, (p) => one.off(p), () => true, side)!)).toBe(side);
    }
  });
  it('真的馬路：開門那一邊 1 公尺外就是路邊（小巷子從對向來的，靠你對面停就開對面）', () => {
    let [n, curb] = [0, 0];
    for (const r of roads.filter((x) => x.cls !== 'v' && x.pts.length > 1)) {
      const [a, b] = [r.pts[0], r.pts[1]];
      const h = Math.atan2(b[0] - a[0], b[1] - a[1]);
      for (const s of [1, -1]) {
        const d = (r.w / 2 + 1.5) * s;
        const p: Pt = [(a[0] + b[0]) / 2 + Math.cos(h) * d, (a[1] + b[1]) / 2 - Math.sin(h) * d];
        if (n >= 400 || R.off(p) < 1) continue;
        const path = R.hail(p);
        if (!path) continue;
        const end = poseOn(path, path.len);
        const side = curbSide(end, (q) => R.off(q), sideOf(end, p));
        const m = (CAR_W / 2 + 1) * side;
        n++;
        if (R.off([end.at[0] + Math.cos(end.h) * m, end.at[1] - Math.sin(end.h) * m]) > 0) curb++;
      }
    }
    expect(n).toBeGreaterThan(100);
    expect(curb / n).toBeGreaterThan(0.95);
  });
});

describe('拉近到車裡（2026-12-22 使用者說「車子有辦法拉近視角到車內嗎」）', () => {
  it('滾輪一格一格拉近：車子後面 → 車裡，往外一格就出來；最遠 20 公尺', () => {
    let z = { v: 8.5, cam: 8.5 };
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) seen.push((z = rideZoom(z.v, -1.5)).cam);
    expect(seen).toEqual([7, 5.5, 0, 0, 0]);
    expect((z = rideZoom(z.v, 1.5)).cam).toBe(5.5);
    for (let i = 0; i < 20; i++) z = rideZoom(z.v, 1.5);
    expect(z.cam).toBe(20);
  });
  it('兩指慢慢拉：到最近先停住，再拉 1 公尺才進車裡，不會進進出出', () => {
    let z = { v: 6, cam: 6 };
    const cams = Array.from({ length: 60 }, () => (z = rideZoom(z.v, -0.05)).cam);
    expect(Math.min(...cams.filter((c) => c > 0))).toBe(5.5);
    expect(cams.filter((c, i) => i && (c === 0) !== (cams[i - 1] === 0))).toHaveLength(1);
    expect(rideZoom(z.v, 0.05).cam).toBe(0);
  });
});

describe('車子快撞到人：人先退開一點（2026-12-24 使用者說的）', () => {
  const yes = (): boolean => true;
  const road = (p: Pt): number => Math.max(0, Math.abs(p[0]) - 6);
  /** 開到底（或 secs 秒）：人一路上離車身最近多遠、總共退了幾公尺 */
  const run = (next: (dt: number) => { d: Drive; lane: ReturnType<typeof sweep> } | null, p0: Pt, off: (p: Pt) => number, stand: (p: Pt) => boolean = yes, dt = 1 / 30): { min: number; moved: number; at: Pt } => {
    const who = new Aside();
    let [p, min, moved] = [p0, Infinity, 0];
    for (let i = 0; i < 3000; i++) {
      const c = next(dt);
      if (!c) break;
      const q = who.step(p, dt, c.lane, c.d.v, off, stand);
      if (q) {
        moved += Math.hypot(q[0] - p[0], q[1] - p[1]);
        p = q;
      }
      min = Math.min(min, carGap(c.d, p));
    }
    return { min, moved, at: p };
  };
  /** 你開的：油門、方向盤固定 */
  const drive = (d0: Drive, gas: number, turn: number, secs: number, max = DRIVE_MAX) => {
    let [d, t] = [d0, 0];
    return (dt: number) => ((t += dt) > secs ? null : ((d = driveStep(d, gas, turn, dt, max, () => 0, never)), { d, lane: sweep(d) }));
  };

  it('離車身多遠：車頭前面、旁邊、裡面', () => {
    const q = { at: [0, 0] as Pt, h: Math.PI / 2 };
    expect(carGap(q, [CAR_L / 2 + 1, 0])).toBeCloseTo(1);
    expect(carGap(q, [0, -CAR_W / 2 - 0.5])).toBeCloseTo(0.5);
    expect(carGap(q, [0, 0])).toBeLessThan(0);
  });
  it('站在路中間：往近的那一邊退一點點，剛好讓車子過去；差不多近就退到人行道那邊', () => {
    const lane = sweep({ at: [4.5, 0], h: 0, v: 10, steer: 0 });
    const left = dodge(lane, 10, [3.6, 8], road, yes)!;
    expect(left.to[0]).toBeCloseTo(4.5 - CAR_W / 2 - DODGE_M);
    expect(left.to[1]).toBeCloseTo(8);
    expect(dodge(lane, 10, [4.4, 8], road, yes)!.to[0]).toBeGreaterThan(6);
    // 那一邊是牆：退到另一邊；兩邊都不行就不動
    expect(dodge(lane, 10, [3.6, 8], road, (p) => p[0] > 3.2)!.to[0]).toBeGreaterThan(6);
    expect(dodge(lane, 10, [3.6, 8], road, never)).toBeNull();
  });
  it('旁邊、後面、停著的車、還很遠的不用退', () => {
    const d = { at: [0, 0] as Pt, h: 0, v: 5, steer: 0 };
    for (const p of [[CAR_W / 2 + 0.5, 3], [0, -CAR_L / 2 - 0.5], [0, 30]] as Pt[]) expect(dodge(sweep(d), 5, p, road, yes)).toBeNull();
    expect(sweep({ ...d, v: 0 })).toEqual([]);
  });
  it('你開車：20 到 120 公里、打方向盤、倒車都碰不到人，只退一兩步', () => {
    for (const kmh of [20, 50, 80, 120])
      for (const x of [-1, -0.4, 0, 0.4, 1])
        for (const dt of [1 / 60, 1 / 20]) {
          const v = kmh / 3.6;
          const r = run(drive({ at: [0, 0], h: 0, v, steer: 0 }, 1, 0, 4, v), [x, 50], road, yes, dt);
          expect(r.min).toBeGreaterThan(0.05);
          expect(r.moved).toBeLessThan(2.2);
        }
    // 從停著開始往前、往後
    for (const [gas, y] of [[1, 4], [-1, -4]]) {
      const r = run(drive({ at: [0, 0], h: 0, v: 0, steer: 0 }, gas, 0, 4), [0.3, y], road);
      expect(r.min).toBeGreaterThan(0.05);
      expect(r.moved).toBeGreaterThan(0.5);
    }
    // 轉彎：站在車子會彎過去的地方
    for (const turn of [-1, 1]) {
      const d0: Drive = { at: [0, 0], h: 0, v: 6, steer: 0 };
      let d = d0;
      for (let i = 0; i < 45; i++) d = driveStep(d, 0.4, turn, 1 / 30, 8, () => 0, never);
      const r = run(drive(d0, 0.4, turn, 4, 8), d.at, road);
      expect(r.min).toBeGreaterThan(0.05);
      expect(r.moved).toBeGreaterThan(0.3);
    }
  });
  it('真的馬路：叫的車開過來，站在路上的人都來得及退開；停下來的地方前面不用退', () => {
    let n = 0;
    for (const r of roads.filter((x) => x.cls !== 'v' && x.pts.length > 1)) {
      const [a, b] = [r.pts[0], r.pts[1]];
      const h = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const d = r.w / 2 + 1.5;
      const p: Pt = [(a[0] + b[0]) / 2 + Math.cos(h) * d, (a[1] + b[1]) / 2 - Math.sin(h) * d];
      if (n >= 60 || R.off(p) < 1) continue;
      const path = R.hail(p);
      if (!path || path.len < 40) continue;
      n++;
      for (const back of [5, 20]) {
        let s = Math.max(0, path.len - 60);
        let v = 9;
        const spot = poseOn(path, path.len - back).at;
        const res = run((dt) => {
          v = autoSpeed(path, s, v, dt, true);
          s = Math.min(path.len, s + Math.max(v, 0.15) * dt);
          return s >= path.len - 0.02 ? null : { d: { ...poseOn(path, s), v, steer: 0 }, lane: sweep({ ...poseOn(path, s), v, steer: 0 }, path, s) };
        }, spot, (q) => R.off(q));
        expect(res.min).toBeGreaterThan(0.05);
        expect(res.moved).toBeLessThan(3.5);
      }
      const end = poseOn(path, path.len);
      const front: Pt = [end.at[0] + Math.sin(end.h) * (CAR_L / 2 + 0.8), end.at[1] + Math.cos(end.h) * (CAR_L / 2 + 0.8)];
      expect(laneGap(sweep({ ...poseOn(path, path.len - 2), v: 2, steer: 0 }, path, path.len - 2), front)).toBeGreaterThan(0.35);
    }
    expect(n).toBeGreaterThan(30);
  });
});
