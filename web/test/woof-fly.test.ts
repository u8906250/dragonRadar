import { describe, expect, it } from 'vitest';
import { CRAFT_MAX, craftOf, expandParts, mateSpot, parseBuild, pilotBlocked, type BuildPart, type Craft } from '../src/woof-build';
import { CEILING_M, craftHome, craftLocal, craftPoint, FLY_FAST, flyCam, flyStep, flyZoom, getOffSpot, homeStep, PARK_TOP_M, type Fly, type FlyStep, type Sky } from '../src/woof-fly';
import type { Pt } from '../src/woof-land';

/** 小飛船：船身 3×7 公尺，駕駛座在前面、面向前面 */
const SHIP: BuildPart[] = [
  { s: 'box', at: [0, 0, 0.2], size: [3, 7, 0.5], mat: 'wood' },
  { s: 'box', at: [0, 1.5, 0.7], size: [0.8, 0.7, 0.45], mat: 'wood', pilot: true },
  { s: 'ball', at: [0, 0, 3.4], size: [4, 9, 3.4], mat: 'cloth', solid: false },
  { s: 'box', at: [0, 0, -0.5], size: [14, 14, 0.6], mat: 'stone', stay: true },
];
const ship = craftOf(expandParts(SHIP))!;
const build = (parts: unknown[]): ReturnType<typeof parseBuild> => parseBuild({ name: '小飛船', lat: 25.05, lng: 121.56, parts });

const open: Sky = { ground: () => 0, solids: () => [], park: () => false, inside: () => true };
const at = (o: Partial<Fly> = {}): Fly => ({ at: [0, 0], z: 0, h: 0, v: 0, up: 0, turn: 0, ...o });
const fly = (f: Fly, ctl: { gas?: number; turn?: number; lift?: number }, s: number, sky = open, max = 50 / 3.6, dt = 1 / 60, each?: (q: FlyStep) => void): FlyStep => {
  let q = flyStep(f, ship, { gas: 0, turn: 0, lift: 0, ...ctl }, 0, max, sky);
  for (let t = 0; t < s; t += dt) {
    q = flyStep(q, ship, { gas: 0, turn: 0, lift: 0, ...ctl }, dt, max, sky);
    each?.(q);
  }
  return q;
};

