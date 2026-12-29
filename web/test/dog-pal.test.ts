import type { SpotKind } from '../src/dogs';
import { describe, expect, it } from 'vitest';
import { CELL_M, cellOf, DogPal, EAT_MS, HOP_MS, LEASH_M, palPose, ROAM_M, type PalCritter, type PalLife, type PalStep, type PalYou } from '../src/dog-pal';

type Pt = [number, number];
const open: PalStep = () => 0;
/** 一道牆（y = 6，x < 8 的地方過不去，右邊有缺口） */
const wall: PalStep = (a, b) => (b[0] < 8 && Math.abs(b[1] - 6) < 0.3 ? null : 0);
const DT = 1 / 60;

/** 照著走：path 的每一點走到（speed 公尺／秒），面向走的方向；回傳每一格 */
function walk(pal: DogPal, you: PalYou, path: Pt[], speed: number, step: PalStep, each?: (d: number) => void, life?: PalLife): void {
  for (const to of path) {
    for (;;) {
      const d: Pt = [to[0] - you.at[0], to[1] - you.at[1]];
      const l = Math.hypot(...d);
      if (l < 0.05) break;
      const m = Math.min(l, speed * DT);
      you.vel = [(d[0] / l) * speed, (d[1] / l) * speed];
      you.yaw = Math.atan2(d[0], d[1]);
      you.at = [you.at[0] + (d[0] / l) * m, you.at[1] + (d[1] / l) * m];
      pal.step(DT, you, step, undefined, life);
      each?.(Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1]));
    }
  }
  you.vel = [0, 0];
}
const wait = (pal: DogPal, you: PalYou, s: number, step: PalStep): void => {
  for (let t = 0; t < s; t += DT) pal.step(DT, you, step);
};
const start = (at: Pt = [0, 5]): { pal: DogPal; you: PalYou } => ({ pal: new DogPal(at, 0, 90), you: { at: [0, 0], z: 0, yaw: 0, vel: [0, 0] } });
/** 吃完了、坐在你面前看你 */
const fed = (step = open): { pal: DogPal; you: PalYou } => {
  const g = start();
  for (let t = 0; t < 20 && g.pal.mode !== 'stay'; t += DT) g.pal.step(DT, g.you, step);
  return g;
};
const seeded = (pal: DogPal, x: number): void => {
  pal.rand = () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
};
const dist = (pal: DogPal, you: PalYou): number => Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1]);
const THINGS = (at: Pt, r: number): Array<{ at: Pt; kind: SpotKind }> =>
  ([[4, 3], [-3, 6], [2, 12], [-6, 14], [6, -5], [-7, -2]] as Pt[]).filter((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= r).map((p) => ({ at: p, kind: 'other' as const }));

describe('餵了雞肉乾的小法跟著你', () => {
  it('跑到你面前吃完，再坐下來看你', () => {
    const { pal, you } = start();
    const seen: string[] = [];
    let top = 0;
    for (let t = 0; t < 14 && !(pal.mode === 'stay' && pal.e > 2500); t += DT) {
      pal.step(DT, you, open);
      if (seen[seen.length - 1] !== pal.mode) seen.push(pal.mode);
      top = Math.max(top, pal.eaten ?? 0);
    }
    expect(seen).toEqual(['come', 'eat', 'stay']);
    expect(top).toBe(1);
    expect(pal.seg.do).toBe('sit');
    // 面向你
    // 太近的話第一人稱低頭才看得到
    expect(Math.hypot(...pal.at)).toBeGreaterThan(1.8);
    expect(Math.hypot(...pal.at)).toBeLessThan(2.9);
    const toYou = (Math.atan2(-pal.at[0], -pal.at[1]) * 180) / Math.PI;
    expect(Math.cos(((toYou - pal.heading) * Math.PI) / 180)).toBeGreaterThan(0.98);
  });
  it('自由探索：你站著，牠在你附近到處逛、聞東西、張望，偶爾回來坐著看你，站久了找地方趴著休息，不會跑出範圍', () => {
    for (const seed of [7, 11, 23]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      const did = new Set<string>();
      const spots: Pt[] = [];
      let far = 0;
      let back = 0;
      let wasGo = false;
      for (let t = 0; t < 180; t += DT) {
        pal.step(DT, you, open, THINGS);
        did.add(pal.seg.do);
        far = Math.max(far, dist(pal, you));
        if (pal.mode === 'nose' && pal.seg.do !== 'walk' && pal.seg.do !== 'trot' && !spots.some((p) => Math.hypot(p[0] - pal.at[0], p[1] - pal.at[1]) < 2)) spots.push([pal.at[0], pal.at[1]]);
        if (pal.mode === 'go') wasGo = true;
        else if (wasGo && pal.mode === 'stay') [back, wasGo] = [back + 1, false];
      }
      // 去了好幾個不同的地方，聞東西、張望、趴著休息都有
      expect(spots.length).toBeGreaterThan(4);
      expect([...did].filter((d) => ['sniff', 'idle', 'lie'].includes(d)).sort()).toEqual(['idle', 'lie', 'sniff']);
      expect(back).toBeGreaterThan(0);
      expect(far).toBeLessThan(ROAM_M);
    }
  });
  it('你走遠了牠才跟上：在範圍裡照樣逛（往你前面），超過範圍就跑過來，用跑的也跟得上', () => {
    for (const speed of [2.2, 5.5]) {
      const { pal, you } = fed();
      seeded(pal, 5);
      let worst = 0;
      let ahead = 0;
      let n = 0;
      let roamed = 0;
      let chased = 0;
      walk(pal, you, [[0, 60], [40, 90]], speed, open, (d) => {
        worst = Math.max(worst, d);
        n++;
        if ((pal.at[0] - you.at[0]) * Math.sin(you.yaw) + (pal.at[1] - you.at[1]) * Math.cos(you.yaw) > 0) ahead++;
        if (pal.mode === 'nose') roamed++;
        if (pal.mode === 'go' && d > ROAM_M) chased++;
      });
      // 走路的時候邊逛邊跟（常常在你前面）；用跑的把牠甩開了才追上來
      expect(roamed / n).toBeGreaterThan(0.25);
      if (speed < 3) expect(ahead / n).toBeGreaterThan(0.4);
      else expect(chased).toBeGreaterThan(0);
      expect(worst).toBeLessThan(ROAM_M + 3);
      // 你停了：在範圍裡逛
      let far = 0;
      for (let t = 0; t < 30; t += DT) {
        pal.step(DT, you, open);
        if (t > 8) far = Math.max(far, dist(pal, you));
      }
      expect(far).toBeLessThan(ROAM_M);
    }
  });
  it('你往坐在面前的牠走過去，牠讓開，不會從牠身上走過去', () => {
    const { pal, you } = fed();
    // 固定亂數（用 Math.random 約 0.7% 讓開以後剛好逛回你腳邊，離你不到 0.45 公尺）
    seeded(pal, 11);
    let near = 9;
    const to: Pt = [pal.at[0] * 4, pal.at[1] * 4];
    walk(pal, you, [to], 2.2, open, (d) => (near = Math.min(near, d)));
    expect(near).toBeGreaterThan(0.45);
  });
  it('隔著牆照你走過的路繞過來，不會穿牆', () => {
    const { pal, you } = fed(wall);
    // 固定亂數（用 Math.random 約 1% 剛好在附近逛、8 秒內沒走回你 4 公尺內，不是穿牆）
    seeded(pal, 11);
    let crossed = false;
    let before = pal.at[1];
    const look = (): void => {
      if (before < 6 !== pal.at[1] < 6 && pal.at[0] < 8) crossed = true;
      before = pal.at[1];
    };
    walk(pal, you, [[9.5, 1], [9.5, 9], [0, 10]], 5.5, wall, look);
    // 繞過來了（之後在範圍裡逛，也不會穿牆）
    let closest = 99;
    for (let t = 0; t < 30; t += DT) {
      pal.step(DT, you, wall);
      look();
      if (t < 8 && pal.at[1] > 6.2) closest = Math.min(closest, dist(pal, you));
    }
    expect(crossed).toBe(false);
    expect(closest).toBeLessThan(4);
    expect(dist(pal, you)).toBeLessThan(ROAM_M);
  });
  it('你站到椅子上、高台上：牠在旁邊坐著等，不會一直閃來閃去', () => {
    // 中間半徑 1 公尺的高台（1.5 公尺高）上不去
    const tower: PalStep = (a, b, z) => {
      const h = Math.hypot(b[0] - 20, b[1] - 20) < 1 ? 1.5 : 0;
      return Number.isNaN(z) || Math.abs(h - z) < 0.36 ? h : null;
    };
    const { pal, you } = fed(tower);
    seeded(pal, 3);
    walk(pal, you, [[20, 18.5]], 2.2, tower);
    you.at = [20, 20];
    you.z = 1.5;
    // 逛一逛回來看你：上不去，在旁邊坐著等
    let t = 0;
    for (; t < 60 && !(pal.seg.do === 'sit' && pal.mode === 'stay' && Math.hypot(pal.at[0] - 20, pal.at[1] - 20) < 4); t += DT) {
      pal.step(DT, you, tower);
      expect(pal.z).toBe(0);
    }
    expect(t).toBeLessThan(60);
    // 坐著的時候不會閃來閃去（坐完照樣去逛，也不會跑到高台上）
    let at: Pt | null = null;
    for (let k = 0; k < 20; k += DT) {
      pal.step(DT, you, tower);
      expect(pal.z).toBe(0);
      if (pal.mode !== 'stay' || pal.seg.do !== 'sit') at = null;
      else if (!at) at = [pal.at[0], pal.at[1]];
      else expect(Math.hypot(pal.at[0] - at[0], pal.at[1] - at[1])).toBeLessThan(0.01);
    }
  });
  it('你瞬間移動、跳到牠下不去的地方：從你旁邊出現', () => {
    const { pal, you } = fed();
    you.at = [900, -400];
    pal.step(DT, you, open);
    expect(Math.hypot(pal.at[0] - 900, pal.at[1] + 400)).toBeLessThan(3);
    // 四面都是牆的：跟丟了幾秒後到你旁邊
    const box: PalStep = (a, b) => (Math.abs(Math.hypot(b[0] - 900, b[1] + 400) - 8) < 0.3 ? null : 0);
    wait(pal, you, 4, box);
    you.at = [906, -396.5];
    wait(pal, you, 0.1, box);
    // 走到離牠超過範圍的地方：牠想跟過來、出不去，就從你旁邊出現
    you.at = [912, -388];
    let closest = 99;
    for (let t = 0; t < 8; t += DT) {
      pal.step(DT, you, box);
      closest = Math.min(closest, dist(pal, you));
    }
    expect(closest).toBeLessThan(4);
    expect(Math.hypot(pal.at[0] - 900, pal.at[1] + 400)).toBeGreaterThan(8);
  });
  it('點了：趴著的常常翻肚，坐著的有時候跑過來搭腳，搭完退回去坐著', () => {
    let belly = 0;
    let hug = 0;
    for (let i = 0; i < 10; i++) {
      const { pal, you } = fed();
      seeded(pal, 3 + i * 7);
      // 坐著：點了
      pal.pet(you);
      if (pal.mode === 'hug') {
        hug++;
        let up = 0;
        let closest = 9;
        for (let t = 0; t < 8; t += DT) {
          pal.step(DT, you, open);
          if (pal.seg.do === 'paws') up = Math.max(up, pal.seg.ms ? 1 : 0);
          closest = Math.min(closest, Math.hypot(...pal.at));
        }
        expect(up).toBe(1);
        expect(closest).toBeLessThan(0.4);
        for (let t = 0; t < 6 && (pal.mode as string) !== 'stay'; t += DT) pal.step(DT, you, open);
        expect(pal.mode as string).toBe('stay');
        expect(Math.hypot(...pal.at)).toBeGreaterThan(1.5);
      }
      // 逛累了趴著休息：點了
      for (let t = 0; t < 120 && pal.seg.do !== 'lie'; t += DT) pal.step(DT, you, open, THINGS);
      wait(pal, you, 1, open);
      if (pal.seg.do === 'lie') {
        pal.pet(you);
        if ((pal.seg.do as string) === 'belly') {
          belly++;
          let sat = false;
          for (let t = 0; t < 10 && !sat; t += DT) {
            pal.step(DT, you, open);
            sat = (pal.seg.do as string) === 'sit';
          }
          expect(sat).toBe(true);
        }
      }
    }
    expect(hug).toBeGreaterThan(1);
    expect(belly).toBeGreaterThan(1);
  });
});

describe('你跟著小法走（牠帶路）', () => {
  it('牠照自己的步調往前逛（不會快到你要用跑的），偶爾停下來回頭看你有沒有跟上', () => {
    let looks = 0;
    for (const seed of [4, 9, 21]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      pal.lead = true;
      const start: Pt = [...pal.at];
      let [far, gap, fast, back] = [0, 0, 0, 0];
      let last: Pt = [...pal.at];
      const looked = new Set<number>();
      for (let t = 0; t < 90; t += DT) {
        // 你跟在牠後面：離牠超過 2.4 公尺就走過去（最快 2.2 公尺／秒，跟 3D 一樣）
        const d: Pt = [pal.at[0] - you.at[0], pal.at[1] - you.at[1]];
        const l = Math.hypot(...d);
        const v = 2.2 * Math.max(0, Math.min(1, (l - 2.4) / 0.4));
        you.vel = l > 1e-3 ? [(d[0] / l) * v, (d[1] / l) * v] : [0, 0];
        you.yaw = Math.atan2(d[0], d[1]);
        you.at = [you.at[0] + you.vel[0] * DT, you.at[1] + you.vel[1] * DT];
        pal.step(DT, you, open, THINGS);
        far = Math.max(far, Math.hypot(pal.at[0] - start[0], pal.at[1] - start[1]));
        gap = Math.max(gap, dist(pal, you));
        if (Math.hypot(pal.at[0] - last[0], pal.at[1] - last[1]) / DT > 2.6) fast += DT;
        last = [...pal.at];
        // 停下來轉頭看你
        const toYou = (Math.atan2(you.at[0] - pal.at[0], you.at[1] - pal.at[1]) * 180) / Math.PI;
        if (pal.seg.do === 'idle' && Math.abs(((pal.heading - toYou + 540) % 360) - 180) < 30) looked.add(pal.seg.start);
        if (pal.mode === 'stay' || pal.mode === 'go') back += DT;
      }
      // 走了不少地方、你走路就跟得上
      expect(far, `seed ${seed}`).toBeGreaterThan(15);
      expect(fast, `seed ${seed}`).toBe(0);
      expect(gap, `seed ${seed}`).toBeLessThan(4);
      // 不會一直回來坐在你面前、走回你這裡
      expect(back, `seed ${seed}`).toBeLessThan(5);
      looks += looked.size;
    }
    expect(looks).toBeGreaterThan(0);
  });
});

describe('小法看到生物會有興趣、記得逛過的地方', () => {
  /** 作品裡的生物：在 [6, 4] 附近慢慢繞小圈（半徑 1 公尺），身體半徑 0.6、頭 0.9 公尺高；身體擋路 */
  const beast = (t: number, at: Pt = [6, 4], z = 0.9): PalCritter => ({ id: 'w1', kind: 'beast', at: [at[0] + Math.cos(t * 0.25), at[1] + Math.sin(t * 0.25)], z, r: 0.6 });
  const near = (c: PalCritter) => (at: Pt, r: number): PalCritter[] => (Math.hypot(c.at[0] - at[0], c.at[1] - at[1]) <= r ? [c] : []);
  const solid = (c: () => PalCritter): PalStep => (_a, b) => (Math.hypot(b[0] - c().at[0], b[1] - c().at[1]) < c().r ? null : 0);
  const funOf = (pal: DogPal): string | undefined => (pal as unknown as { fun: { step: string } | null }).fun?.step;

  it('作品裡的生物：盯著看、慢慢靠近、保持一點距離伸長脖子聞、邀玩、繞一圈，再回去逛；不會撞上去、不會跑出範圍', () => {
    for (const seed of [3, 8, 19]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      let t = 0;
      let c = beast(0);
      const steps: string[] = [];
      const did = new Set<string>();
      let [closest, sniffGap, far] = [99, [99, 0], 0];
      const around = new Set<number>();
      for (; t < 70; t += DT) {
        c = beast(t);
        pal.step(DT, you, solid(() => c), THINGS, near(c));
        const f = funOf(pal);
        if (f && steps[steps.length - 1] !== f) steps.push(f);
        did.add(pal.seg.do + (pal.seg.reach ? '-reach' : ''));
        const gap = Math.hypot(pal.at[0] - c.at[0], pal.at[1] - c.at[1]) - c.r;
        closest = Math.min(closest, gap);
        if (f === 'nose' && pal.seg.do === 'sniff') sniffGap = [Math.min(sniffGap[0], gap), Math.max(sniffGap[1], gap)];
        if (f === 'circle') around.add(Math.round(Math.atan2(pal.at[0] - c.at[0], pal.at[1] - c.at[1]) / (Math.PI / 6)));
        far = Math.max(far, dist(pal, you));
      }
      expect(steps.slice(0, 6), `seed ${seed}`).toEqual(['watch', 'creep', 'nose', 'bow', 'circle', 'after']);
      expect(did.has('gaze') && did.has('bow') && did.has('sniff-reach')).toBe(true);
      // 聞的時候離牠身體 0.5～1.6 公尺（伸長脖子聞，不是貼上去）
      expect(sniffGap[0]).toBeGreaterThan(0.5);
      expect(sniffGap[1]).toBeLessThan(1.6);
      expect(closest).toBeGreaterThan(0.3);
      // 繞了大半圈
      expect(around.size).toBeGreaterThanOrEqual(6);
      expect(far).toBeLessThan(ROAM_M);
      // 看完回去逛，剛看過的這一隻一陣子內不會再去看
      expect(steps.filter((x) => x === 'watch').length).toBe(1);
      expect(pal.mode).not.toBe('play');
    }
  });
  it('很長的大生物（像苔蘚獸，身長 5 公尺）：身體擋路也找得到走得過去的地方，靠近聞、邀玩、繞著牠的身體跑，不會走進牠身體裡', () => {
    // 牠的頭朝著小法、沿著身體前後慢慢走（一秒不到 0.5 公尺）：當成圓的話要走去的地方在牠的頭裡面（2026-12-18 使用者說小法對苔蘚獸沒什麼興趣）
    const [BACK, NOSE, W] = [-2.6, 2.5, 0.55];
    const u: Pt = [-4 / Math.hypot(4, 6), -6 / Math.hypot(4, 6)];
    const big = (t: number): PalCritter => {
      const k = Math.sin(t / 3);
      const at: Pt = [4 + u[0] * k, 8 + u[1] * k];
      return { id: 'w3', kind: 'beast', at, z: 1.6, r: 1.6, body: { tail: [at[0] + u[0] * BACK, at[1] + u[1] * BACK], nose: [at[0] + u[0] * NOSE, at[1] + u[1] * NOSE], w: W } };
    };
    /** 離牠身體（長方形）多遠，在裡面是負的 */
    const gapTo = (c: PalCritter, p: Pt): number => {
      const [dx, dy] = [p[0] - c.at[0], p[1] - c.at[1]];
      const [along, across] = [dx * u[0] + dy * u[1], -dx * u[1] + dy * u[0]];
      const [ox, oy] = [Math.max(0, Math.abs(across) - W), Math.max(0, BACK - along, along - NOSE)];
      return ox || oy ? Math.hypot(ox, oy) : -1;
    };
    for (const seed of [3, 8, 19, 27]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      let c = big(0);
      const steps: string[] = [];
      let [closest, sniffGap] = [99, [99, 0]];
      const around = new Set<number>();
      for (let t = 0; t < 70; t += DT) {
        c = big(t);
        const now = c;
        pal.step(DT, you, (_a, q) => (gapTo(now, q) < 0 ? null : 0), THINGS, (at, r) => (Math.hypot(now.at[0] - at[0], now.at[1] - at[1]) <= r + 5 ? [now] : []));
        const f = funOf(pal);
        if (f && steps[steps.length - 1] !== f) steps.push(f);
        const gap = gapTo(c, pal.at);
        if (f) closest = Math.min(closest, gap);
        if (f === 'nose' && pal.seg.do === 'sniff') sniffGap = [Math.min(sniffGap[0], gap), Math.max(sniffGap[1], gap)];
        if (f === 'circle') around.add(Math.round(Math.atan2(pal.at[0] - c.at[0], pal.at[1] - c.at[1]) / (Math.PI / 6)));
      }
      expect(steps.slice(0, 4), `seed ${seed} ${steps.join(',')}`).toEqual(['watch', 'creep', 'nose', 'bow']);
      expect(steps, `seed ${seed}`).toContain('circle');
      expect(sniffGap[0], `seed ${seed}`).toBeGreaterThan(0.4);
      // 聞的時候不會離太遠（牠往前後走開一點，超過 2.4 公尺小法會再靠過去）
      expect(sniffGap[1], `seed ${seed}`).toBeLessThan(2.4);
      expect(closest, `seed ${seed}`).toBeGreaterThan(0.2);
      expect(around.size, `seed ${seed}`).toBeGreaterThanOrEqual(4);
    }
  });
  it('生物在走來走去：小法跟過去，靠近了就聞（不用剛好走到那一點）', () => {
    for (const seed of [2, 7, 13]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      let [creepAt, noseAt] = [-1, -1];
      for (let t = 0; t < 40 && noseAt < 0; t += DT) {
        // 繞半徑 3 公尺的圈，一秒約 1 公尺
        const c: PalCritter = { id: 'fox', kind: 'beast', at: [5 + 3 * Math.cos(t / 3), 5 + 3 * Math.sin(t / 3)], z: 0.5, r: 0.4 };
        pal.step(DT, you, open, undefined, near(c));
        if (funOf(pal) === 'creep' && creepAt < 0) creepAt = t;
        if (funOf(pal) === 'nose') noseAt = t;
      }
      expect(creepAt, `seed ${seed}`).toBeGreaterThan(0);
      expect(noseAt - creepAt, `seed ${seed}`).toBeLessThan(9);
    }
  });
  it('盯著看的時候頭轉過去、抬頭看牠的頭', () => {
    const { pal, you } = fed();
    seeded(pal, 5);
    const c: PalCritter = { id: 'w2', kind: 'beast', at: [-5, 5], z: 1.8, r: 0.8 };
    let best = { up: 0, look: 0 };
    for (let t = 0; t < 20 && funOf(pal) !== 'creep'; t += DT) {
      pal.step(DT, you, open, undefined, near(c));
      if (pal.seg.do === 'gaze' && pal.aimK > 0.9) {
        const q = palPose(pal);
        best = { up: Math.max(best.up, -q.nod), look: q.look };
      }
    }
    expect(best.up).toBeGreaterThan(8);
    // 牠在小法前面：頭不用轉太多
    expect(Math.abs(best.look)).toBeLessThan(30);
  });
  it('建造小幫手：開心地跑過去聞一聞，坐下來搖尾巴打招呼', () => {
    const { pal, you } = fed();
    seeded(pal, 4);
    const c: PalCritter = { id: 'helper', kind: 'helper', at: [7, -3], z: 0.5, r: 0.35 };
    const steps: string[] = [];
    let fast = 0;
    for (let t = 0; t < 30; t += DT) {
      pal.step(DT, you, open, undefined, near(c));
      const f = funOf(pal);
      if (f && steps[steps.length - 1] !== f) steps.push(f);
      if (f === 'run') fast = Math.max(fast, (pal as unknown as { v: number }).v);
    }
    expect(steps.slice(0, 4)).toEqual(['watch', 'run', 'nose', 'greet']);
    expect(fast).toBeGreaterThan(1.8);
  });
  it('看越多次越沒那麼好奇', () => {
    let [early, late] = [0, 0];
    for (const seed of [2, 9, 14, 31]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      let was = '';
      for (let t = 0; t < 900; t += DT) {
        const c = beast(t, [4, 3]);
        pal.step(DT, you, solid(() => c), THINGS, near(c));
        const f = funOf(pal) ?? '';
        if (f === 'watch' && was !== 'watch') t < 450 ? early++ : late++;
        was = f;
      }
    }
    expect(early).toBeGreaterThan(late);
    expect(late).toBeGreaterThan(0);
  });
  it('看到一半你走遠了：牠跟上來', () => {
    const { pal, you } = fed();
    seeded(pal, 6);
    const c = beast(0);
    for (let t = 0; t < 20 && funOf(pal) !== 'bow'; t += DT) pal.step(DT, you, open, undefined, near(c));
    expect(funOf(pal)).toBe('bow');
    walk(pal, you, [[-20, -8]], 2.2, open, undefined, near(c));
    for (let t = 0; t < 8; t += DT) pal.step(DT, you, open, undefined, near(c));
    expect(dist(pal, you)).toBeLessThan(ROAM_M);
  });
  it('記得逛過的地方：到沒去過的地方比較興奮、跑得多，逛的時候比較想去沒去過的地方', () => {
    // 記得這附近
    const home: string[] = [];
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) home.push(`${i},${j}`);
    const calm = fed();
    calm.pal.remember(home);
    seeded(calm.pal, 12);
    const wild = fed();
    seeded(wild.pal, 12);
    const moved = [0, 0];
    [calm, wild].forEach((g, k) => {
      let last = g.pal.at;
      for (let t = 0; t < 90; t += DT) {
        g.pal.step(DT, g.you, open, THINGS);
        moved[k] += Math.hypot(g.pal.at[0] - last[0], g.pal.at[1] - last[1]);
        last = g.pal.at;
      }
    });
    expect(calm.pal.excite).toBeLessThan(0.15);
    expect(wild.pal.excite).toBeGreaterThan(0.25);
    expect(moved[1]).toBeGreaterThan(moved[0] * 1.2);
    // 西邊（x < 0）都去過了：前 30 秒多半在東邊逛；東邊去過了：多半在西邊
    const eastShare = (known: 'west' | 'east'): number => {
      let [east, n] = [0, 0];
      for (const seed of [1, 5, 10, 21, 33, 47]) {
        const g = fed();
        const mem: string[] = [];
        for (let i = known === 'west' ? -4 : 0; i < (known === 'west' ? 0 : 4); i++) for (let j = -4; j <= 4; j++) mem.push(`${i},${j}`);
        g.pal.remember(mem);
        seeded(g.pal, seed);
        for (let t = 0; t < 30; t += DT) {
          g.pal.step(DT, g.you, open);
          n++;
          if (g.pal.at[0] > 0) east++;
        }
      }
      return east / n;
    };
    expect(eastShare('west')).toBeGreaterThan(0.7);
    expect(eastShare('east')).toBeLessThan(0.4);
  });
  it('記得的地方可以存起來、放回去；太多了忘掉最舊的', () => {
    const { pal, you } = fed();
    pal.remember(Array.from({ length: 700 }, (_, i) => `${i},0`));
    expect(pal.memory().length).toBe(600);
    expect(pal.memory()[0]).toBe('100,0');
    pal.step(DT, you, open);
    expect(pal.memory()[pal.memory().length - 1]).toBe(cellOf(pal.at));
    expect(cellOf([CELL_M * 2 + 0.1, -0.1])).toBe('2,-1');
  });
});

