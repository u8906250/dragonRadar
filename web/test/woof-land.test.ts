import { describe, expect, it } from 'vitest';
import a from '../public/woof3d/c/-1_-1.json';
import b from '../public/woof3d/c/-1_0.json';
import c from '../public/woof3d/c/0_-1.json';
import d from '../public/woof3d/c/0_0.json';
import W from '../public/woof3d/index.json';
import { toEN, toLL, WoofLand } from '../src/woof-land';
import { ZHONGSHAN_PARK } from '../src/zhongshan';

const land = new WoofLand(W, ZHONGSHAN_PARK.outline.map(([lat, lng]) => toEN(lat, lng)));
Object.entries({ '-1_-1': a, '-1_0': b, '0_-1': c, '0_0': d }).forEach(([k, v]) => land.add(k, v));

describe('汪星的土地', () => {
  it('經緯度換公尺再換回來一樣', () => {
    const [lat, lng] = toLL(...toEN(25.0412, 121.5561));
    expect(lat).toBeCloseTo(25.0412, 9);
    expect(lng).toBeCloseTo(121.5561, 9);
  });
  it('國館裡面、外框附近', () => {
    expect(land.kindAt([0, 0])).toBe('park');
    expect(land.heightAt([0, 0])).toBe(0);
    expect(land.parkDist([0, 0])).toBe(0);
  });
  it('北邊那塊空地：沒有東西、平的，離國館有一段距離', () => {
    const p = toEN(25.040892, 121.558529);
    expect(land.kindAt(p, 5)).toBe('open');
    expect(Math.abs(land.heightAt(p))).toBeLessThan(0.5);
    expect(land.parkDist(p)).toBeGreaterThan(40);
  });
  it('單車山當成有東西', () => {
    expect(land.kindAt([-217, -150])).toBe('building');
  });
  it('找空地：每一個圓裡都沒有房子、馬路、水、國館，彼此不重疊，佔走的不再給', () => {
    const s = land.openSites([0, 0], 400, 12, 8);
    expect(s.length).toBeGreaterThan(3);
    for (const x of s)
      for (let k = 0; k < 12; k++) {
        const q: [number, number] = [x.e + Math.cos((k * Math.PI) / 6) * x.r * 0.85, x.n + Math.sin((k * Math.PI) / 6) * x.r * 0.85];
        expect(['open', 'green']).toContain(land.kindAt(q));
      }
    const t = s[0];
    const taken: Array<[number, number]> = [[-t.r, -t.r], [t.r, -t.r], [t.r, t.r], [-t.r, t.r]].map(([x, y]) => [t.e + x, t.n + y]);
    expect(land.openSites([0, 0], 400, 12, 8, [taken]).some((x) => x.e === t.e && x.n === t.n)).toBe(false);
  });
  it('字元地圖：中間是 +，國館是 P', () => {
    const m = land.asciiMap([0, 0], 20, 10);
    expect(m).toHaveLength(5);
    expect(m[2][2]).toBe('+');
    expect(m[0][0]).toBe('P');
  });
});