describe('可以駕駛的作品', () => {
  it('有駕駛座就能開：座位、大小、往前的方向；留在原地的平台不算', () => {
    expect(ship.seat).toEqual([0, 1.5, 1.15]);
    expect(ship.box).toEqual([-2, -4.5, 2, 4.5]);
    expect([ship.lo, ship.hi]).toEqual([0.2, 6.8]);
    expect(ship.probe.length).toBeGreaterThan(8);
    expect(ship.probe.length).toBeLessThan(40);
    expect(craftOf(expandParts([SHIP[0]]))).toBeNull();
    const r = build(SHIP);
    expect('build' in r && r.build.parts.map((p) => [p.pilot ?? false, p.stay ?? false])).toEqual([[false, false], [true, false], [false, false], [false, true]]);
  });
  it('太大、兩個駕駛座、有生物、埋在地下的說哪裡不對', () => {
    const errs = (parts: unknown[]): string => {
      const r = build(parts);
      return 'errors' in r ? r.errors.join('\n') : '';
    };
    expect(errs(SHIP)).toBe('');
    expect(errs([...SHIP, { s: 'box', at: [0, 0, 1], size: [CRAFT_MAX.long + 1, 1, 0.1] }])).toContain(`max ${CRAFT_MAX.long}`);
    expect(errs([SHIP[0], { ...SHIP[1], rep: { n: 2, d: [1, 0, 0] } }])).toContain('one pilot seat');
    expect(errs([...SHIP, { s: 'box', at: [0, 0, -1], size: [1, 1, 1] }])).toContain('above the ground');
    expect(errs([{ ...SHIP[1], s: 'ball' }])).toContain('pilot is only for a seat');
    expect(errs([{ ...SHIP[1], pitch: 10 }])).toContain('level');
    const life = { bones: [{ n: 'a', p: [0, 0, 0.3], r: 0.2 }, { n: 'b', to: 'a', p: [0, 0.3, 0.3], r: 0.2 }] };
    expect(errs([...SHIP, { s: 'creature', at: [5, 5, 0], life }])).toContain('cannot have creatures');
  });
  it('駕駛座前面有牆擋住視線會說，玻璃不算', () => {
    expect(pilotBlocked(expandParts(SHIP))).toBeNull();
    const wall: BuildPart = { s: 'box', at: [0, 2.5, 0.7], size: [2, 0.1, 2], mat: 'wood' };
    expect(pilotBlocked(expandParts([...SHIP, wall]))).toMatchObject({ part: 4 });
    expect(pilotBlocked(expandParts([...SHIP, { ...wall, mat: 'glass' }]))).toBeNull();
    // 座位轉向後面：看的是後面
    expect(pilotBlocked(expandParts([SHIP[0], { ...SHIP[1], turn: 180 }, wall]))).toBeNull();
  });
  it('停在原地的位置、座標換過去再換回來一樣', () => {
    const parts: BuildPart[] = [{ s: 'box', at: [2, 3, 0], size: [2, 4, 1], pilot: true, turn: 90 }];
    const c = craftOf(expandParts(parts))!;
    const home = craftHome(c, [100, 50], 30, 7);
    // 作品朝 30 度、座位再轉 90 度：往 120 度飛
    expect((home.h * 180) / Math.PI).toBeCloseTo(120);
    const a = (30 * Math.PI) / 180;
    const p = craftPoint(c, home, [0, 0]);
    expect(p[0]).toBeCloseTo(100);
    expect(p[1]).toBeCloseTo(50);
    const q = craftPoint(c, home, [0, 1]);
    expect([q[0] - 100, q[1] - 50].map((v) => +v.toFixed(6))).toEqual([Math.sin(a), Math.cos(a)].map((v) => +v.toFixed(6)));
    expect(craftLocal(c, home, craftPoint(c, home, [1.2, -3.4])).map((v) => +v.toFixed(6))).toEqual([1.2, -3.4]);
  });
});

