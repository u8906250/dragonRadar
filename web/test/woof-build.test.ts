import { describe, expect, it } from 'vitest';
import { blockers, BuildSolids, expandParts, floating, floorSpan, footprint, parseBuild, parseParts, place, restLevel, toLocal, toWorld, trisOf, type BuildPart } from '../src/woof-build';

const solids = (...parts: BuildPart[]): BuildSolids => new BuildSolids(expandParts(parts));

describe('座標', () => {
  const at = { at: [0, 0, 0] as [number, number, number], turn: 0, pitch: 0, roll: 0 };
  const near = (a: number[], b: number[]): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
  it('turn 順時針、pitch 前面往上、roll 右邊往下', () => {
    near(place({ ...at, turn: 90 }, [0, 1, 0]), [1, 0, 0]);
    near(place({ ...at, pitch: 90 }, [0, 1, 0]), [0, 0, 1]);
    near(place({ ...at, roll: 90 }, [1, 0, 0]), [0, 0, -1]);
  });
  it('作品的「前」照 heading：0 是北、90 是東，換過去再換回來一樣', () => {
    near(toWorld(0, 0, 1), [0, 1]);
    near(toWorld(90, 0, 1), [1, 0]);
    near(toLocal(37, ...toWorld(37, 3, -5)), [3, -5]);
  });
});

describe('展開', () => {
  it('ring 圍一圈（從前面順時針、前面朝外），rep 排一排', () => {
    const r = expandParts([{ s: 'box', at: [0, 0, 1], size: [1, 1, 1], ring: { n: 4, r: 5 } }]);
    expect(r.map((p) => p.at.map((v) => Math.round(v) + 0))).toEqual([[0, 5, 1], [5, 0, 1], [0, -5, 1], [-5, 0, 1]]);
    expect(r.map((p) => p.turn)).toEqual([0, 90, 180, 270]);
    const q = expandParts([{ s: 'box', at: [0, 0, 0], size: [1, 1, 1], rep: { n: 3, d: [0, 2, 0.5], turn: 10 } }]);
    expect(q.map((p) => [...p.at, p.turn])).toEqual([[0, 0, 0, 0], [0, 2, 0.5, 10], [0, 4, 1, 20]]);
  });
});

describe('檢查', () => {
  const ok = { name: '  小 橋 ', note: 'x', lat: 25.04, lng: 121.55, heading: -90, parts: [{ s: 'box', at: [0, 0, 0], size: [1, 1, 1] }] };
  it('對的整理好；heading 收在 0～360', () => {
    const r = parseBuild(ok);
    expect('build' in r && [r.build.name, r.build.heading, r.build.parts]).toEqual(['小 橋', 270, [{ s: 'box', at: [0, 0, 0], size: [1, 1, 1] }]]);
  });
  it('不對的說是第幾個零件、哪裡不對', () => {
    const r = parseParts([{ s: 'box', at: [0, 0, 0] }, { s: 'castle', at: [0, 0, 0] }, { s: 'cyl', at: [0, 0, 0], size: [1, 1, 1], color: 'red' }, { s: 'arch', at: [0, 0, 0], size: [2, 1, 2], open: [3, 1] }, { s: 'box', at: [240, 0, 0], size: [1, 1, 1] }]);
    expect('errors' in r && r.errors.map((e) => e.slice(0, 19))).toEqual(['parts[0]: size is r', 'parts[1]: s must be', 'parts[2]: color mus', 'parts[3]: open must']);
    const far = parseParts([{ s: 'box', at: [240, 0, 0], size: [1, 1, 1] }]);
    // 2026-12-21 起 200 公尺內都可以（原本 40）
    expect(parseParts([{ s: 'box', at: [150, 0, 0], size: [1, 1, 1] }])).not.toHaveProperty('errors');
    expect('errors' in far && far.errors[0]).toContain('from the centre');
  });
  it('展開太多、畫起來太重的不收', () => {
    expect('errors' in parseParts([{ s: 'box', at: [0, 0, 0], size: [1, 1, 1], ring: { n: 200, r: 3 }, rep: { n: 200, d: [0, 0, 0.01] } }])).toBe(true);
    expect('errors' in parseParts([{ s: 'ball', at: [0, 0, 0], size: [1, 1, 1], ring: { n: 200, r: 3 }, rep: { n: 10, d: [0, 0, 0.1] } }])).toBe(true);
  });
  it('浮在半空的提醒（碰得到地面、或疊在別的上面的不算）', () => {
    const r = expandParts([
      { s: 'box', at: [0, 0, 0], size: [1, 1, 1] },
      { s: 'box', at: [0, 0, 1], size: [3, 1, 0.2] },
      { s: 'box', at: [0, 5, 2], size: [1, 1, 1] },
    ]);
    expect(floating(r)).toEqual([2]);
  });
  it('自由形狀（mesh）：頂點、面；面的編號要對；兩面都畫；不擋路；佔的地照頂點', () => {
    const tetra = { s: 'mesh', at: [0, 0, 0], pts: [[0, 0, 0], [4, 0, 0], [0, 3, 0], [0, 0, 5]], faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]] };
    const r = parseParts([tetra]);
    expect(r).toEqual({ parts: [tetra] });
    const [p] = expandParts([tetra as BuildPart]);
    expect(p.solid).toBe(false);
    expect(trisOf(p)).toBe(8);
    const f = footprint([p]);
    expect(Math.max(...f.map((q) => q[0]))).toBeCloseTo(4, 5);
    expect(Math.max(...f.map((q) => q[1]))).toBeCloseTo(3, 5);
    const err = (x: object): string => {
      const v = parseParts([{ ...tetra, ...x }]);
      return 'errors' in v ? v.errors[0] : '';
    };
    expect(err({ faces: [[0, 1, 9]] })).toContain('mesh faces[0]');
    expect(err({ faces: [[0, 1]] })).toContain('mesh faces[0]');
    expect(err({ pts: [[0, 0, 0], [1, 1]] })).toContain('mesh pts');
    expect(err({ faces: [] })).toContain('mesh faces must be');
    const box = parseParts([{ s: 'box', at: [0, 0, 0], size: [1, 1, 1], faces: [[0, 1, 2]] }]);
    expect('errors' in box && box.errors[0]).toContain('faces is only for');
  });
  it('一個作品可以有很多零件、很高（2026-12-21 起只留畫得動的上限）', () => {
    expect(parseParts([{ s: 'box', at: [0, 0, 0], size: [2, 2, 400] }])).not.toHaveProperty('errors');
    expect(parseParts([{ s: 'box', at: [0, 0, 0], size: [1, 1, 1], rep: { n: 900, d: [0.5, 0, 0] } }])).toHaveProperty('errors');
    expect(parseParts([{ s: 'box', at: [-100, 0, 0], size: [1, 1, 1], rep: { n: 400, d: [0.5, 0, 0] } }])).not.toHaveProperty('errors');
  });
  it('佔的地：樹冠不算', () => {
    const r = footprint(expandParts([{ s: 'tree', at: [0, 0, 0], size: [8, 8, 9] }]));
    expect(Math.max(...r.map((q) => Math.hypot(...q)))).toBeLessThan(1);
  });
});

