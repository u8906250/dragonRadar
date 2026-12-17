import { describe, expect, it } from 'vitest';
import { flowOf, streamOf } from '../src/water';
import { expandParts, parseParts, type BuildPart, type Piece, type V3 } from '../src/woof-build';
import type { Pt } from '../src/woof-land';

const UP: V3 = [0, 0, 1];
const piece = (p: BuildPart): Piece => {
  const r = parseParts([p]);
  if ('errors' in r) throw new Error(r.errors.join());
  return expandParts(r.parts)[0];
};
/** 木拱橋下的那條小溪 */
const creek: Pt[] = [[-8.5, 0.2], [-5, 1], [-2, 0.9], [0, 0.8], [2, 0.6], [5, 0.1], [8.5, 0.5], [8.5, -0.8], [5, -1.1], [2, -0.8], [0, -0.8], [-2, -0.5], [-5, -0.2], [-8.5, -0.9]];

describe('水往哪裡流', () => {
  it('小溪：從第一點那一頭流到另一頭，順著彎彎的河道，岸邊剛好是一半的寬', () => {
    const s = streamOf(creek)!;
    expect(s.length).toBeGreaterThan(16.5);
    expect(s.width).toBeGreaterThan(1);
    expect(s.width).toBeLessThan(1.8);
    let last = -Infinity;
    for (let x = -8; x <= 8; x += 0.5) {
      const top = streamOf(creek)!.at([x, 0]);
      expect(top.s).toBeGreaterThan(last);
      last = top.s;
    }
    for (const q of [[-2, 0.9], [-2, -0.5], [2, 0.6], [5, -1.1]] as Pt[]) {
      const f = s.at(q);
      expect(Math.abs(Math.abs(f.side) - f.half)).toBeLessThan(0.15);
    }
    // 兩岸一正一負
    expect(s.at([0, 0.8]).side * s.at([0, -0.8]).side).toBeLessThan(0);
    // 從另一頭開始寫就反過來流
    const back = streamOf([...creek.slice(6), ...creek.slice(0, 6)])!;
    expect(back.at([8, 0]).s).toBeLessThan(back.at([-8, 0]).s);
  });
  it('斜斜擺的也一樣；圓的、方的是池塘', () => {
    const c = Math.cos(1), s = Math.sin(1);
    const turned = streamOf(creek.map(([x, y]) => [x * c - y * s + 50, x * s + y * c - 20]))!;
    expect(turned.length).toBeCloseTo(streamOf(creek)!.length, 1);
    expect(streamOf([[0, 0], [3, 0], [3, 3], [0, 3]])).toBeNull();
    expect(flowOf(piece({ s: 'cyl', at: [0, 0, 0], size: [4, 4, 0.2], mat: 'water' })).at([1, 1, 0.2], UP)).toEqual([0, 0, 0, 0]);
    expect(flowOf(piece({ s: 'ball', at: [0, 0, 0], size: [1, 1, 1], mat: 'water' })).at([0, 0, 1], UP)[3]).toBe(0);
  });
  it('斜的小溪往低的那一頭流；直直的水牆往下掉', () => {
    const box = (pitch: number): Piece => piece({ s: 'box', at: [0, 0, 1], size: [1, 8, 0.2], mat: 'water', pitch });
    for (const pitch of [12, -12]) {
      const p = box(pitch);
      const f = flowOf(p);
      const [a, b] = [f.at([0, -3, 0.2], UP), f.at([0, 3, 0.2], UP)];
      expect(a[3]).toBe(1);
      // pitch 正的是前面抬高還是壓低照 place 算：s 大的那一頭一定比較低
      const z = (y: number): number => y * Math.sin((pitch * Math.PI) / 180);
      expect((b[0] - a[0]) * (z(3) - z(-3))).toBeLessThan(0);
    }
    const wall = flowOf(piece({ s: 'box', at: [0, 0, 0], size: [2, 0.2, 3], mat: 'water' }));
    const [hi, lo] = [wall.at([0, 0.1, 3], [0, 1, 0]), wall.at([0, 0.1, 0], [0, 1, 0])];
    expect([hi[3], lo[3]]).toEqual([2, 2]);
    expect(lo[0] - hi[0]).toBeCloseTo(3, 5);
    expect([hi[2], lo[2]].map((v) => Math.round(v))).toEqual([3, 0]);
  });
  it('水柱：照點的順序流', () => {
    const f = flowOf(piece({ s: 'tube', at: [0, 0, 0], size: [0.1, 0.1, 0.1], mat: 'water', pts: [[0, 0, 2], [0, 1, 1.5], [0, 1.5, 0]] }));
    expect(f.at([0, 1, 1.5], UP)[0]).toBeGreaterThan(f.at([0, 0, 2], UP)[0]);
    expect(f.at([0, 1.5, 0], UP)[0]).toBeGreaterThan(f.at([0, 1, 1.5], UP)[0]);
    // 落差夠大的跟瀑布一樣往下掉
    expect(f.at([0, 0, 2], UP).slice(2)).toEqual([2, 2]);
  });
});