describe('怎麼飛', () => {
  it('往前推自己升起來、加到調好的速度；放開慢慢停在半空，不會掉下來', () => {
    const a = fly(at({ z: -0.2 }), { gas: 1 }, 8);
    expect(a.v).toBeCloseTo(50 / 3.6);
    expect(a.gap).toBeGreaterThan(1.8);
    expect(a.gap).toBeLessThan(4);
    expect(a.at[1]).toBeGreaterThan(70);
    expect(Math.abs(a.at[0])).toBeLessThan(1e-6);
    const b = fly(a, {}, 6);
    expect([b.v, b.up]).toEqual([0, 0]);
    expect(b.z).toBeCloseTo(a.z, 1);
    expect(fly(b, {}, 10).z).toBeCloseTo(b.z);
  });
  it('往右推往右轉；倒退慢慢的', () => {
    const a = fly(at({ z: 20 }), { gas: 1, turn: 1 }, 1);
    expect(a.h).toBeGreaterThan(0.5);
    expect(a.at[0]).toBeGreaterThan(0);
    const b = fly(at({ z: 20 }), { gas: -1 }, 5);
    expect(b.v).toBeCloseTo(-6);
    expect(b.at[1]).toBeLessThan(-15);
  });
  it('一直往上到離地 300 公尺；往下慢慢降到地上，最後很輕', () => {
    const a = fly(at(), { lift: 1 }, 60);
    expect(a.alt).toBeGreaterThan(CEILING_M - 3);
    expect(a.alt).toBeLessThanOrEqual(CEILING_M + 0.1);
    let last = 0;
    const b = fly(a, { lift: -1 }, 60, open, 14, 1 / 60, (q) => {
      if (!q.down) last = q.up;
    });
    expect(b.down).toBe(true);
    expect(b.z + ship.lo).toBeCloseTo(0);
    expect(last).toBeGreaterThan(-1);
  });
  it('地面升高（上山）跟著升上去，不會鑽進地裡', () => {
    const hill: Sky = { ...open, ground: (p) => Math.max(0, (p[1] - 30) * 0.6) };
    fly(at({ z: 3 }), { gas: 1 }, 12, hill, FLY_FAST, 1 / 30, (q) => expect(q.gap).toBeGreaterThanOrEqual(-1e-6));
  });
  const block = (x0: number, y0: number, x1: number, y1: number, top: number): Sky => ({ ...open, solids: (p) => (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 ? [[-100, top]] : []) });
  it('正面撞到房子停住；斜斜的沿著牆滑過去；一秒只有 10 格也不會穿過去', () => {
    const wall = block(-200, 40, 200, 60, 30);
    for (const dt of [1 / 60, 0.1]) {
      let hit = false;
      const a = fly(at({ z: 10 }), { gas: 1 }, 10, wall, FLY_FAST, dt, (q) => {
        hit ||= q.hit === 'wall';
        expect(q.at[1]).toBeLessThan(40);
      });
      expect(hit).toBe(true);
      expect(a.at[1]).toBeGreaterThan(30);
      expect(Math.abs(a.v)).toBeLessThan(3);
      const s = fly(at({ z: 10, h: 0.9 }), { gas: 1 }, 10, wall, FLY_FAST, dt, (q) => expect(q.at[1]).toBeLessThan(40));
      expect(s.at[0]).toBeGreaterThan(60);
    }
  });
  it('比房子高就飛得過去；可以停在屋頂上', () => {
    const wall = block(-200, 40, 200, 60, 30);
    expect(fly(at({ z: 32 }), { gas: 1 }, 8, wall, FLY_FAST).at[1]).toBeGreaterThan(80);
    const roof = fly(at({ at: [0, 50], z: 40 }), { lift: -1 }, 20, wall);
    expect(roof.down).toBe(true);
    expect(roof.z + ship.lo).toBeCloseTo(30);
  });
  it('國館上空要夠高才飛得過去，在上面降不下來', () => {
    const park: Sky = { ...open, park: (p) => p[1] > 40 && p[1] < 400 };
    const low = fly(at({ z: 10 }), { gas: 1 }, 10, park);
    expect(low.at[1]).toBeLessThanOrEqual(40);
    const high = fly(at({ z: PARK_TOP_M + 3 }), { gas: 1 }, 8, park);
    expect(high.at[1]).toBeGreaterThan(60);
    const down = fly(high, { lift: -1 }, 20, park);
    expect([down.down, down.park]).toEqual([false, true]);
    expect(down.z + ship.lo).toBeCloseTo(PARK_TOP_M);
  });
  it('範圍外面飛不出去；一開始就卡著的出得來', () => {
    const edge: Sky = { ...open, inside: (p) => p[1] < 100 };
    expect(fly(at({ z: 20 }), { gas: 1 }, 20, edge, FLY_FAST).at[1]).toBeLessThan(100);
    const stuck = block(-1, 2, 1, 6, 30);
    expect(fly(at({ z: 1 }), { gas: -1 }, 6, stuck).at[1]).toBeLessThan(-15);
    expect(fly(at({ z: 1 }), { lift: 1 }, 6, stuck).z).toBeGreaterThan(30);
  });
});

