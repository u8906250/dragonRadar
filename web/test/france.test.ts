import { describe, expect, it } from 'vitest';
import { decodeRings } from '../src/geo';
import { COUNTRY_FILL_CODE } from '../src/country-fill';
import { FR_LAND } from '../src/fr-land';
import { REGION_MAP as MAIN } from '../src/france';
import { CALAIS_MAP, PICARDY_MAP } from '../src/france-north';
import { REGION_MAP as CORSICA } from '../src/france-corsica';

const inRing = (lat: number, lng: number, r: Array<[number, number]>): boolean => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][0] > lat !== r[j][0] > lat && lng < ((r[j][1] - r[i][1]) * (lat - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) inside = !inside;
  }
  return inside;
};
/** 塗海照 evenodd：在奇數圈裡的是陸地（湖是挖空的圈） */
const isLand = (lat: number, lng: number, rings: Array<Array<[number, number]>>): boolean => rings.filter((r) => inRing(lat, lng, r)).length % 2 === 1;
const onLand = (lat: number, lng: number): boolean => FR_LAND.some((r) => inRing(lat, lng, r));
// main.ts 的 REGION_SLOTS（最後一個是荷蘭那一塊）
const BLOCKS = [
  { name: '本土', map: MAIN, box: { s: 42.2, w: -5.3, n: 49.9, e: 8.26 } },
  { name: '皮卡第', map: PICARDY_MAP, box: { s: 49.9, w: 0.3, n: 50.6, e: 5.0 } },
  { name: '加萊', map: CALAIS_MAP, box: { s: 50.6, w: 1.45, n: 51.3, e: 2.9 } },
  { name: '科西嘉', map: CORSICA, box: { s: 41.32, w: 8.4, n: 43.1, e: 9.7 } },
];
const NL_BOX = { s: 50.6, w: 2.9, n: 53.8, e: 7.6 };

describe('france', () => {
  it('has the 13 regions once each and the big cities, all on French land, with the names used in Taiwan', () => {
    const regions = BLOCKS.flatMap((b) => b.map.far.map(([n]) => n));
    expect(regions).toHaveLength(13);
    expect(new Set(regions)).toEqual(
      new Set(['上法蘭西', '諾曼第', '大東部', '法蘭西島', '布列塔尼', '羅亞爾河地區', '中央-羅亞爾河谷', '勃艮第-法蘭琪-康堤', '新亞奎丹', '奧弗涅-隆-阿爾卑斯', '普羅旺斯-蔚藍海岸', '奧克西塔尼', '科西嘉']),
    );
    const cities = BLOCKS.flatMap((b) => b.map.near.map(([n]) => n));
    expect(new Set(cities).size).toBe(cities.length);
    expect(cities).toEqual(expect.arrayContaining(['巴黎', '馬賽', '里昂', '土魯斯', '尼斯', '南特', '史特拉斯堡', '波爾多', '里爾', '坎城', '亞維儂', '加萊', '阿雅克肖']));
    for (const [name, lat, lng] of BLOCKS.flatMap((b) => [...b.map.far, ...b.map.near])) {
      expect(name).not.toMatch(/[兰区尔亚]|罗|里昂市/);
      expect(onLand(lat, lng), name).toBe(true);
    }
  });
  it('keeps each block inside its box, and the boxes do not overlap each other or the Dutch one', () => {
    for (const { name, map, box } of BLOCKS) {
      expect(map.coast.length, name).toBeGreaterThan(0);
      for (const ring of map.coast) for (const [lat, lng] of ring) expect(lat >= box.s - 1e-9 && lat <= box.n + 1e-9 && lng >= box.w - 1e-9 && lng <= box.e + 1e-9, name).toBe(true);
    }
    const all = [...BLOCKS.map((b) => b.box), NL_BOX];
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(a.n <= b.s || b.n <= a.s || a.e <= b.w || b.e <= a.w).toBe(true);
    // 大區界、國界都在本土那一個檔；海岸是封閉的形狀
    expect(MAIN.lines.length).toBeGreaterThan(10);
    for (const { map } of BLOCKS) for (const r of map.coast) expect(r[0]).toEqual(r[r.length - 1]);
  });
  it('tells land from sea and lakes', () => {
    for (const [name, lat, lng] of [['巴黎', 48.8623, 2.3654], ['布雷斯特', 48.4, -4.45], ['馬賽', 43.31, 5.42], ['日內瓦', 46.19, 6.12]] as const) expect(isLand(lat, lng, MAIN.coast), name).toBe(true);
    for (const [name, lat, lng] of [['比斯開灣', 45.5, -3], ['地中海', 42.8, 5], ['日內瓦湖', 46.42, 6.6], ['英吉利海峽', 49.7, -3]] as const) expect(isLand(lat, lng, MAIN.coast), name).toBe(false);
    expect(isLand(50.94, 1.88, CALAIS_MAP.coast)).toBe(true);
    expect(isLand(50.8, 1.5, CALAIS_MAP.coast)).toBe(false);
    expect(isLand(42.2, 9.1, CORSICA.coast)).toBe(true);
  });
  it('the road mask keeps France only', () => {
    for (const [name, lat, lng] of [['巴黎', 48.86, 2.35], ['里爾', 50.63, 3.06], ['敦克爾克', 51.03, 2.37], ['史特拉斯堡', 48.58, 7.74], ['尼斯', 43.7, 7.26], ['巴斯蒂亞', 42.7, 9.44]] as const) expect(onLand(lat, lng), name).toBe(true);
    for (const [name, lat, lng] of [['布魯塞爾', 50.85, 4.35], ['日內瓦', 46.2, 6.14], ['杜林', 45.07, 7.69], ['巴塞隆納', 41.39, 2.17], ['多佛', 51.13, 1.31], ['弗萊堡', 48.0, 7.85], ['澤西島', 49.2, -2.1]] as const) expect(onLand(lat, lng), name).toBe(false);
  });
  it('is tinted when zoomed out', () => {
    const fill = decodeRings(COUNTRY_FILL_CODE);
    expect(isLand(48.86, 2.35, fill)).toBe(true);
    expect(isLand(42.2, 9.1, fill)).toBe(true);
    expect(isLand(50.85, 4.35, fill)).toBe(false);
    expect(isLand(4.9, -52.3, fill)).toBe(false);
  });
});
