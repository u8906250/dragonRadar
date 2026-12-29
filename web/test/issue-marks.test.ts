import { describe, expect, it } from 'vitest';
import { farText, issueName, ringBoxes, ringIcon, ringIssues, TAG_H, YOU_R } from '../src/issue-marks';

type P = [number, number];
const css = 128;
const mpp = 300 / css;
const sp = (id: number, at: P, closed = false) => ({ id, at, closed });

describe('小地圖上的市政問題', () => {
  it('範圍裡的照位置畫，不寫多遠', () => {
    const [m] = ringIssues([sp(1, [30, 40])], [0, 0], mpp, css);
    expect(m.out).toBeNull();
    expect(m.tag).toBeNull();
    expect([m.x, m.y]).toEqual([64 + 30 / mpp, 64 - 40 / mpp]);
  });
  it('範圍外的貼在邊上寫多遠：哪個方向牌子都不蓋到中間的箭頭、圖示裡的圖，不超出地圖（電腦、手機）', () => {
    for (const w of [128, 118])
      for (let k = 0; k < 72; k++) {
        const a = (k * Math.PI) / 36;
        for (const d of [170, 640, 1234]) {
          const size = ringIcon(w);
          const [m] = ringIssues([sp(1, [Math.sin(a) * d, Math.cos(a) * d])], [0, 0], 300 / w, w);
          expect(m.tag!.text).toBe(farText(d));
          expect(Math.hypot(m.x - w / 2, m.y - w / 2) + size / 2 + 8).toBeLessThanOrEqual(w / 2);
          const t = ringBoxes([m], size)[1];
          const off = (x: number, y: number): number => Math.hypot(Math.max(t[0] - x, 0, x - t[2]), Math.max(t[1] - y, 0, y - t[3]));
          expect(off(w / 2, w / 2)).toBeGreaterThan(YOU_R - 0.5);
          expect(off(m.x, m.y)).toBeGreaterThanOrEqual(size / 2 - 4.01);
          for (const x of [t[0], t[2]]) for (const y of [m.tag!.y - TAG_H / 2, m.tag!.y + TAG_H / 2]) expect(Math.hypot(x - w / 2, y - w / 2)).toBeLessThan(w / 2);
        }
      }
  });
  it('1.5 公里內都沒有就標最近的一則；結案的不貼在邊上', () => {
    const far = [sp(1, [0, 4000]), sp(2, [2000, 0]), sp(3, [600, 0], true)];
    expect(ringIssues(far, [0, 0], mpp, css).map((m) => [m.spot.id, m.tag?.text])).toEqual([[2, '2.0 km']]);
    expect(ringIssues([...far, sp(4, [0, -900])], [0, 0], mpp, css).map((m) => m.spot.id)).toEqual([4]);
    expect(ringIssues([sp(3, [30, 0], true)], [0, 0], mpp, css)).toHaveLength(1);
    expect(ringIssues([], [0, 0], mpp, css)).toEqual([]);
  });
  it('近的疊在上面；站在正上方也畫得出來', () => {
    expect(ringIssues([sp(1, [10, 0]), sp(2, [90, 0])], [0, 0], mpp, css).map((m) => m.spot.id)).toEqual([2, 1]);
    expect(ringIssues([sp(1, [5, 5])], [5, 5], mpp, css)[0]).toMatchObject({ x: 64, y: 64, out: null });
  });
  it('大地圖的短名稱', () => {
    expect(issueName('信義區行人遮陽傘（5 處 8 座，平均每座約 744 萬元）')).toBe('信義區行人遮陽傘');
    expect(issueName('民權東路三段60巷老鼠問題')).toBe('民權東路三段60巷老鼠問題');
    expect(issueName('（沒寫名字）')).toBe('（沒寫名字）');
  });
});
