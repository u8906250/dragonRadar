import { describe, expect, it } from 'vitest';
import { BuildSolids, expandParts, floating, footprint, freeFor, parseParts, trisOf, type BuildPart } from '../src/woof-build';
import { along, applyMat, creatureNotes, feetOf, nowOf, ontoSkin, poseOf, reachOf, skeletonOf, skinDist, skinOf, strideOf, territory, tourOf, type Creature } from '../src/woof-creature';

const dog = (): Creature => ({
  bones: [
    { n: 'hips', p: [0, -0.4, 0.6], r: 0.25 },
    { n: 'chest', to: 'hips', p: [0, 0.3, 0.62], r: 0.28 },
    { n: 'neck', to: 'chest', p: [0, 0.6, 0.85], r: 0.16, role: 'head' },
    { n: 'head', to: 'neck', p: [0, 0.8, 1.05], r: 0.2 },
    { n: 'arm', to: 'chest', p: [0.18, 0.3, 0.5], r: 0.14, role: 'leg', mirror: true },
    { n: 'elbow', to: 'arm', p: [0.2, 0.26, 0.28], r: 0.08 },
    { n: 'paw', to: 'elbow', p: [0.2, 0.32, 0.08], r: 0.08 },
    { n: 'thigh', to: 'hips', p: [0.18, -0.4, 0.5], r: 0.16, role: 'leg', mirror: true },
    { n: 'foot', to: 'thigh', p: [0.2, -0.4, 0.08], r: 0.08 },
    { n: 'tail', to: 'hips', p: [0, -0.8, 0.8], r: 0.08, role: 'tail' },
  ],
  eyes: { to: 'head', at: [0.1, 1, 1.1], r: 0.03 },
  roam: 5,
});
const part = (life: Creature, more: Partial<BuildPart> = {}): BuildPart => ({ s: 'creature', at: [0, 0, 0], life, ...more });
const first = (...parts: BuildPart[]): string => {
  const r = parseParts(parts);
  return 'errors' in r ? r.errors.join('\n') : '';
};

describe('生物：格式', () => {
  it('對的收下；佔的地是整個地盤', () => {
    const r = parseParts([part(dog())]);
    if ('errors' in r) throw new Error(r.errors.join());
    const p = expandParts(r.parts);
    expect(Math.max(...footprint(p).map((q) => Math.hypot(...q)))).toBeCloseTo(territory(dog()), 3);
    expect(trisOf(p[0])).toBeGreaterThan(9000);
    // 存起來再讀一次一樣
    expect(parseParts(JSON.parse(JSON.stringify(r.parts)))).toEqual(r);
  });
  it('不對的說哪裡不對', () => {
    const bad = (f: (c: Creature) => void): string => {
      const c = dog();
      f(c);
      return first(part(c));
    };
    expect(bad((c) => (c.bones[2].to = 'nobody'))).toContain('life.bones[2]: to must be');
    expect(bad((c) => (c.bones[1].n = 'hips'))).toContain('already a bone called hips');
    expect(bad((c) => c.bones.splice(8, 1))).toContain('needs at least two bones');
    expect(bad((c) => (c.bones[6].p = [0.2, 0.3, -0.4]))).toContain('below its feet');
    expect(bad((c) => (c.eyes = { to: 'head', at: [0, 0, 0], r: 9 }))).toContain('life.eyes');
    expect(bad((c) => (c.on = [{ to: 'head', s: 'box', at: [0, 0, 0] }]))).toContain('life.on[0]: size is required');
    expect(bad((c) => (c.roam = 99))).toContain('life.roam must be 0–60');
    expect(bad((c) => Object.assign(c, { wings: 2 }))).toContain('unknown field wings');
    expect(first(part(dog()), part(dog(), { at: [9, 0, 0] }))).toBe('');
    expect(first(...Array.from({ length: 11 }, (_, k) => part(dog(), { at: [k * 4, 0, 0] })))).toContain('at most 10 creatures');
    expect(first(part(dog(), { ring: { n: 3, r: 2 } }))).toContain('a creature has no ring');
    expect(first({ s: 'box', at: [0, 0, 0], size: [1, 1, 1], life: dog() })).toContain('life is only for');
    // 地盤超出作品
    expect(first(part(dog(), { at: [260, 0, 0] }))).toContain('from the centre');
  });
  it('飄著的不算浮在半空', () => {
    const ghost: Creature = { bones: [{ n: 'a', p: [0, 0, 2], r: 0.4 }, { n: 'b', to: 'a', p: [0, 0.4, 2], r: 0.3 }] };
    expect(floating(expandParts([part(ghost)]))).toEqual([]);
    expect(skeletonOf(ghost).floats).toBe(true);
  });
});

