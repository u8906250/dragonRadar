import { describe, expect, it } from 'vitest';
import { laterLook, startClarity } from '../src/radar';

const WEEK = 7 * 24 * 3600;
const H = 3600;

describe('稍後開始的越近越清楚（2026-12-11）', () => {
  it('starts fully clear at the 30-minute mark and fades over a week, changing most in the first hours', () => {
    expect(startClarity(30 * 60, WEEK)).toBe(1);
    expect(startClarity(10 * 60, WEEK)).toBe(1);
    const at = [1, 3, 12, 24, 72].map((h) => startClarity(h * H, WEEK));
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeLessThan(at[i - 1]);
    expect(at[0]).toBeGreaterThan(0.9);
    expect(at[4]).toBeLessThan(0.2);
    expect(startClarity(WEEK, WEEK)).toBe(0);
    expect(startClarity(30 * 24 * H, WEEK)).toBe(0);
  });
  it('uses the shorter time range when one is picked', () => {
    expect(startClarity(3 * H, 3 * H)).toBe(0);
    expect(startClarity(H, 3 * H)).toBeGreaterThan(0.4);
    expect(startClarity(H, 0)).toBe(1);
  });
  it('maps clarity to a clearly wider gray and opacity range, never as strong as starting soon', () => {
    expect(laterLook(1)).toEqual({ gray: 0.2, opacity: 0.85 });
    expect(laterLook(0).gray).toBeCloseTo(0.75);
    expect(laterLook(0).opacity).toBeCloseTo(0.35);
    expect(laterLook(2)).toEqual(laterLook(1));
  });
});
