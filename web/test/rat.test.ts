import { describe, expect, it } from 'vitest';
import stageJson from '../src/rat-stages/minquan60.json';
import { judgeRun, type RatStage, REACH_M, ROUND_HOLES, ROUND_S, ROUND_TRASH, ROUNDS, roundSpots, RUN_MPS, SHOES, weekOf, weekStart } from '../src/rat-rules';
import { type P2, type P3, RatSim, type SimWorld } from '../src/rat-sim';

const S: RatStage = stageJson;

/** 會自己玩的機器人：找最近的洞、垃圾跑過去動手，路上看到老鼠就打（反應慢 lag 秒、打中的機會 aim） */
function bot(seed: number, o: { aim: number; lag: number; trash: boolean; seal?: boolean; dt?: number }): RatSim {
  const nav0 = new RatSim(S, seed, { sees: () => true, solid: () => false }).nav;
  const open = (p: ArrayLike<number>): boolean => {
    const c = nav0.cell(p);
    return nav0.free(c % nav0.w, Math.floor(c / nav0.w));
  };
  const world: SimWorld = {
    sees: (a, b) => {
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
      for (let i = 1; i < n; i++) if (!open([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])) return false;
      return true;
    },
    solid: (p) => !open(p),
  };
  const sim = new RatSim(S, seed, world);
  const dt = o.dt ?? 1 / 30;
  let you: P2 = [S.start[0], S.start[1]];
  let [cool, ammo, look, seen, tick] = [0, 40, 0, 0, 0];
  let prey: RatSim['rats'][number] | undefined;
  for (let k = 0; k < ROUNDS; k++) {
    sim.startRound(k);
    while (sim.phase === 'play') {
      const jobs = [...(o.seal === false ? [] : sim.holes.filter((h) => !h.done)), ...(o.trash ? sim.trash.filter((t) => !t.done) : [])];
      // 有老鼠在 12 公尺內看得到就先停下來打
      const eye: P3 = [you[0], you[1], 1.6];
      // 半秒的十分之一看一次（每一格都看太慢）
      const far = (r: { p: P2 }): number => Math.hypot(r.p[0] - you[0], r.p[1] - you[1]);
      if (tick++ % 3 === 0) prey = sim.rats.filter((r) => far(r) < (jobs.length ? 9 : 22)).sort((x, y) => far(x) - far(y)).find((r) => world.sees(eye, [r.p[0], r.p[1], r.z]));
      const rat = prey && sim.rats.includes(prey) ? prey : undefined;
      cool -= dt;
      const near = sim.reach(you);
      let act: ReturnType<RatSim['reach']> = null;
      if (rat && sim.work === null) {
        if (rat.id !== seen) [seen, look] = [rat.id, o.lag];
        look -= dt;
        if (look <= 0 && cool <= 0) {
          cool = 1 / 9;
          if (--ammo <= 0) [ammo, cool] = [40, 1.5];
          const v: P3 = [rat.p[0] - eye[0], rat.p[1] - eye[1], rat.z + 0.14 - eye[2]];
          const l = Math.hypot(...v);
          // 沒瞄準的偏掉
          const miss = (seed * 9301 + Math.floor(sim.clock * 1000) * 49297) % 233280 > o.aim * 233280 ? 0.12 : 0;
          const a = Math.atan2(v[1], v[0]) + miss;
          const h = Math.hypot(v[0], v[1]);
          sim.spray(eye, [(Math.cos(a) * h) / l, (Math.sin(a) * h) / l, v[2] / l]);
        }
      } else if (near && jobs.length) act = near;
      // 一邊跑一邊打
      if (!act) {
        const cost = (p: P2): number => sim.nav.flow(sim.nav.near(p))[sim.nav.near(you)];
        const goal = jobs.length ? jobs.sort((a, b) => cost(a.p) - cost(b.p))[0].p : sim.rats.slice().sort((a, b) => cost(a.p) - cost(b.p))[0]?.p;
        if (goal) {
          const to = sim.nav.next(you, sim.nav.near(goal));
          const d = Math.hypot(to[0] - you[0], to[1] - you[1]);
          const go = Math.min(d, RUN_MPS * (sim.gear.shoes ? SHOES : 1) * dt);
          if (d > 0.01) you = [you[0] + ((to[0] - you[0]) / d) * go, you[1] + ((to[1] - you[1]) / d) * go];
        }
      }
      sim.step(dt, you, act);
      for (const r of sim.rats) {
        const c = sim.nav.cell(r.p);
        if (r.mode === 'go' && !r.pipe && r.z === 0 && !sim.nav.free(c % sim.nav.w, Math.floor(c / sim.nav.w))) expect(Math.hypot(...([0, 1].map((i) => sim.nav.mid(sim.nav.near(r.p))[i] - r.p[i]) as P2))).toBeLessThan(2.2);
      }
      sim.take();
    }
    if (sim.phase !== 'won') break;
    for (const g of ['wire', 'shoes', 'jet', 'tank'] as const) sim.buy(g);
  }
  return sim;
}

