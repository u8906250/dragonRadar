import { describe, expect, it } from 'vitest';
import { CANVAS_MAX_PX, canvasRatio, pickDot, readGlow, spriteFits, type DotHit } from '../src/blip-canvas';

const hit = (id: number, x: number, y: number, box: DotHit['box'] = null): DotHit => ({ id, ids: [id], x, y, r: 10, tip: `店${id}`, box });

describe('店家畫在畫布上', () => {
  it('照螢幕的清楚程度，最多 3 倍；太大張就降，不超過手機瀏覽器畫得出來的', () => {
    expect(canvasRatio(500, 700, 2)).toBe(2);
    expect(canvasRatio(500, 700, 4)).toBe(3);
    expect(canvasRatio(500, 700, 0)).toBe(1);
    const k = canvasRatio(2200, 2000, 3);
    expect(k).toBeLessThan(3);
    expect(2200 * k * 2000 * k).toBeLessThanOrEqual(CANVAS_MAX_PX * 1.001);
  });

  it('縮放中大小差一點的小圖可以沿用，停下來要剛好的大小', () => {
    expect(spriteFits(3, 2, true)).toBe(true);
    expect(spriteFits(1, 1.4, true)).toBe(true);
    expect(spriteFits(1, 2, true)).toBe(false);
    expect(spriteFits(1, 1.4, false)).toBe(false);
    expect(spriteFits(1, 1.001, false)).toBe(true);
  });

  it('點在圓上：最近的那一家；點在店名上：那一家；旁邊一點點：最近的；太遠：沒有', () => {
    const hits = [hit(1, 0, 0, { left: 12, right: 80, top: -6, bottom: 6 }), hit(2, 14, 0), hit(3, 200, 0)];
    expect(pickDot(hits, { x: 1, y: 0 }, 22)?.id).toBe(1);
    // 圖示蓋在別家的店名上：算那個圖示
    expect(pickDot(hits, { x: 16, y: 0 }, 22)?.id).toBe(2);
    expect(pickDot(hits, { x: 70, y: 3 }, 22)?.id).toBe(1);
    expect(pickDot(hits, { x: 200, y: 20 }, 22)?.id).toBe(3);
    expect(pickDot(hits, { x: 120, y: 60 }, 22)).toBeNull();
    expect(pickDot([], { x: 0, y: 0 }, 22)).toBeNull();
  });

  it('光暈從樣式讀顏色和模糊，其他濾鏡不管', () => {
    expect(readGlow('drop-shadow(rgb(255, 0, 128) 0px 0px 6px)')).toEqual({ color: 'rgb(255, 0, 128)', blur: 6 });
    expect(readGlow('drop-shadow(rgba(0, 0, 0, 0.5) 0px 0px 2.5px)')).toEqual({ color: 'rgba(0, 0, 0, 0.5)', blur: 2.5 });
    expect(readGlow('none')).toBeNull();
    expect(readGlow('grayscale(1)')).toBeNull();
  });
});
