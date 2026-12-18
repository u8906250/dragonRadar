import { describe, expect, it } from 'vitest';
import { DogPal, EAT_MS, type PalStep, type PalYou } from '../src/dog-pal';

type Pt = [number, number];
const open: PalStep = () => 0;
/** 一道牆（y = 6，x < 8 的地方過不去，右邊有缺口） */
const wall: PalStep = (a, b) => (b[0] < 8 && Math.abs(b[1] - 6) < 0.3 ? null : 0);
const DT = 1 / 60;

/** 照著走：path 的每一點走到（speed 公尺／秒），面向走的方向；回傳每一格 */
function walk(pal: DogPal, you: PalYou, path: Pt[], speed: number, step: PalStep, each?: (d: number) => void): void {
  for (const to of path) {
    for (;;) {
      const d: Pt = [to[0] - you.at[0], to[1] - you.at[1]];
      const l = Math.hypot(...d);
      if (l < 0.05) break;
      const m = Math.min(l, speed * DT);
      you.vel = [(d[0] / l) * speed, (d[1] / l) * speed];
      you.yaw = Math.atan2(d[0], d[1]);
      you.at = [you.at[0] + (d[0] / l) * m, you.at[1] + (d[1] / l) * m];
      pal.step(DT, you, step);
      each?.(Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1]));
    }
  }
  you.vel = [0, 0];
}
const wait = (pal: DogPal, you: PalYou, s: number, step: PalStep): void => {
  for (let t = 0; t < s; t += DT) pal.step(DT, you, step);
};
const start = (at: Pt = [0, 5]): { pal: DogPal; you: PalYou } => ({ pal: new DogPal(at, 0, 90), you: { at: [0, 0], z: 0, yaw: 0, vel: [0, 0] } });
const fed = (step = open): { pal: DogPal; you: PalYou } => {
  const g = start();
  wait(g.pal, g.you, 9 + EAT_MS / 1000, step);
  return g;
};

