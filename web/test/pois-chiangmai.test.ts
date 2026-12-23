import { describe, expect, it } from 'vitest';
import { CHIANG_MAI, localMatches } from '../src/find';
import { CHIANG_MAI_BOX, CHIANG_MAI_POIS } from '../src/pois-chiangmai';
import { joinSeams, laneNames, NAME_KM, nameKmAt } from '../src/streets';

/** 清邁的地標（2026-12-23 使用者說「標記清邁的路名以及地標」） */
describe('chiang mai landmarks', () => {
  it('常去的地方都有、都在清邁、名稱跟位置不重複、沒有泰文和簡體字', () => {
    const names = CHIANG_MAI_POIS.map(([n]) => n);
    expect(names).toEqual(expect.arrayContaining(['塔佩門', '帕邢寺', '柴迪隆寺', '素帖寺（雙龍寺）', '清邁大學', '清邁動物園', '瓦洛洛市場', 'MAYA 購物中心', 'One Nimman', '清邁機場', '週日夜市', '銀廟']));
    expect(new Set(names).size).toBe(names.length);
    const [s, w, n, e] = CHIANG_MAI_BOX;
    for (const [name, lat, lng, kind, ha] of CHIANG_MAI_POIS) {
      expect(lat > s && lat < n && lng > w && lng < e, name).toBe(true);
      expect(['airport', 'historic', 'temple', 'culture', 'attraction', 'fun', 'school', 'park', 'stadium', 'gov'], name).toContain(kind);
      expect(ha, name).toBeGreaterThanOrEqual(0);
      expect(name).not.toMatch(/[\u0E00-\u0E7F]|[迈场园馆门庙龙湾罗兰]/);
    }
  });
  it('古城裡的在護城河裡面，城外的在外面', () => {
    const at = (name: string): [number, number] => {
      const p = CHIANG_MAI_POIS.find(([n]) => n === name)!;
      return [p[1], p[2]];
    };
    const inside = ([lat, lng]: [number, number]): boolean => lat > 18.7812 && lat < 18.7955 && lng > 98.978 && lng < 98.9937;
    for (const n of ['帕邢寺', '柴迪隆寺', '清曼寺', '潘道寺', '三王紀念碑', '塔佩門', '週日夜市']) expect(inside(at(n)), n).toBe(true);
    for (const n of ['松德寺', '銀廟', '清邁夜市', '瓦洛洛市場', 'MAYA 購物中心', '悟孟寺', '素帖寺（雙龍寺）']) expect(inside(at(n)), n).toBe(false);
  });
  it('搜尋找得到清邁和裡面的地標，旁邊寫泰國；台灣的照舊排前面', () => {
    const d = { counties: [], towns: [['大安區', 25.0263, 121.5434, '臺北市'], CHIANG_MAI] as const, pois: [['大安森林公園', 25.0297, 121.5358, 'park', 26], ...CHIANG_MAI_POIS] as const };
    expect(localMatches('清邁', d, null)[0]).toMatchObject({ name: '清邁', area: '泰國', kind: '城市' });
    expect(localMatches('塔佩門', d, null)[0]).toMatchObject({ name: '塔佩門', area: '泰國', kind: '古蹟' });
    expect(localMatches('wat phra', d, null).length).toBeGreaterThan(0);
    expect(localMatches('大安', d, null).map((h) => h.name)).toEqual(['大安區', '大安森林公園']);
  });
  it('路在圖磚交界重疊的一小段接回來，不會折返；分開的、剛好接上的照舊', () => {
    const line = (...lats: number[]): Float64Array => Float64Array.from(lats.flatMap((lat) => [lat, 98.965]));
    // 尼曼路：兩張圖磚各多畫一點，中間還多一小段
    const got = joinSeams([line(18.79022, 18.79257), line(18.79129, 18.79457, 18.80126), line(18.79257, 18.79129)]);
    expect(got.map((l) => [...l].filter((_, i) => i % 2 === 0))).toEqual([[18.79022, 18.79257], [18.79257, 18.79457, 18.80126]]);
    // 方向相反的也一樣
    expect(joinSeams([line(18.79022, 18.79257), line(18.80126, 18.79129)]).map((l) => [l[0], l[l.length - 2]])).toEqual([[18.79022, 18.79257], [18.79257, 18.80126]]);
    const apart = [line(18.79, 18.791), line(18.791, 18.792), line(18.795, 18.796)];
    expect(joinSeams(apart)).toEqual(apart);
  });
  it('Soi（巷）不當大街', () => {
    const pts = Float64Array.from([18.79, 98.96, 18.79, 98.97]);
    expect(laneNames([{ name: 'Nimmanhaemin Road Soi 17', cls: 'tertiary', pts }, { name: 'Suthep Road', cls: 'secondary', pts }]).map((r) => r.cls)).toEqual(['minor', 'secondary']);
  });
  it('泰國 1 km 內就用細一級的路名，台灣和其他地方照舊', () => {
    expect(nameKmAt(18.79, 98.99)).toBe(1);
    for (const [lat, lng] of [[25.04, 121.55], [48.86, 2.35], [35.68, 139.76]]) expect(nameKmAt(lat, lng)).toBe(NAME_KM);
  });
});