describe('滅鼠行動：一關的東西', () => {
  it('每一場的洞、垃圾數量對，互相離得開，伺服器和網頁算出來一樣', () => {
    for (let seed = 1; seed < 200; seed++)
      for (let k = 0; k < ROUNDS; k++) {
        const a = roundSpots(S, seed, k);
        expect([a.holes.length, a.trash.length]).toEqual([ROUND_HOLES[k], ROUND_TRASH[k]]);
        expect(new Set(a.holes).size).toBe(a.holes.length);
        expect(roundSpots(S, seed, k)).toEqual(a);
        for (const i of a.holes) for (const j of a.holes) if (i !== j) expect(Math.hypot(S.holes[i][0] - S.holes[j][0], S.holes[i][1] - S.holes[j][1])).toBeGreaterThan(10);
      }
  });
  it('每個洞、每堆垃圾從起點走得到，站在旁邊按得到', () => {
    const sim = new RatSim(S, 1, { sees: () => true, solid: () => false });
    const from = sim.nav.flow(sim.nav.near(S.start));
    for (const p of [...S.holes, ...S.trash]) {
      const c = sim.nav.near([p[0] + p[2] * 0.9, p[1] + p[3] * 0.9]);
      expect(from[c]).toBeLessThan(4000);
      expect(Math.hypot(sim.nav.mid(c)[0] - p[0], sim.nav.mid(c)[1] - p[1])).toBeLessThan(REACH_M);
    }
  });
});

describe('滅鼠行動：整場玩玩看', () => {
  const runs = (o: Parameters<typeof bot>[1], n = 8): RatSim[] => Array.from({ length: n }, (_, i) => bot(100 + i * 37, o));
  it('普通人（打中一半、反應慢）大多過得了關，伺服器都承認', () => {
    const all = runs({ aim: 0.5, lag: 0.45, trash: true });
    for (const s of all) {
      const r = judgeRun(S, s.seed, s.log);
      expect(typeof r === 'string' ? r : 'ok').toBe('ok');
      if (typeof r !== 'string') expect(r.score).toBe(s.score);
    }
    const won = all.filter((s) => s.phase === 'done');
    console.log('普通人', `${won.length}/${all.length} 過關`, all.map((s) => `${s.score}分${s.log.map((r) => Math.round(r.t / 10)).join('+')}秒 抓${s.log.reduce((n, r) => n + (r.e.match(/[sr]/g)?.length ?? 0), 0)}`).join('、'));
    expect(won.length).toBeGreaterThanOrEqual(5);
  }, 60_000);
  it('只打老鼠、不封洞的過不了第一回合', () => {
    for (const s of runs({ aim: 0.9, lag: 0.1, trash: true, seal: false }, 2)) {
      expect(s.phase).toBe('lost');
      expect(s.round).toBe(0);
      expect(s.clock).toBeCloseTo(ROUND_S, 0);
    }
  }, 60_000);
  it('打得很準的，伺服器也不會當成作弊（一格畫面久一點也是）', () => {
    for (const o of [{ aim: 1, lag: 0, trash: false }, { aim: 1, lag: 0, trash: true, dt: 1 / 12 }]) {
      const all = runs(o, 5);
      for (const s of all) expect(typeof judgeRun(S, s.seed, s.log) === 'string' ? judgeRun(S, s.seed, s.log) : 'ok').toBe('ok');
      console.log('高手', all.map((s) => `${s.score}分${s.log.map((r) => Math.round(r.t / 10)).join('+')}秒`).join('、'));
      expect(all.filter((s) => s.phase === 'done').length).toBeGreaterThanOrEqual(4);
    }
  }, 60_000);
});

it('一週從台灣時間星期一 0 點開始', () => {
  const mon = Date.UTC(2026, 11, 27, 16) / 1000; // 12/28（一）0:00
  expect(weekStart(weekOf(mon))).toBe(mon);
  expect(weekOf(mon - 1)).toBe(weekOf(mon) - 1);
  expect(weekOf(mon + 7 * 86400 - 1)).toBe(weekOf(mon));
});
