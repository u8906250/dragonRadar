import { describe, expect, it } from 'vitest';
import { countyLead, loadVillages, loadYear, nationalLead, partyColor, shadeOf, shapeAt, SHAPES, YEARS } from '../src/election';

const winner = async (year: number, county: string): Promise<string> => {
  const d = await loadYear(year);
  const c = d.data.counties.find((x) => x.name === county)!;
  return c.cands[countyLead(c).index][1];
};

describe('政黨雷達的資料', () => {
  it('has all 368 town shapes and every year covers them (1994 only Taipei and Kaohsiung)', async () => {
    expect(SHAPES).toHaveLength(368);
    expect(YEARS).toEqual([1994, 1996, 1998, 2000, 2002, 2004, 2006, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024, 2026]);
    const counties: Record<number, number> = { 1994: 2, 1996: 25, 1998: 25, 2000: 25, 2002: 25, 2004: 25, 2006: 25, 2008: 25 };
    for (const y of YEARS) {
      const d = await loadYear(y);
      expect(d.data.counties).toHaveLength(counties[y] ?? 22);
      expect(d.towns).toHaveLength(y === 1994 ? 23 : 368);
      for (const t of d.towns) expect(t.town.votes).toHaveLength(t.county.cands.length);
    }
  });
  it('maps old counties and renamed towns to today’s districts', async () => {
    const d = await loadYear(1998);
    const of = (lat: number, lng: number): string => {
      const t = d.byCode.get(shapeAt(lat, lng)!.code)!;
      return `${t.county.name}${t.town.name}`;
    };
    expect(of(25.0136, 121.4626)).toBe('臺北縣板橋市'); // 板橋車站
    expect(of(22.6400, 120.3150)).toBe('高雄市三民區'); // 高雄市三民區（不是高雄縣三民鄉）
    expect(of(23.2770, 120.7320)).toBe('高雄縣三民鄉'); // 現在的那瑪夏區
    expect(of(22.9970, 120.2030)).toBe('臺南市中西區'); // 1998 年的中區＋西區合成中西區
  });
  it('finds the town a point is in', async () => {
    const d = await loadYear(2022);
    const at = (lat: number, lng: number): string | undefined => {
      const code = shapeAt(lat, lng)?.code;
      const t = code ? d.byCode.get(code) : undefined;
      return t ? `${t.county.name}${t.town.name}` : undefined;
    };
    expect(at(25.0336, 121.5648)).toBe('臺北市信義區'); // 台北 101
    expect(at(25.0478, 121.517)).toBe('臺北市中正區'); // 台北車站
    expect(at(22.6118, 120.3003)).toBe('高雄市苓雅區'); // 85 大樓
    expect(at(24.8016, 120.9716)).toBe('新竹市東區'); // 新竹火車站
    expect(at(23.5, 122.5)).toBeUndefined(); // 太平洋
  });
  it('uses the official winners for past years', async () => {
    expect(await winner(1994, '臺北市')).toBe('陳水扁');
    expect(await winner(1998, '臺北市')).toBe('馬英九');
    expect(await winner(2006, '臺北縣')).toBe('周錫瑋');
    expect(await winner(2010, '新北市')).toBe('朱立倫');
    expect(await winner(2018, '臺北市')).toBe('柯文哲');
    expect(await winner(2018, '高雄市')).toBe('韓國瑜');
    expect(await winner(2022, '新竹市')).toBe('高虹安');
    expect(await winner(2022, '嘉義市')).toBe('黃敏惠'); // 12/18 重行選舉
  });
  it('shows the national winner for presidential elections, and each county’s top pair', async () => {
    const lead = async (y: number): Promise<string> => nationalLead((await loadYear(y)).data)!.cand[1];
    expect(await lead(1996)).toBe('李登輝／連戰');
    expect(await lead(2000)).toBe('陳水扁／呂秀蓮');
    expect(await lead(2024)).toBe('賴清德／蕭美琴');
    expect(nationalLead((await loadYear(2024)).data)!.share).toBeCloseTo(0.4005, 3);
    // 2024 臺北市：賴清德 587,899、侯友宜 587,258（縣市不套用全國的當選）
    expect(await winner(2024, '臺北市')).toBe('賴清德／蕭美琴');
    expect(await winner(2024, '新竹縣')).toBe('侯友宜／趙少康');
    expect(nationalLead((await loadYear(2022)).data)).toBeNull();
  });
  it('has village results for presidential elections (2024)', async () => {
    const d = await loadYear(2024);
    const v = await loadVillages(d)!;
    expect(v.list.filter((x) => x.votes).length).toBeGreaterThan(7600);
    const at = v.at(25.0336, 121.5648)!; // 台北 101
    expect(at.town.code).toBe('63000020'); // 信義區
    expect(at.shape.name).toMatch(/里$/);
    expect(at.votes).not.toBeNull();
    expect(at.votes!.reduce((a, b) => a + b, 0)).toBe(at.total);
    expect(loadVillages(await loadYear(2010))).toBeNull(); // 2014 年以前的縣市長沒有村里資料
  });
  it('has village results for 2026 from the election database (2026-11-30)', async () => {
    const d = await loadYear(2026);
    expect(d.data.updated).toBeNull();
    const v = await loadVillages(d)!;
    expect(v.list.filter((x) => x.votes).length).toBeGreaterThan(7600);
    // 中選會用造字寫的「糖廍里」（里代碼一樣、罕用字不比）也對得上
    const sugar = v.byCode.get('63000070015');
    expect(sugar?.shape.name).toBe('糖廍里');
    expect(sugar?.votes?.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
  it('colors by party and shades by share', () => {
    expect(partyColor('民主進步黨')).toBe('#1b9431');
    expect(partyColor('中國國民黨')).toBe('#1f3fb4');
    expect(shadeOf(0.2)).toBeCloseTo(shadeOf(0.35));
    expect(shadeOf(0.9)).toBeCloseTo(shadeOf(0.75));
    expect(shadeOf(0.6)).toBeGreaterThan(shadeOf(0.5));
  });
});
