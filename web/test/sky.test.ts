import { describe, expect, it } from 'vitest';
import { altOf, azOf, CANIS_MAJOR, CANIS_MINOR, CONSTELLATIONS, moonEnu, moonLit, ORION, skyLook, type SkyStar, starEnu, sunEnu } from '../src/sky';

// 中山公園
const [LAT, LNG] = [25.0394, 121.5596];
const sunAt = (iso: string): { alt: number; az: number } => {
  const d = sunEnu(new Date(iso), LAT, LNG);
  return { alt: altOf(d), az: azOf(d) };
};
const moonAt = (iso: string): { alt: number; az: number; lit: number } => {
  const at = new Date(iso);
  const m = moonEnu(at, LAT, LNG);
  return { alt: altOf(m), az: azOf(m), lit: moonLit(sunEnu(at, LAT, LNG), m) };
};

describe('大犬座、小犬座（2026-12-22 使用者說的）', () => {
  const see = (s: SkyStar, iso: string): { alt: number; az: number } => {
    const d = starEnu(new Date(iso), s.ra, s.dec, LAT, LNG);
    return { alt: altOf(d), az: azOf(d) };
  };
  /** 兩顆星在天上差幾度 */
  const apart = (a: SkyStar, b: SkyStar): number => {
    const at = new Date('2026-12-23T01:00:00+08:00');
    const [p, q] = [starEnu(at, a.ra, a.dec, LAT, LNG), starEnu(at, b.ra, b.dec, LAT, LNG)];
    return (Math.acos(p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) * 180) / Math.PI;
  };
  const [sirius, procyon, betelgeuse] = [CANIS_MAJOR.stars[0], CANIS_MINOR.stars[0], ORION.stars[0]];
  it('冬季大三角：天狼星、南河三、參宿四差不多一樣遠（真的是 26～27 度）', () => {
    for (const d of [apart(sirius, procyon), apart(sirius, betelgeuse), apart(procyon, betelgeuse)]) {
      expect(d).toBeGreaterThan(25);
      expect(d).toBeLessThan(28);
    }
  });
  it('12 月底：傍晚還沒出來，晚上從東邊升起，半夜過後在南邊', () => {
    expect(see(sirius, '2026-12-22T18:00:00+08:00').alt).toBeLessThan(0);
    const up = see(sirius, '2026-12-22T21:00:00+08:00');
    expect(up.alt).toBeGreaterThan(15);
    expect(up.az).toBeGreaterThan(100);
    expect(up.az).toBeLessThan(140);
    // 最高的時候在正南邊，高 90 − 25 − 16.7 ≈ 48 度
    const top = see(sirius, '2026-12-23T00:35:00+08:00');
    expect(top.alt).toBeCloseTo(48.2, 0);
    expect(Math.abs(top.az - 180)).toBeLessThan(6);
    expect(see(procyon, '2026-12-23T01:30:00+08:00').alt).toBeGreaterThan(65);
  });
  it('每顆星都在自己的星座附近；天狼星最亮', () => {
    for (const c of [CANIS_MAJOR, CANIS_MINOR]) for (const s of c.stars) expect(apart(c.stars[0], s), s.name).toBeLessThan(18);
    for (const c of CONSTELLATIONS) for (const s of c.stars) expect(s.mag).toBeGreaterThanOrEqual(sirius.mag);
    for (const c of CONSTELLATIONS) for (const [a, b] of c.lines) expect(c.stars[a] && c.stars[b]).toBeTruthy();
  });
});

describe('3D 國館的天空（v1.777）', () => {
  it('puts the sun where Taipei sees it', () => {
    // 11/22 中午：南邊、高約 45 度（90 − 25 − 20）
    const noon = sunAt('2026-11-22T12:00:00+08:00');
    expect(noon.alt).toBeCloseTo(44.7, 0);
    expect(Math.abs(noon.az - 180)).toBeLessThan(10);
    // 日出約 6:13、日落約 17:05
    expect(sunAt('2026-11-22T06:00:00+08:00').alt).toBeLessThan(0);
    expect(sunAt('2026-11-22T06:30:00+08:00').alt).toBeGreaterThan(0);
    expect(sunAt('2026-11-22T06:30:00+08:00').az).toBeGreaterThan(100);
    expect(sunAt('2026-11-22T16:55:00+08:00').alt).toBeGreaterThan(0);
    expect(sunAt('2026-11-22T17:15:00+08:00').alt).toBeLessThan(0);
    // 夏至中午快到頭頂（台北在北回歸線南邊一點）
    expect(sunAt('2026-06-21T12:05:00+08:00').alt).toBeGreaterThan(85);
  });
  it('puts the moon where it is, with its phase', () => {
    // 2026-11-24 滿月：快全亮，半夜高高在南邊（赤緯約 +20 度）
    const full = moonAt('2026-11-24T23:30:00+08:00');
    expect(full.lit).toBeGreaterThan(0.97);
    expect(full.alt).toBeGreaterThan(70);
    // 2026-11-09 新月：幾乎看不到
    expect(moonAt('2026-11-09T12:00:00+08:00').lit).toBeLessThan(0.03);
    // 上弦月（11/17）：一半亮，傍晚在南邊天上
    const half = moonAt('2026-11-17T19:00:00+08:00');
    expect(half.lit).toBeGreaterThan(0.4);
    expect(half.lit).toBeLessThan(0.6);
    expect(half.alt).toBeGreaterThan(30);
    expect(Math.abs(half.az - 200)).toBeLessThan(30);
  });
  it('turns the sky from day to night by the sun', () => {
    const day = skyLook(40);
    expect(day.night).toBe(0);
    expect(day.horizon).toBe(0xcfe0ea);
    expect(day.sunI).toBeCloseTo(1.9);
    // 日落：地平線偏橘、路燈快亮了
    const set = skyLook(0);
    expect((set.horizon >> 16) & 255).toBeGreaterThan(set.horizon & 255);
    expect(set.night).toBeCloseTo(0.25);
    // 天黑透：路燈全亮、沒有太陽光，城市的天空不會全黑
    const night = skyLook(-30);
    expect(night.night).toBe(1);
    expect(night.sunI).toBe(0);
    expect(night.hemiI).toBeGreaterThan(0.5);
    expect(night.zenith).toBe(0x0d1a3a);
    // 中間照比例慢慢變
    expect(skyLook(-1).hemiI).toBeLessThan(set.hemiI);
    expect(skyLook(-1).hemiI).toBeGreaterThan(skyLook(-3).hemiI);
  });
});
