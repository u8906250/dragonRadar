import { describe, expect, it } from 'vitest';
import { COUNTRY_FILL_CODE } from '../src/country-fill';
import { decodeRings } from '../src/geo';
import { isAlphabetic, labelSpanEm, labelUnits } from '../src/radar';
import { localName } from '../src/streets';
import { TH_LAND } from '../src/th-land';
import { REGION_MAP as TH } from '../src/thailand';

/** 泰國的地圖（2026-12-23 使用者說「幫我支援泰國的地圖」） */
const inRing = (lat: number, lng: number, r: Array<[number, number]>): boolean => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][0] > lat !== r[j][0] > lat && lng < ((r[j][1] - r[i][1]) * (lat - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) inside = !inside;
  }
  return inside;
};
/** 塗海照 evenodd：在奇數圈裡的是陸地（湖是挖空的圈） */
const isLand = (lat: number, lng: number, rings: Array<Array<[number, number]>>): boolean => rings.filter((r) => inRing(lat, lng, r)).length % 2 === 1;
const onLand = (lat: number, lng: number): boolean => TH_LAND.some((r) => inRing(lat, lng, r));
// main.ts 的 REGION_SLOTS
const BOX = { s: 5.5, w: 97.2, n: 20.6, e: 105.8 };

describe('thailand', () => {
  it('77 個府各寫一次、台灣人常去的城市和島都有，都在泰國，沒有簡體字', () => {
    const [far, near] = [TH.far.map(([n]) => n), TH.near.map(([n]) => n)];
    expect(far).toHaveLength(77);
    expect(new Set(far).size).toBe(77);
    expect(new Set(near).size).toBe(near.length);
    expect(far).toEqual(expect.arrayContaining(['曼谷', '清邁府', '普吉府', '喀比府', '大城府', '呵叻府']));
    expect(near).toEqual(expect.arrayContaining(['曼谷', '清邁', '清萊', '芭達雅', '普吉', '華欣', '蘇梅島', '喀比', '皮皮島', '大城', '合艾', '拜縣', '北碧']));
    for (const [name, lat, lng] of TH.far) {
      expect(name).toMatch(/^(曼谷|.+府)$/);
      expect(onLand(lat, lng), name).toBe(true);
    }
    // 小島不在拉遠的陸地範圍裡，看方框就好
    for (const [name, lat, lng] of TH.near) {
      expect(name).not.toMatch(/[红庄龙统骚乌兴镇榄裏]|市$/);
      expect(lat > BOX.s && lat < BOX.n && lng > BOX.w && lng < BOX.e, name).toBe(true);
    }
  });
  it('海岸是封閉的形狀、都在方框裡；分得出陸地、海、湖', () => {
    for (const r of TH.coast) {
      expect(r[0]).toEqual(r[r.length - 1]);
      for (const [lat, lng] of r) expect(lat >= BOX.s - 1e-9 && lat <= BOX.n + 1e-9 && lng >= BOX.w - 1e-9 && lng <= BOX.e + 1e-9).toBe(true);
    }
    for (const [name, lat, lng] of [['曼谷', 13.75, 100.52], ['清邁', 18.79, 98.98], ['普吉', 7.95, 98.35], ['蘇梅島', 9.5, 99.99], ['金邊', 11.56, 104.9], ['永珍', 17.97, 102.61]] as const) expect(isLand(lat, lng, TH.coast), name).toBe(true);
    for (const [name, lat, lng] of [['泰國灣', 11, 101], ['安達曼海', 8, 97.6], ['洞里薩湖', 12.85, 104.05]] as const) expect(isLand(lat, lng, TH.coast), name).toBe(false);
    expect(TH.lines.length).toBeGreaterThan(100);
  });
  it('拉遠只畫、只塗泰國的', () => {
    const fill = decodeRings(COUNTRY_FILL_CODE);
    for (const [name, lat, lng] of [['曼谷', 13.75, 100.52], ['清萊', 19.91, 99.83], ['烏汶', 15.24, 104.85], ['合艾', 7.0, 100.47], ['普吉', 7.95, 98.35]] as const) {
      expect(onLand(lat, lng), name).toBe(true);
      expect(isLand(lat, lng, fill), name).toBe(true);
    }
    for (const [name, lat, lng] of [['金邊', 11.56, 104.9], ['仰光', 16.84, 96.17], ['龍坡邦', 19.89, 102.14], ['檳城', 5.41, 100.33], ['吳哥窟', 13.41, 103.87]] as const) {
      expect(onLand(lat, lng), name).toBe(false);
      expect(isLand(lat, lng, fill), name).toBe(false);
    }
  });
  it('泰文的路名、站名寫英文；沒有英文的一個字一格不拆開母音和聲調；其他地方照舊', () => {
    expect(localName({ name: 'ถนนพญาไท', 'name:latin': 'Phaya Thai Road' })).toBe('Phaya Thai Road');
    expect(localName({ name: 'สยาม', name_en: 'Siam' })).toBe('Siam');
    expect(localName({ name: 'ซอยน้ำ' })).toBe('ซอยน้ำ');
    expect(localName({ name: '忠孝東路四段', name_en: 'Section 4, Zhongxiao East Road' })).toBe('忠孝東路四段');
    expect(labelUnits('ที่น้ำ 1')).toEqual(['ที่', 'น้ำ', ' ', '1']);
    expect(labelUnits('224巷')).toEqual(['224', '巷']);
  });
  it('字母的名稱照字母的寬度算（放得進一段路），中文、日文、韓文照舊一格一個字', () => {
    for (const t of ['Rama I Road', 'Rue de Rivoli', 'ถนน']) expect(isAlphabetic(t), t).toBe(true);
    for (const t of ['忠孝東路', '銀座通り', '세종대로', 'A 區', '224巷']) expect(isAlphabetic(t), t).toBe(false);
    expect(labelSpanEm('Phaya Thai Road')).toBeLessThan(9);
    expect(labelSpanEm('忠孝東路四段')).toBeCloseTo(5 * 1.12, 5);
  });
});
