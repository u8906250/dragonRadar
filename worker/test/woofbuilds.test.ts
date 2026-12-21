import { describe, expect, it } from 'vitest';
import a from '../../web/public/woof3d/c/-1_-1.json';
import b from '../../web/public/woof3d/c/-1_0.json';
import c from '../../web/public/woof3d/c/0_-1.json';
import d from '../../web/public/woof3d/c/0_0.json';
import W from '../../web/public/woof3d/index.json';
import { expandParts, worldFootprint } from '../../web/src/woof-build';
import { toEN, WoofLand, type Pt } from '../../web/src/woof-land';
import { ZHONGSHAN_PARK } from '../../web/src/zhongshan';
import { placeProblems } from '../src/woofbuilds';

const land = new WoofLand(W, ZHONGSHAN_PARK.outline.map(([lat, lng]) => toEN(lat, lng)));
Object.entries({ '-1_-1': a, '-1_0': b, '0_-1': c, '0_0': d }).forEach(([k, v]) => land.add(k, v));
const ring = (at: Pt, size = 10): Pt[] => worldFootprint({ heading: 20 }, at, expandParts([{ s: 'box', at: [0, 0, 0], size: [size, size, 1] }]));

describe('汪星的作品蓋在哪', () => {
  const site = toEN(25.040892, 121.558529);
  it('空地可以', () => {
    expect(placeProblems(land, ring(site), [])).toEqual([]);
  });
  it('國館裡面不行；只有一角碰到、只是靠太近也不行', () => {
    expect(placeProblems(land, ring([0, 0]), [])[0]).toContain('只能蓋在國館外面');
    const south = Math.min(...ZHONGSHAN_PARK.outline.map(([lat, lng]) => toEN(lat, lng)[1]));
    const at: Pt = [0, 0];
    // 從國館裡往北走，走到第一個不在國館裡的地方：離外框不到 1 公尺
    while (land.inPark(at)) at[1] += 0.5;
    expect(south).toBeLessThan(0);
    expect(placeProblems(land, ring(at, 2), []).join()).toContain('只能蓋在國館外面');
  });
  it('跟別的作品重疊不行', () => {
    expect(placeProblems(land, ring(site), [{ id: 7, name: '小屋', ring: ring([site[0] + 8, site[1]]) }])[0]).toContain('#7 小屋');
    expect(placeProblems(land, ring(site), [{ id: 7, name: '小屋', ring: ring([site[0] + 20, site[1]]) }])).toEqual([]);
  });
  it('馬路、房子、河湖、斜坡上都可以蓋（2026-12-21 使用者說除了國館、別人的作品、不能做人，其他不需要限制）', () => {
    expect(placeProblems(land, ring(site, 78), [])).toEqual([]);
    expect(placeProblems(land, ring([site[0] - 200, site[1] + 150], 160), [])).toEqual([]);
  });
});
