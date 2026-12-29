import { describe, expect, it } from 'vitest';
import { bodySegments, CRAWL_EYE, CROUCH_EYE, EYE, jointAt, Jumper, JOINTS, READY_DIP, type Motion, type V3 } from '../src/body-motion';

const still: Motion = { kind: 'crouch', low: 0, crawl: 0, phase: 0, swing: 0, run: 0, bend: 0, air: 0, leap: 0, lead: 1 };
const far = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** 跳一次：每一格的高度、彎多少 */
function fly(fps: number, run = false): Array<{ t: number; h: number; dip: number }> {
  const j = new Jumper();
  j.press(run);
  const out = [];
  for (let t = 0; t < 2; t += 1 / fps) {
    j.step(1 / fps, run);
    out.push({ t, h: j.h, dip: j.dip });
  }
  expect([j.h, j.v, j.dip]).toEqual([0, 0, 0]);
  return out;
}

describe('跳', () => {
  it('先微蹲才離地；落地再彎一下', () => {
    const f = fly(60);
    const off = f.findIndex((x) => x.h > 0);
    expect(f[off].t).toBeGreaterThan(0.12);
    expect(f[off].t).toBeLessThan(0.22);
    expect(Math.max(...f.slice(0, off).map((x) => x.dip))).toBeGreaterThan(READY_DIP * 0.8);
    const top = f.reduce((a, b) => (b.h > a.h ? b : a));
    expect(top.h).toBeCloseTo(0.59, 1);
    expect(top.dip).toBe(0);
    const down = f.findIndex((x, i) => i > off && x.h === 0);
    expect(Math.max(...f.slice(down).map((x) => x.dip))).toBeGreaterThan(0.1);
  });
  it('跑著跳：蹲得短、淺', () => {
    const [a, b] = [fly(60), fly(60, true)];
    const off = (f: typeof a): number => f.findIndex((x) => x.h > 0);
    expect(off(b)).toBeLessThan(off(a));
    expect(Math.max(...b.slice(0, off(b)).map((x) => x.dip))).toBeLessThan(READY_DIP * 0.6);
  });
  it('畫面很慢也跳得一樣高、一樣久', () => {
    const air = (fps: number): number => fly(fps).filter((x) => x.h > 0).length / fps;
    expect(Math.abs(air(10) - air(120))).toBeLessThan(0.15);
    expect(Math.max(...fly(15).map((x) => x.h))).toBeGreaterThan(0.5);
  });
  it('快落地時先按的，落地馬上再跳；太早按的不算；空中不能再跳', () => {
    const at = (when: number): number => {
      const j = new Jumper();
      j.press(false);
      let jumps = 0;
      let was = false;
      for (let i = 0; i < 180; i++) {
        if (i === when) j.press(false);
        j.step(1 / 60, false);
        if (j.airborne && !was) jumps++;
        was = j.airborne;
      }
      return jumps;
    };
    expect(at(46)).toBe(2);
    expect(at(20)).toBe(1);
  });
});

describe('虛線人的姿勢', () => {
  it('站著、蹲著、爬的頭跟眼睛差不多高', () => {
    const head = (m: Partial<Motion>): number => jointAt({ ...still, ...m }, 'head', 1)[1];
    expect(Math.abs(head({}) - EYE)).toBeLessThan(0.06);
    expect(Math.abs(head({ low: 1 }) - CROUCH_EYE)).toBeLessThan(0.06);
    expect(Math.abs(head({ low: 1, crawl: 1 }) - CRAWL_EYE)).toBeLessThan(0.06);
    expect(Math.abs(head({ bend: 1 }) - (EYE - READY_DIP))).toBeLessThan(0.06);
  });
  it('爬：手和膝蓋貼著地，左手跟右膝一起往前', () => {
    for (let a = 0; a < 7; a += 0.2) {
      const m = { ...still, low: 1, crawl: 1, swing: 1, phase: a };
      for (const j of ['hand', 'knee', 'toe'] as const) for (const s of [1, -1] as const) {
        const y = jointAt(m, j, s)[1];
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(0.14);
      }
      const mid = { hand: -0.33, knee: 0.13 };
      const d = [jointAt(m, 'hand', 1)[2] - mid.hand, jointAt(m, 'knee', -1)[2] - mid.knee];
      expect(d[0] * d[1]).toBeGreaterThanOrEqual(-1e-9);
    }
  });
  it('每個姿勢手腳都差不多長（不會忽長忽短），腳不會穿到地下', () => {
    const len = (m: Motion, a: 'hip' | 'knee' | 'shoulder' | 'elbow', b: 'knee' | 'heel' | 'elbow' | 'hand', s: 1 | -1): number => far(jointAt(m, a, s), jointAt(m, b, s));
    const all: Motion[] = [still, { ...still, low: 1 }, { ...still, kind: 'chair', low: 1 }, { ...still, low: 1, crawl: 1 }, { ...still, bend: 1 }, { ...still, air: 1 }, { ...still, air: 1, leap: 1 }];
    for (const m of all)
      for (const s of [1, -1] as const) {
        expect(len(m, 'hip', 'knee', s)).toBeGreaterThan(0.38);
        expect(len(m, 'hip', 'knee', s)).toBeLessThan(0.52);
        expect(len(m, 'knee', 'heel', s)).toBeGreaterThan(0.4);
        expect(len(m, 'knee', 'heel', s)).toBeLessThan(0.6);
        expect(len(m, 'shoulder', 'elbow', s)).toBeGreaterThan(0.2);
        expect(len(m, 'shoulder', 'elbow', s)).toBeLessThan(0.34);
      }
    for (let a = 0; a < 7; a += 0.1) for (const run of [0, 1]) for (const j of JOINTS) expect(jointAt({ ...still, phase: a, swing: 1, run }, j, 1)[1]).toBeGreaterThan(0.03);
  });
  it('跑著跳：前腳往前、後腳往後，換邊就反過來', () => {
    const m = { ...still, air: 1, leap: 1 };
    expect(jointAt(m, 'knee', 1)[2]).toBeLessThan(-0.3);
    expect(jointAt(m, 'heel', -1)[2]).toBeGreaterThan(0.4);
    expect(jointAt({ ...m, lead: -1 }, 'knee', -1)[2]).toBeLessThan(-0.3);
    expect(bodySegments(m).every(Number.isFinite)).toBe(true);
    expect(bodySegments(m).length % 6).toBe(0);
  });
  it('坐在飛船上牽著小法：靠牠那一邊的手伸到座位外面，另一隻手不動', () => {
    const sit = { ...still, kind: 'chair' as const, low: 1 };
    const [r, l] = ([-1, 1] as const).map((side) => jointAt({ ...sit, rein: -1 }, 'hand', side));
    expect(r[0]).toBeGreaterThan(0.38);
    expect(l).toEqual(jointAt(sit, 'hand', 1));
    expect(bodySegments({ ...sit, rein: 1 }).every(Number.isFinite)).toBe(true);
  });
});