describe('生物：皮', () => {
  it('左右都有；接在左右都有的後面的自己就有', () => {
    const { nodes, legs } = skeletonOf(dog());
    expect(nodes.map((q) => q.name)).toContain("paw'");
    const l = nodes.find((q) => q.name === "paw'")!;
    expect([l.p[0], nodes[l.parent].name]).toEqual([-0.2, "elbow'"]);
    expect(legs.map((q) => q.phase).sort()).toEqual([0, 0.25, 0.5, 0.75]);
  });
  it('一整張、沒有破洞，朝外；每一點都在表面上、跟著的骨頭加起來是 1', () => {
    const c = dog();
    const s = skinOf(c, '#88aa66', 3000);
    const edge = new Map<string, number>();
    for (let i = 0; i < s.idx.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const [a, b] = [s.idx[i + k], s.idx[i + ((k + 1) % 3)]];
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        edge.set(key, (edge.get(key) ?? 0) + (a < b ? 1 : -1));
      }
    expect([...edge.values()].filter(Boolean)).toHaveLength(0);
    // 體積是正的：三角形朝外
    let vol = 0;
    const at = (v: number): number[] => [...s.pos.slice(v * 3, v * 3 + 3)];
    for (let i = 0; i < s.idx.length; i += 3) {
      const [a, b, d] = [at(s.idx[i]), at(s.idx[i + 1]), at(s.idx[i + 2])];
      vol += (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6;
    }
    expect(vol).toBeGreaterThan(0.1);
    for (let v = 0; v < s.pos.length / 3; v += 37) {
      expect(Math.abs(skinDist(c, at(v) as [number, number, number]))).toBeLessThan(s.cell);
      expect(s.weight.slice(v * 4, v * 4 + 4).reduce((a, b) => a + b)).toBeCloseTo(1, 4);
    }
  });
  it('眼睛自己貼到皮上；長在外面、埋在裡面的提醒', () => {
    const c = dog();
    expect(Math.abs(skinDist(c, ontoSkin(c, [0.2, 1.2, 1.2]).p))).toBeLessThan(0.005);
    expect(creatureNotes(c)).toEqual([]);
    c.on = [
      { to: 'head', s: 'box', at: [0, 0.8, 1.6], size: [0.1, 0.1, 0.1] },
      { to: 'chest', s: 'ball', at: [0, 0.3, 0.6], size: [0.05, 0.05, 0.05] },
    ];
    expect(creatureNotes(c).map((n) => n.slice(0, 18))).toEqual(['life.on[0] (box) s', 'life.on[1] (ball) ']);
  });
});

describe('生物：走路、姿勢', () => {
  const c = dog();
  const sk = skeletonOf(c);
  const tour = tourOf(c, sk, 7, () => true);
  const day = Date.UTC(2026, 11, 16, 2);
  it('不出地盤，頭尾接得起來，一圈剛好分得完醒著的時間', () => {
    expect(tour.length).toBeGreaterThan(8);
    expect(Math.max(...tour.pts.map((p) => Math.hypot(...p)))).toBeLessThanOrEqual(5);
    const [a, b] = [along(tour, 0), along(tour, tour.length)];
    expect(Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1])).toBeLessThan(1e-6);
    expect(Math.cos(a.yaw - b.yaw)).toBeCloseTo(1, 6);
    expect((16 * 3600) / tour.period).toBeCloseTo(Math.round((16 * 3600) / tour.period), 6);
  });
  it('每個人看到的一樣；不會忽然跳走', () => {
    expect(tourOf(c, sk, 7, () => true)).toEqual(tour);
    let last = along(tour, nowOf(c, tour, day).s).p;
    for (let i = 1; i < 6000; i++) {
      const p = along(tour, nowOf(c, tour, day + i * 100).s).p;
      expect(Math.hypot(p[0] - last[0], p[1] - last[1])).toBeLessThan(0.15);
      last = p;
    }
  });
  it('踩著的腳不滑', () => {
    let n = 0;
    for (let i = 0; i < 4000; i++) {
      const [a, b] = [nowOf(c, tour, day + i * 50), nowOf(c, tour, day + i * 50 + 50)];
      if (a.go < 1 || b.go < 1) continue;
      const [f, g] = [feetOf(sk, tour, a), feetOf(sk, tour, b)];
      f.forEach((q, k) => {
        if (q.lift > 1e-6 || g[k].lift > 1e-6) return;
        n++;
        expect(Math.hypot(q.p[0] - g[k].p[0], q.p[1] - g[k].p[1])).toBeLessThan(1e-9);
      });
    }
    expect(n).toBeGreaterThan(100);
  });
  it('晚上在家睡，早上六點起來；夜行的反過來，不睡的不睡', () => {
    const at = (h: number, sleep?: Creature['sleep']) => nowOf({ ...c, sleep }, tourOf({ ...c, sleep }, sk, 7, () => true), Date.UTC(2026, 11, 16, h - 8));
    expect(at(23)).toMatchObject({ s: 0, go: 0, lie: 1, sleep: 1 });
    expect(at(3).sleep).toBe(1);
    expect(at(10).sleep).toBe(0);
    expect(at(10, 'day').sleep).toBe(1);
    expect(at(23, 'day').sleep).toBe(0);
    expect(at(3, 'never').sleep).toBe(0);
  });
  it('站著腳在地上；趴下來肚子貼地、頭放下；看你的時候抬起來', () => {
    const rc = reachOf(sk);
    const now = { s: 0, go: 0, lie: 0, graze: 0, idle: 0, sleep: 0 };
    const z = (pose: ReturnType<typeof poseOf>, name: string): number => {
      const i = sk.nodes.findIndex((q) => q.name === name);
      return applyMat(pose.rigid[i], sk.nodes[i].p)[2] - sk.nodes[i].r;
    };
    const stand = poseOf(sk, rc, { t: 0, now, stride: strideOf(sk, tour) });
    for (const f of ['paw', "paw'", 'foot', "foot'"]) expect(z(stand, f)).toBeCloseTo(0, 5);
    const sleep = poseOf(sk, rc, { t: 0, now: { ...now, lie: 1, sleep: 1 } });
    expect(Math.abs(z(sleep, 'hips'))).toBeLessThan(0.06);
    expect(z(sleep, 'head')).toBeGreaterThan(-0.08);
    expect(z(sleep, 'head')).toBeLessThan(0.3);
    expect(sleep.shut).toBe(1);
    const woken = poseOf(sk, rc, { t: 0, now: { ...now, lie: 1, sleep: 1 }, look: { yaw: 0, up: 0.3, k: 1 } });
    expect(z(woken, 'head')).toBeGreaterThan(z(sleep, 'head') + 0.1);
    expect(woken.shut).toBeLessThan(0.5);
    for (const m of [...sleep.skin, ...woken.skin]) expect(m.every(Number.isFinite)).toBe(true);
  });
  it('繞開地盤裡的石頭和水；塞滿了就待在原地', () => {
    const rocks: BuildPart[] = [part(c), { s: 'box', at: [2.5, 0, 0], size: [1.5, 1.5, 1] }, { s: 'prism', at: [-3, 1, -0.2], size: [1, 1, 0.22], mat: 'water', pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]] }];
    const ps = expandParts(rocks);
    const solids = new BuildSolids(ps);
    const free = freeFor(ps[0], solids);
    const t = tourOf(c, sk, 3, free);
    expect(t.length).toBeGreaterThan(3);
    for (const p of t.pts) expect(solids.at(...p)).toEqual([]);
    expect(tourOf(c, sk, 3, () => false).length).toBe(0);
    expect(nowOf(c, tourOf(c, sk, 3, () => false), day).go).toBe(0);
  });
});