describe('站得上去、擋路', () => {
  it('一階一階走得上去，太高的擋路', () => {
    const s = solids({ s: 'box', at: [0, 0, 0], size: [2, 2, 0.25] }, { s: 'box', at: [0, 2, 0], size: [2, 2, 1] });
    expect(floorSpan(s.at(0, 0), 0)?.hi).toBeCloseTo(0.25);
    expect(floorSpan(s.at(0, 2), 0.25)).toBeNull();
    expect(blockers(s.at(0, 2), 0.25)).toHaveLength(1);
  });
  it('拱橋：上面走得過去，底下夠高鑽得過去', () => {
    const s = solids({ s: 'bow', at: [0, 0, 0], size: [2, 10, 2.4], thick: 0.2 });
    let z = 0;
    for (let y = -4.95; y <= 4.95; y += 0.05) {
      const f = floorSpan(s.at(0, y), z);
      expect(f).not.toBeNull();
      expect(Math.abs(f!.hi - z)).toBeLessThan(0.3);
      z = f!.hi;
    }
    expect(floorSpan(s.at(0, 0), 2.3)?.hi).toBeGreaterThan(2.3);
    expect(blockers(s.at(0, 0), 0)).toHaveLength(0);
    expect(blockers(s.at(0, 4), 0)).toHaveLength(1);
  });
  it('拱門中間走得過去，兩邊擋路', () => {
    const s = solids({ s: 'arch', at: [0, 0, 0], size: [4, 1, 4], open: [2, 3], turn: 90 });
    expect(blockers(s.at(0, 0), 0)).toHaveLength(0);
    expect(blockers(s.at(0, 1.5), 0)).toHaveLength(1);
    expect(s.at(1.5, 0)).toHaveLength(0);
  });
  it('水、不擋路的、平台', () => {
    const s = solids(
      { s: 'cyl', at: [0, 0, 0], size: [4, 4, 0.2], mat: 'water' },
      { s: 'ball', at: [0, 0, 0], size: [3, 3, 3], solid: false },
      { s: 'prism', at: [10, 0, 0], size: [1, 1, 0.5], pts: [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]] },
    );
    expect(s.at(0, 0).map((x) => x.water)).toEqual([true]);
    expect(s.at(10.5, 3)).toHaveLength(1);
    // L 形凹進去的地方不算
    expect(s.at(13, 3)).toHaveLength(0);
  });
  it('剛到這裡：從地面往上找第一個站得住的', () => {
    const s = solids({ s: 'box', at: [0, 0, 0], size: [3, 3, 0.6] }, { s: 'box', at: [0, 0, 3], size: [3, 3, 0.2] });
    expect(restLevel(s.at(0, 0), 0)).toBeCloseTo(0.6);
    expect(restLevel([], -1.2)).toBe(-1.2);
  });
});
