import { describe, expect, it } from 'vitest';
import { FramePace, PACE_SCALE } from '../src/frame-pace';

/** 跑幾秒：這一級一格要多久（毫秒） */
const run = (p: FramePace, sec: number, ms: (scale: number) => number): number => {
  let changes = 0;
  for (let t = 0; t < sec * 1000; ) {
    const d = ms(p.scale);
    t += d;
    if (p.frame(d)) changes++;
  }
  return changes;
};

describe('3D 畫得慢的時候自動畫粗一點（2026-12-22 使用者說「坐車的時候 看路上還是卡卡的」）', () => {
  it('順的時候不動', () => {
    const p = new FramePace();
    expect(run(p, 60, () => 16.7)).toBe(0);
    expect(p.scale).toBe(1);
  });
  it('顯示卡太慢：幾秒內降到順，之後不會一直換來換去', () => {
    const p = new FramePace();
    // 一格要多久照像素多少算：最細的時候 40 毫秒
    const gpu = (k: number): number => Math.max(16.7, 40 * k * k);
    run(p, 6, gpu);
    expect(gpu(p.scale)).toBeLessThanOrEqual(24);
    const at = p.level;
    expect(run(p, 120, gpu)).toBeLessThanOrEqual(4);
    expect(Math.abs(p.level - at)).toBeLessThanOrEqual(1);
    expect(run(p, 120, gpu)).toBe(0);
  });
  it('螢幕固定一秒 60 次：降一級看不出變快，也會降到順', () => {
    const p = new FramePace();
    // 最細的時候一格 32 毫秒：畫得完才換，等下一次 16.7 的倍數
    const gpu = (k: number): number => Math.ceil((32 * k * k) / 16.7) * 16.7;
    run(p, 6, gpu);
    expect(gpu(p.scale)).toBeLessThan(17);
    run(p, 60, gpu);
    expect(run(p, 60, gpu)).toBe(0);
    expect(gpu(p.scale)).toBeLessThan(17);
  });
  it('慢的不是像素（省電模式一秒 30 格）：還原，不會只變糊', () => {
    const p = new FramePace();
    run(p, 30, () => 33.3);
    expect(p.scale).toBe(1);
    expect(run(p, 60, () => 33.3)).toBe(0);
  });
  it('一時忙（剛載入）降了，順了以後畫細回來', () => {
    const p = new FramePace();
    run(p, 3, (k) => 34 * k);
    expect(p.level).toBeGreaterThan(0);
    run(p, 90, () => 16.7);
    expect(p.level).toBe(0);
  });
  it('偶爾停一下、切到別的分頁不算慢', () => {
    const p = new FramePace();
    for (let i = 0; i < 2000; i++) p.frame(i % 40 === 0 ? 300 : i % 333 === 0 ? 5000 : 16.7);
    expect(p.level).toBe(0);
    expect(PACE_SCALE[0]).toBe(1);
  });
});
