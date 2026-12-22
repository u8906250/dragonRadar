import { describe, expect, it } from 'vitest';
import D from '../public/earth3d/xinyi.json';
import { EarthLand, type EarthLandData } from './earth-land';
import { toEN } from './woof-land';
import { ZHONGSHAN_PARK } from './zhongshan';

const land = new EarthLand(D as unknown as EarthLandData, ZHONGSHAN_PARK.outline.map(([lat, lng]) => toEN(lat, lng)));

describe('地球 3D 的土地（市政小幫手用）', () => {
  it('遮陽傘那裡是空地、旁邊有房子和馬路，國館、範圍外面分得出來', () => {
    expect(['open', 'green']).toContain(land.kindAt([446, -9.5]));
    expect(land.kindAt([0, 0])).toBe('park');
    expect(land.kindAt([700, 0])).toBe('unknown');
    const near = land.buildingsNear([453.5, -9.5], 40);
    expect(near.length).toBeGreaterThan(0);
    expect(land.kindAt([453.5 + near[0].e, -9.5 + near[0].n])).toBe('building');
    const map = land.asciiMap([453.5, -9.5], 60, 3);
    expect(map.join('')).toMatch(/=/);
    expect(map.join('')).toMatch(/#/);
    expect(land.heightAt()).toBe(0);
    expect(land.treesNear([453.5, -9.5], 150).length).toBeGreaterThan(0);
  });
});