describe('下來、回家、鏡頭', () => {
  it('下來站在外面、離座位近的那一邊；四周站不住就下不來', () => {
    const p = getOffSpot({ at: [10, 10], z: 0, h: 0 }, ship, () => 0)!;
    const l = craftLocal(ship, { at: [10, 10], z: 0, h: 0 }, p);
    expect(Math.abs(l[0])).toBeGreaterThan(2.5);
    expect(Math.hypot(p[0] - 10, p[1] - 11.5)).toBeLessThan(4);
    expect(getOffSpot({ at: [10, 10], z: 0, h: 0 }, ship, () => null)).toBeNull();
    // 停在屋頂上、旁邊的地面低很多：不行
    expect(getOffSpot({ at: [10, 10], z: 30, h: 0 }, ship, () => 0)).toBeNull();
  });
  it('自己飛回原來的地方，停在一樣的位置、方向', () => {
    const c: Craft = ship;
    const home = craftHome(c, [0, 0], 40, 2);
    for (const from of [[300, -120], [8, 3], [0.1, 0]] as Pt[]) {
      let f: Fly | null = { at: from, z: 5, h: 2.5, v: 0, up: 0, turn: 0 };
      let last = f;
      let t = 0;
      for (; f && t < 90; t += 1 / 30) f = homeStep((last = f), home, c, 1 / 30, () => 0);
      expect(f).toBeNull();
      expect(t).toBeLessThan(60);
      expect(Math.hypot(last.at[0] - home.at[0], last.at[1] - home.at[1])).toBeLessThan(0.6);
      expect(last.z - home.z).toBeLessThan(0.1);
      expect(Math.abs(Math.sin(last.h - home.h))).toBeLessThan(0.05);
    }
  });
  it('拉近到最近再拉就坐進座位，往外拉就出來', () => {
    const cam = flyCam(ship);
    let v = cam[2];
    let k = cam[2];
    for (let i = 0; i < 40 && k; i++) ({ v, cam: k } = flyZoom(cam, v, -0.5));
    expect(k).toBe(0);
    for (let i = 0; i < 6; i++) ({ v, cam: k } = flyZoom(cam, v, 0.5));
    expect(k).toBeGreaterThanOrEqual(cam[0]);
    for (let i = 0; i < 300; i++) ({ v, cam: k } = flyZoom(cam, v, 0.5));
    expect(k).toBe(cam[1]);
  });
});

describe('牽著的小法跟你搭飛船坐哪', () => {
  const spot = (parts: BuildPart[]): NonNullable<ReturnType<typeof mateSpot>> => mateSpot(expandParts(parts))!;
  it('駕駛座旁邊的甲板，跟駕駛座轉同一個方向', () => {
    const at = spot(SHIP).side!;
    expect(at[2]).toBeCloseTo(0.7);
    // 右邊、不壓到座位（寬 0.8）
    expect(at[0]).toBeGreaterThan(0.5);
    expect(at[0]).toBeLessThan(0.8);
    expect(Math.abs(at[1] - 1.5)).toBeLessThan(0.4);
    // 座位面向後面：右邊就是作品的左邊
    const back = spot([SHIP[0], { ...SHIP[1], turn: 180 }, SHIP[2]]);
    expect(back.side![0]).toBeLessThan(-0.5);
    expect(back.lap[1]).toBeLessThan(1.3);
    expect(mateSpot(expandParts([SHIP[0]]))).toBeNull();
  });
  it('右邊有東西、船邊的板子比牠高（看不到外面）就坐左邊；兩邊都不行就沒有（坐你腿上）；玻璃、矮的欄板沒關係', () => {
    const box = (x: number): BuildPart => ({ s: 'box', at: [x, 1.5, 0.7], size: [1, 2, 1], mat: 'wood' });
    const side = (x: number, up: number, mat: BuildPart['mat'] = 'wood'): BuildPart => ({ s: 'box', at: [x, 0, 0.7], size: [0.1, 7, up], mat });
    expect(spot([...SHIP, box(1)]).side![0]).toBeLessThan(-0.5);
    expect(spot([...SHIP, side(1.4, 0.5)]).side![0]).toBeLessThan(-0.5);
    expect(spot([...SHIP, side(1.4, 0.2)]).side![0]).toBeGreaterThan(0.5);
    expect(spot([...SHIP, side(1.4, 0.5, 'glass')]).side![0]).toBeGreaterThan(0.5);
    expect(spot([...SHIP, box(1), box(-1)]).side).toBeNull();
    expect(spot([...SHIP, side(1.4, 0.5), side(-1.4, 0.5)]).side).toBeNull();
    expect(spot([SHIP[1]]).side).toBeNull();
    // 頭上太低
    expect(spot([SHIP[0], SHIP[1], { s: 'box', at: [0, 0, 1.1], size: [3, 7, 0.5], mat: 'wood' }]).side).toBeNull();
  });
  it('腿上：靠膝蓋那邊，前面有板子就往後一點', () => {
    const { lap } = spot(SHIP);
    expect(lap[2]).toBeCloseTo(1.28);
    expect(lap[1]).toBeCloseTo(1.86);
    expect(spot([...SHIP, { s: 'box', at: [0, 2.1, 0.7], size: [1, 0.1, 1], mat: 'wood' }]).lap[1]).toBeLessThan(1.82);
  });
});
