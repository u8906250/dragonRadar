import { describe, expect, it } from 'vitest';
import { clipRingToBox, ringSign, seaRingsInBox } from '../src/sea-fill';
import { TAIWAN_RINGS } from '../src/taiwan';
import { chinaMask } from '../src/eastasia';

/** 照 nonzero 算一點有沒有塗到（經度當 x、緯度當 y） */
function filled(rings: Array<Array<[number, number]>>, lat: number, lng: number): boolean {
  let wind = 0;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const [y0, x0] = r[i];
      const [y1, x1] = r[(i + 1) % r.length];
      if (y0 <= lat) {
        if (y1 > lat && (x1 - x0) * (lat - y0) - (lng - x0) * (y1 - y0) > 0) wind++;
      } else if (y1 <= lat && (x1 - x0) * (lat - y0) - (lng - x0) * (y1 - y0) < 0) wind--;
    }
  }
  return wind !== 0;
}

/** 圖磚還沒到的那一格先塗的海（2026-12-11 使用者說海邊縮放時海的顏色會不見） */
describe('一格裡的海', () => {
  const island: Array<[number, number]> = [
    [0, 0],
    [0, 2],
    [2, 2],
    [2, 0],
  ];

  it('clips a ring to the box', () => {
    const c = clipRingToBox(island, 1, 1, 3, 3);
    expect(c).toHaveLength(4);
    for (const [lat, lng] of c) {
      expect(lat).toBeGreaterThanOrEqual(1);
      expect(lat).toBeLessThanOrEqual(2);
      expect(lng).toBeGreaterThanOrEqual(1);
      expect(lng).toBeLessThanOrEqual(2);
    }
    expect(clipRingToBox(island, 5, 5, 6, 6)).toEqual([]);
  });

  it('fills the sea and leaves the land, whichever way the land ring turns', () => {
    for (const land of [island, [...island].reverse()]) {
      const rings = seaRingsInBox([1, 1, 3, 3], [land]);
      expect(rings).toHaveLength(2);
      expect(ringSign(rings[0])).toBe(1);
      expect(ringSign(rings[1])).toBe(-1);
      expect(filled(rings, 2.5, 2.5)).toBe(true);
      expect(filled(rings, 1.5, 1.5)).toBe(false);
    }
    // 整格在海上：只有一格；整格在陸地上：整格挖掉
    expect(seaRingsInBox([5, 5, 6, 6], [island])).toHaveLength(1);
    const inland = seaRingsInBox([0.5, 0.5, 1.5, 1.5], [island]);
    expect(filled(inland, 1, 1)).toBe(false);
  });

  it('works on the Taiwan coast (Hsinchu): the strait is sea, the city is land', () => {
    // 新竹南寮附近一格（約 z11 一張圖磚大小）
    const rings = seaRingsInBox([24.7, 120.8, 24.95, 121.05], TAIWAN_RINGS);
    expect(rings.length).toBeGreaterThan(1);
    expect(filled(rings, 24.85, 120.82)).toBe(true);
    expect(filled(rings, 24.8, 121.0)).toBe(false);
  });
});

/** 圖磚的海只在真的碰到中國時才不塗（2026-12-11 使用者說嘉義布袋 1～2 km 海的顏色不見） */
describe('碰到中國的範圍', () => {
  it('does not count the Taiwan Strait west of 120°E', () => {
    // 嘉義布袋外海、澎湖
    expect(chinaMask.touchesBox(23.0, 119.6, 23.7, 120.4)).toBe(false);
    expect(chinaMask.touchesBox(23.3, 119.2, 23.9, 119.9)).toBe(false);
  });
  it('counts boxes that reach the mainland near Kinmen and Xiamen', () => {
    expect(chinaMask.touchesBox(24.2, 117.9, 24.7, 118.6)).toBe(true);
    // 整個框在中國裡面
    expect(chinaMask.touchesBox(30.0, 110.0, 30.01, 110.01)).toBe(true);
  });
});