describe('跟著你的小法抬腳尿尿（2026-12-21 使用者說加）', () => {
  /** 附近只有一種東西（散在四周），每個都是 kind */
  const only = (kind: SpotKind) => (at: Pt, r: number): Array<{ at: Pt; kind: SpotKind }> =>
    ([[4, 3], [-3, 6], [2, 9], [-6, 4], [6, -5], [-7, -2], [0, 8], [5, 7]] as Pt[]).filter((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= r).map((p) => ({ at: p, kind }));
  /** 離 p 最近的那個東西（聞的那個） */
  const nearest = (p: Pt, kind: SpotKind): Pt => only(kind)(p, 99).map((x) => x.at).sort((a, b) => Math.hypot(a[0] - p[0], a[1] - p[1]) - Math.hypot(b[0] - p[0], b[1] - p[1]))[0];
  /** 你站著 dur 秒：聞了幾次、尿了幾次 */
  const watch = (kind: SpotKind, seed: number, dur = 600) => {
    const { pal, you } = fed();
    seeded(pal, seed);
    let [sniffs, pees] = [0, 0];
    let last = '';
    const peeTimes: number[] = [];
    for (let t = 0; t < dur; t += DT) {
      pal.step(DT, you, open, only(kind));
      const d = pal.seg.do;
      if (d !== last) {
        if (d === 'sniff' && pal.mode === 'nose') sniffs++;
        if (d === 'pee') {
          pees++;
          peeTimes.push(t);
        }
        last = d;
      }
    }
    return { sniffs, pees, peeTimes };
  };
  it('聞完路燈常常尿，樹少一點，其他的東西不尿；剛尿過的不尿', () => {
    const rate = (kind: SpotKind): number => {
      let [s, p] = [0, 0];
      for (const seed of [3, 5, 7, 11, 13, 17]) {
        const w = watch(kind, seed);
        [s, p] = [s + w.sniffs, p + w.pees];
        for (let k = 1; k < w.peeTimes.length; k++) expect(w.peeTimes[k] - w.peeTimes[k - 1]).toBeGreaterThanOrEqual(45);
      }
      expect(s).toBeGreaterThan(20);
      return p / s;
    };
    const [lamp, tree, other] = (['lamp', 'tree', 'other'] as const).map(rate);
    expect(other).toBe(0);
    expect(lamp).toBeGreaterThan(0.05);
    expect(tree).toBeGreaterThan(0);
    expect(tree).toBeLessThan(lamp);
  });
  it('轉身讓它在身體旁邊，抬靠近它那一邊的後腳；尿完照樣去逛', () => {
    let checked = 0;
    for (const seed of [3, 5, 7]) {
      const { pal, you } = fed();
      seeded(pal, seed);
      let sniffAt: Pt | null = null;
      let after = '';
      let peeing = false;
      for (let t = 0; t < 400; t += DT) {
        pal.step(DT, you, open, only('lamp'));
        if (pal.seg.do === 'sniff' && pal.mode === 'nose') sniffAt = nearest(pal.at, 'lamp');
        if (pal.seg.do === 'pee' && !peeing && after === '' && sniffAt) peeing = true;
        // 抬腳的時候（轉完了）：東西在旁邊、靠近抬起來那隻腳
        if (peeing && pal.seg.do === 'pee' && pal.e > (pal.seg.turn ? pal.seg.turn[0] + pal.seg.turn[1] : (pal.seg.rise ?? 0)) + 1000 && sniffAt) {
          const h = (pal.heading * Math.PI) / 180;
          const v: Pt = [sniffAt[0] - pal.at[0], sniffAt[1] - pal.at[1]];
          const fwd = v[0] * Math.sin(h) + v[1] * Math.cos(h);
          const left = -(v[0] * Math.cos(h) - v[1] * Math.sin(h));
          // 在身體中間後面一點、旁邊 0.2～0.6 公尺（後腳旁邊）
          expect(fwd).toBeLessThan(0.05);
          expect(fwd).toBeGreaterThan(-0.3);
          expect(Math.sign(left)).toBe(pal.seg.pee);
          expect(Math.abs(left)).toBeGreaterThan(0.2);
          expect(Math.abs(left)).toBeLessThan(0.6);
          expect(palPose(pal).pee * (pal.seg.pee ?? 0)).toBeGreaterThan(0.8);
          checked++;
          peeing = false;
          after = 'wait';
        }
        if (after === 'wait' && pal.seg.do !== 'pee') after = pal.seg.do;
      }
      if (after) expect(['walk', 'trot', 'run', 'sniff', 'stand', 'idle', 'gaze', 'sit', 'lie', 'bow']).toContain(after);
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('扣上牽繩（2026-12-29 使用者說「使用後 小法只能在在牽繩範圍走動」）', () => {
  /** 牽著：吃完坐在你面前，扣上 */
  const tied = (seed: number, step = open): { pal: DogPal; you: PalYou } => {
    const g = fed(step);
    seeded(g.pal, seed);
    g.pal.clip(true, g.you);
    for (let t = 0; t < 4 && !g.pal.leash; t += DT) g.pal.step(DT, g.you, step);
    expect(g.pal.leash).toBe(true);
    return g;
  };
  it('你站著：牠在牽繩範圍裡走走、聞東西、坐著看你，不會超過；解開就跑出去逛', () => {
    let [sniffs, spots] = [0, 0];
    let wide = 0;
    for (const seed of [3, 8, 15]) {
      const { pal, you } = tied(seed);
      const cells = new Set<string>();
      let was = '';
      for (let t = 0; t < 90; t += DT) {
        const at: Pt = [...pal.at];
        pal.step(DT, you, open, () => [{ at: [1.6, 1.2], kind: 'other' }, { at: [-1.2, -1.7], kind: 'other' }, { at: [5, 5], kind: 'other' }]);
        expect(dist(pal, you)).toBeLessThanOrEqual(LEASH_M + 1e-6);
        // 不會一下子跳到別的地方、不會從你身上走過去
        expect(Math.hypot(pal.at[0] - at[0], pal.at[1] - at[1])).toBeLessThan(0.09);
        expect(dist(pal, you)).toBeGreaterThan(0.35);
        cells.add(pal.at.map((v) => Math.round(v / 0.7)).join());
        if (pal.seg.do === 'sniff' && was !== 'sniff') sniffs++;
        was = pal.seg.do;
      }
      spots += cells.size;
      pal.clip(false, you);
      for (let t = 0; t < 60; t += DT) {
        pal.step(DT, you, open, THINGS);
        wide = Math.max(wide, dist(pal, you));
      }
    }
    expect(sniffs).toBeGreaterThan(3);
    expect(spots).toBeGreaterThan(18);
    expect(wide).toBeGreaterThan(4);
  });
  it('你走、跑、轉彎：牠跟在旁邊，牽繩拉直了輕輕被帶著走，不會落後', () => {
    for (const speed of [1.2, 2.2, 5.5]) {
      const { pal, you } = tied(5);
      let [n, near, last] = [0, 0, [...pal.at] as Pt];
      walk(pal, you, [[0, 12], [9, 14], [9, 2], [-4, 2]], speed, open, (d) => {
        expect(d).toBeLessThanOrEqual(LEASH_M + 1e-6);
        expect(Math.hypot(pal.at[0] - last[0], pal.at[1] - last[1])).toBeLessThan((speed * 1.35 + 4.5) * DT * 1.3);
        last = [...pal.at];
        n++;
        if (d < LEASH_M - 0.05) near++;
      });
      // 大部分時間繩子是鬆的（不是一路被拖著）
      expect([speed, near / n > 0.6]).toEqual([speed, true]);
    }
  });
  it('離你很遠的時候按：先跑回來，走到繩子長度內才扣上；還在吃的時候扣不上', () => {
    const { pal, you } = fed();
    pal.at = [7, 6];
    pal.clip(true, you);
    expect([pal.leash, pal.calling]).toEqual([false, true]);
    let t = 0;
    for (; t < 10 && !pal.leash; t += DT) pal.step(DT, you, open, THINGS);
    expect(pal.leash).toBe(true);
    expect(t).toBeLessThan(6);
    const g = start();
    expect(g.pal.clippable).toBe(false);
    g.pal.clip(true, g.you);
    expect([g.pal.leash, g.pal.calling]).toEqual([false, false]);
  });
  it('有牆的時候不穿牆；瞬間移動了還是在牽繩範圍裡', () => {
    const { pal, you } = tied(11, wall);
    walk(pal, you, [[0, 5], [9.5, 5], [9.5, 8], [2, 8]], 2.2, wall, (d) => expect(d).toBeLessThan(LEASH_M + 1.3));
    wait(pal, you, 2, wall);
    expect(dist(pal, you)).toBeLessThanOrEqual(LEASH_M + 1e-6);
    expect(pal.at[1]).toBeGreaterThan(6);
    you.at = [60, 60];
    pal.step(DT, you, open);
    expect(dist(pal, you)).toBeLessThanOrEqual(LEASH_M + 1e-6);
  });
  it('看到遠的生物：站著盯著看，不會衝過去', () => {
    const { pal, you } = tied(6);
    const life: PalLife = (at, r) => (Math.hypot(at[0], at[1] - 7) < r ? [{ id: 'w1', kind: 'beast', at: [0, 7], z: 0.6, r: 0.5 }] : []);
    let watched = 0;
    for (let t = 0; t < 40; t += DT) {
      pal.step(DT, you, open, undefined, life);
      expect(dist(pal, you)).toBeLessThanOrEqual(LEASH_M + 1e-6);
      if (pal.playing?.endsWith('watch')) watched += DT;
    }
    expect(watched).toBeGreaterThan(2);
  });
  it('牠帶路的時候一樣扣著：走在前面，拉直了等你', () => {
    const { pal, you } = tied(9);
    pal.lead = true;
    let gone = 0;
    for (let t = 0; t < 60; t += DT) {
      const d: Pt = [pal.at[0] - you.at[0], pal.at[1] - you.at[1]];
      const l = Math.hypot(...d);
      const v = 2.2 * Math.max(0, Math.min(1, (l - 1.55) / 0.4));
      you.vel = l > 1e-3 ? [(d[0] / l) * v, (d[1] / l) * v] : [0, 0];
      you.at = [you.at[0] + you.vel[0] * DT, you.at[1] + you.vel[1] * DT];
      pal.step(DT, you, open, THINGS);
      expect(dist(pal, you)).toBeLessThanOrEqual(LEASH_M + 1e-6);
      gone = Math.max(gone, Math.hypot(you.at[0], you.at[1]));
    }
    expect(gone).toBeGreaterThan(4);
  });
});

describe('牽著小法搭飛船', () => {
  const aboard = (): { pal: DogPal; you: PalYou } => {
    const g = fed();
    // 走近再扣上
    walk(g.pal, g.you, [[g.pal.at[0] * 0.6, g.pal.at[1] * 0.6]], 1, open);
    g.pal.clip(true, g.you);
    wait(g.pal, g.you, 3, open);
    expect(g.pal.leash).toBe(true);
    g.pal.board();
    return g;
  };
  it('跳上去坐好，跟著船的座位走，不會自己亂跑', () => {
    const { pal } = aboard();
    pal.ride(DT, [1, 1], 2, 40);
    expect(pal.seg.do).toBe('run');
    for (let t = 0; t < HOP_MS / 1000 + 0.1; t += DT) pal.ride(DT, [1, 1], 2, 40);
    expect(pal.seg.do).toBe('sit');
    for (let i = 0; i < 600; i++) pal.ride(DT, [i, 2 * i], 2 + i * 0.1, i % 360);
    expect(pal.seg.do).toBe('sit');
    expect([pal.at, Math.round(pal.z * 10) / 10, pal.heading, pal.turn]).toEqual([[599, 1198], 61.9, 239, null]);
    expect(palPose(pal).sit).toBeCloseTo(1);
    expect(pal.leash).toBe(true);
  });
  it('你下船牠也跳下來：站在你旁邊、還牽著、照樣跟著你走', () => {
    const { pal, you } = aboard();
    for (let i = 0; i < 300; i++) pal.ride(DT, [i, 0], 50, 90);
    [you.at, you.z] = [[300, 4], 0];
    pal.alight(you, open);
    const gap = (): number => Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1]);
    expect(pal.z).toBe(0);
    expect(gap()).toBeLessThan(LEASH_M);
    expect(gap()).toBeGreaterThan(0.6);
    walk(pal, you, [[300, 24], [310, 24]], 1.4, open, (d) => expect(d).toBeLessThanOrEqual(LEASH_M + 0.01));
    expect(pal.leash).toBe(true);
    // 旁邊都站不了：先跟你站在一起
    pal.board();
    pal.ride(DT, [400, 0], 80, 0);
    [you.at, you.z] = [[400, 0], 3];
    pal.alight(you, () => null);
    expect([pal.at, pal.z]).toEqual([[400, 0], 3]);
  });
});