describe('餵了雞肉乾的小法跟著你', () => {
  it('跑到你面前吃完，再坐下來看你', () => {
    const { pal, you } = start();
    const seen: string[] = [];
    let top = 0;
    for (let t = 0; t < 14; t += DT) {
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
  it('你走牠就跟，用跑的也跟得上，走的時候在你前面看得到', () => {
    for (const speed of [2.2, 5.5]) {
      const { pal, you } = fed();
      let worst = 0;
      let ahead = 0;
      let n = 0;
      walk(pal, you, [[0, 40], [30, 60]], speed, open, (d) => {
        worst = Math.max(worst, d);
        n++;
        if ((pal.at[0] - you.at[0]) * Math.sin(you.yaw) + (pal.at[1] - you.at[1]) * Math.cos(you.yaw) > 1) ahead++;
      });
      expect(worst).toBeLessThan(6);
      expect(ahead / n).toBeGreaterThan(0.8);
      // 你停了：到你面前坐下
      wait(pal, you, 5, open);
      expect([pal.mode, pal.seg.do]).toEqual(['stay', 'sit']);
      expect(Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1])).toBeLessThan(3);
      // 坐久了趴下
      wait(pal, you, 17, open);
      expect(pal.seg.do).toBe('lie');
    }
  });
  it('你往坐在面前的牠走過去，牠讓開，不會從牠身上走過去', () => {
    const { pal, you } = fed();
    let near = 9;
    const to: Pt = [pal.at[0] * 4, pal.at[1] * 4];
    walk(pal, you, [to], 2.2, open, (d) => (near = Math.min(near, d)));
    expect(near).toBeGreaterThan(0.45);
  });
  it('轉頭很久看不到牠，牠跑到你看得到的地方；看一眼就轉回來的不動', () => {
    const { pal, you } = fed();
    const at = [...pal.at];
    you.yaw = Math.PI;
    wait(pal, you, 1, open);
    you.yaw = 0;
    wait(pal, you, 1, open);
    expect(pal.at).toEqual(at);
    you.yaw = Math.PI;
    wait(pal, you, 7, open);
    expect(pal.mode).toBe('stay');
    expect(pal.at[1]).toBeLessThan(-1);
  });
  it('隔著牆照你走過的路繞過來，不會穿牆', () => {
    const { pal, you } = fed(wall);
    let crossed = false;
    let before = pal.at[1];
    const look = (): void => {
      if (before < 6 !== pal.at[1] < 6 && pal.at[0] < 8) crossed = true;
      before = pal.at[1];
    };
    walk(pal, you, [[9.5, 1], [9.5, 9], [0, 10]], 5.5, wall, look);
    for (let t = 0; t < 8; t += DT) {
      pal.step(DT, you, wall);
      look();
    }
    expect(crossed).toBe(false);
    expect(pal.at[1]).toBeGreaterThan(6.2);
    expect(Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1])).toBeLessThan(4);
  });
  it('你站到椅子上、高台上：牠在旁邊坐著等，不會一直閃來閃去', () => {
    // 中間半徑 1 公尺的高台（1.5 公尺高）上不去
    const tower: PalStep = (a, b, z) => {
      const h = Math.hypot(b[0] - 20, b[1] - 20) < 1 ? 1.5 : 0;
      return Number.isNaN(z) || Math.abs(h - z) < 0.36 ? h : null;
    };
    const { pal, you } = fed(tower);
    walk(pal, you, [[20, 18.5]], 2.2, tower);
    you.at = [20, 20];
    you.z = 1.5;
    wait(pal, you, 6, tower);
    expect(pal.seg.do).toBe('sit');
    expect(pal.z).toBe(0);
    const at = [...pal.at];
    expect(Math.hypot(at[0] - 20, at[1] - 20)).toBeLessThan(4);
    wait(pal, you, 8, tower);
    expect(pal.at).toEqual(at);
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
    you.at = [909.5, -393];
    wait(pal, you, 8, box);
    expect(Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1])).toBeLessThan(4);
  });
  it('好奇：自己跑去聞附近的東西、聞完跑回來；你在走時偶爾衝到前面張望', () => {
    const { pal, you } = fed();
    pal.rand = (() => {
      let x = 7;
      return () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
    })();
    const things = (at: Pt, r: number): Pt[] => [[4, 3], [-3, 6], [2, 12], [-6, 14]].filter((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= r) as Pt[];
    const modes = new Set<string>();
    let sniffed = 0;
    let far = 0;
    for (let t = 0; t < 60; t += DT) {
      pal.step(DT, you, open, things);
      modes.add(pal.mode);
      if (pal.seg.do === 'sniff') sniffed += DT;
      far = Math.max(far, Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1]));
    }
    expect(modes.has('nose')).toBe(true);
    expect(sniffed).toBeGreaterThan(2);
    // 不會跑太遠（離你 12 公尺內）
    expect(far).toBeLessThan(12);
    // 走一走：一樣跟得上
    let worst = 0;
    walk(pal, you, [[0, 30], [20, 30]], 2.2, open, (d) => (worst = Math.max(worst, d)));
    for (let t = 0; t < 30; t += DT) pal.step(DT, you, open, things);
    expect(worst).toBeLessThan(13);
    expect(Math.hypot(pal.at[0] - you.at[0], pal.at[1] - you.at[1])).toBeLessThan(10);
  });
  it('點了：趴著的常常翻肚，坐著的有時候跑過來搭腳，搭完退回去坐著', () => {
    let belly = 0;
    let hug = 0;
    for (let i = 0; i < 10; i++) {
      const { pal, you } = fed();
      let x = 3 + i * 7;
      pal.rand = () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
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
        wait(pal, you, 6, open);
        expect(pal.mode).toBe('stay');
        expect(Math.hypot(...pal.at)).toBeGreaterThan(1.5);
      }
      // 坐久了趴著：點了
      wait(pal, you, 20, open);
      if (pal.seg.do === 'lie') {
        pal.pet(you);
        if ((pal.seg.do as string) === 'belly') {
          belly++;
          wait(pal, you, 10, open);
          expect(pal.seg.do).toBe('sit');
        }
      }
    }
    expect(hug).toBeGreaterThan(1);
    expect(belly).toBeGreaterThan(1);
  });
});
