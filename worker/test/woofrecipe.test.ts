import { describe, expect, it } from 'vitest';
import { craftOf, expandParts, floating, parseBuild, parseParts, pilotBlocked, type BuildPart, type Piece } from '../../web/src/woof-build';
import { creatureNotes, skeletonOf, tourOf } from '../../web/src/woof-creature';
import { CRAFT_EXAMPLE, CREATURE_EXAMPLE, EARTH_SYSTEM, SYSTEM } from '../src/woofBuilder';
import { compileRecipe, mergeRecipe, type Recipe } from '../src/woofRecipe';

const pieces = (sections: Recipe['sections'], templates: Recipe['templates'] = {}): Piece[] => {
  const c = compileRecipe({ sections, templates });
  if ('errors' in c) throw new Error(c.errors.join('\n'));
  const p = parseParts(c.parts);
  if ('errors' in p) throw new Error(p.errors.join('\n'));
  return expandParts(p.parts as BuildPart[]);
};
const near = (a: number[], b: number[]): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 1));
const box = (at: number[], more = {}): Record<string, unknown> => ({ s: 'box', at, size: [1, 1, 1], ...more });

describe('配方展開成零件', () => {
  it('說明裡的範例可以直接蓋', () => {
    const ex = JSON.parse(SYSTEM.split('小亭子"):\n')[1].split('\n')[0]) as Recipe;
    const p = pieces(ex.sections, ex.templates);
    expect(p.filter((x) => x.s === 'ball' && x.mat === 'light')).toHaveLength(4);
    expect(p.filter((x) => x.sit)).toHaveLength(2);
  });
  it('說明裡的生物範例可以直接蓋：身上的東西都貼著皮、走得動', () => {
    expect(SYSTEM).toContain(JSON.stringify(CREATURE_EXAMPLE));
    const [p] = pieces({ fox: [CREATURE_EXAMPLE] });
    expect(creatureNotes(p.life!)).toEqual([]);
    expect(tourOf(p.life!, skeletonOf(p.life!), 1, () => true).length).toBeGreaterThan(5);
  });
  it('說明裡可以駕駛的範例可以直接蓋：往前看得出去、平台留在原地、不會散掉；地球的說明沒有這一段', () => {
    expect(SYSTEM).toContain(JSON.stringify(CRAFT_EXAMPLE));
    expect(EARTH_SYSTEM).not.toContain('pilot');
    const made = compileRecipe({ templates: {}, sections: CRAFT_EXAMPLE }) as unknown as { parts: BuildPart[] };
    const r = parseBuild({ name: '小飛船', lat: 25.05, lng: 121.56, parts: made.parts });
    expect('errors' in r ? r.errors : []).toEqual([]);
    const pieces = expandParts((r as { build: { parts: BuildPart[] } }).build.parts);
    const c = craftOf(pieces)!;
    expect(c.box[3] - c.box[1]).toBeLessThan(9);
    expect(c.lo).toBeGreaterThanOrEqual(0);
    expect(pilotBlocked(pieces)).toBeNull();
    expect(floating(pieces)).toEqual([]);
  });
  it('用樣板的時候 stay 會帶到裡面每一個零件', () => {
    const made = compileRecipe({ templates: { a: [{ s: 'box', at: [0, 0, 0], size: [1, 1, 1] }] }, sections: { pad: [{ use: 'a', stay: true }, { use: 'a', at: [3, 0, 0] }] } }) as unknown as { parts: BuildPart[] };
    expect(made.parts.map((p) => p.stay ?? false)).toEqual([true, false]);
  });
  it('用樣板放大生物：整隻一起大，地盤也是', () => {
    const [a] = pieces({ a: [CREATURE_EXAMPLE] });
    const [b] = pieces({ a: [{ use: 'fox', at: [3, 0, 0], scale: 2, mat: 'wood' }] }, { fox: [CREATURE_EXAMPLE] });
    const [k, l] = [skeletonOf(a.life!), skeletonOf(b.life!)];
    expect(l.height).toBeCloseTo(k.height * 2, 1);
    expect(b.life!.roam).toBe(10);
    near(b.at, [3, 0, 0]);
    expect(creatureNotes(b.life!)).toEqual([]);
  });
  it('用樣板：轉了再移、放大', () => {
    const [p] = pieces({ a: [{ use: 't', at: [10, 0, 1], turn: 90, scale: 2 }] }, { t: [box([0, 3, 1], { turn: 10 })] });
    // 往前 3 公尺、放大兩倍、順時針轉 90 度 → 往右 6
    near(p.at, [16, 0, 3]);
    expect(p.turn).toBe(100);
    expect(p.size).toEqual([2, 2, 2]);
  });
  it('樣板裡有 ring、rep：跟先展開再轉一樣', () => {
    const part = box([1, 0, 0], { ring: { n: 5, r: 3, from: 20, arc: 200 }, rep: { n: 2, d: [0, 1, 2], turn: 15 }, turn: 7 });
    for (const face of [true, false]) {
      const t = [{ ...part, ring: { ...(part.ring as object), face } }];
      const plain = pieces({ a: t });
      const turned = pieces({ a: [{ use: 't', at: [0, 0, 0], turn: 90 }] }, { t });
      plain.forEach((p, i) => {
        near(turned[i].at, [p.at[1], -p.at[0], p.at[2]]);
        expect((turned[i].turn - p.turn - 90) % 360).toBeCloseTo(0, 5);
      });
    }
  });
  it('樣板圍成一圈、排成一排：跟零件自己的 ring、rep 一樣', () => {
    const more = { ring: { n: 4, r: 2, from: 45 }, rep: { n: 3, d: [0, 0, 1], turn: 5 } };
    const a = pieces({ a: [box([1, 2, 0], more)] });
    const b = pieces({ a: [{ use: 't', at: [1, 2, 0], ...more }] }, { t: [box([0, 0, 0])] });
    expect(b).toHaveLength(12);
    a.forEach((p, i) => {
      near(b[i].at, p.at);
      expect(b[i].turn).toBeCloseTo(p.turn, 1);
    });
  });
  it('樣板裡沒寫材質、顏色的才用外面的', () => {
    const [a, b] = pieces({ a: [{ use: 't', mat: 'wood', color: '#112233' }] }, { t: [box([0, 0, 0]), box([0, 0, 1], { mat: 'stone' })] });
    expect([a.mat, a.color]).toEqual(['wood', '#112233']);
    expect([b.mat, b.color]).toEqual(['stone', '#b9b6ad']);
  });
  it('隨機散布：在橢圓裡、每次都一樣、沒寫大小的樹也會有大有小', () => {
    const t = { a: [{ s: 'tree', at: [5, 5, 0], scatter: { n: 30, area: [8, 4], gap: 0.5 } }] };
    const p = pieces(t);
    expect(p).toHaveLength(30);
    expect(p.every((q) => ((q.at[0] - 5) / 4) ** 2 + ((q.at[1] - 5) / 2) ** 2 <= 1.02)).toBe(true);
    expect(new Set(p.map((q) => q.size[2])).size).toBeGreaterThan(5);
    expect(pieces(t)).toEqual(p);
  });
  it('寫錯的說得出是哪一段', () => {
    const err = (sections: Recipe['sections'], templates: Recipe['templates'] = {}): string => {
      const c = compileRecipe({ sections, templates });
      return 'errors' in c ? c.errors.join('\n') : '';
    };
    expect(err({ roof: [{ use: 'nope' }] })).toContain('roof[0]: no template called "nope"');
    expect(err({ a: [box([0, 0, 0], { rotation: 3 })] })).toContain('a[0]: unknown field rotation');
    expect(err({ a: [{ use: 'x' }] }, { x: [{ use: 'x' }] })).toContain('nested');
    expect(err({ a: [{ use: 'x', rep: { n: 200, d: [0, 0, 1] } }] }, { x: [{ use: 'y', rep: { n: 200, d: [0, 0, 1] } }], y: [box([0, 0, 0])] })).toContain('too many parts');
  });
  it('改：只換送來的那幾段，null 是拿掉', () => {
    const old: Recipe = { templates: { t: [box([0, 0, 0])] }, sections: { a: [{ use: 't' }], b: [box([0, 0, 0])] } };
    const r = mergeRecipe(old, { sections: { b: null, c: [box([1, 1, 1])] } });
    expect('errors' in r ? r : Object.keys(r.sections)).toEqual(['a', 'c']);
    expect(Object.keys(old.sections)).toEqual(['a', 'b']);
    expect(mergeRecipe(null, {})).toHaveProperty('errors');
    expect(mergeRecipe(null, { sections: { a: 'x' } })).toHaveProperty('errors');
  });
});
