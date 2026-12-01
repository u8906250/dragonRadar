import { describe, expect, it } from 'vitest';
import { countyLead, loadAnyVillages, loadSeats, loadVillages, loadYear, nationalLead, partyColor, seatsByParty, shadeOf, shapeAt, SHAPES, YEARS, type SeatKind, type SeatVillageSet } from '../src/election';
import { STOPS_OF } from '../src/election-years';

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

describe('議員、立委、政黨票（v1.900）', () => {
  it('has every year with the towns, and each part has a vote for every candidate of its district', async () => {
    for (const kind of ['council', 'legis', 'party'] as SeatKind[]) {
      for (const { id } of STOPS_OF[kind]) {
        const d = await loadSeats(kind, id);
        // 2005 臺東市、臺西鄉資料庫沒有分區的票
        expect(d.towns.length).toBeGreaterThanOrEqual(kind === 'council' && id === 2006 ? 366 : 368);
        for (const t of d.towns) {
          expect(t.parts.length).toBeGreaterThan(0);
          for (const [di, ...votes] of t.parts) expect(votes).toHaveLength(t.county.districts[di].cands.length);
        }
        // 議員、立委每個選區都有人當選
        if (kind !== 'party') for (const c of d.data.counties) for (const dist of c.districts) expect(dist.cands.some((x) => x[4] > 0)).toBe(true);
      }
    }
  });
  it('legislators: single-member districts, towns split across districts', async () => {
    const d = await loadSeats('legis', 2024);
    expect(d.data.counties.reduce((a, c) => a + c.districts.length, 0)).toBe(73);
    for (const c of d.data.counties) for (const dist of c.districts) expect(dist.cands.filter((x) => x[4] > 0)).toHaveLength(1);
    const taipei = d.data.counties.find((c) => c.name === '臺北市')!;
    expect(taipei.districts[0].name).toBe('第 1 選區');
    expect(taipei.districts[0].cands.find((x) => x[4] > 0)![1]).toBe('吳思瑤');
    // 板橋區分屬第 6、第 7 選區
    const banqiao = d.byCode.get('65000010')!;
    expect(banqiao.parts.map((p) => banqiao.county.districts[p[0]].name)).toEqual(['第 6 選區', '第 7 選區']);
    expect(seatsByParty(d.data.counties).reduce((a, x) => a + x[1], 0)).toBe(73);
  });
  it('party list: national seats, every county one ballot', async () => {
    const d = await loadSeats('party', 2024);
    const seats = Object.fromEntries((d.data.national ?? []).filter((x) => x[3] > 0).map((x) => [x[1], x[3]]));
    expect(seats).toEqual({ 民主進步黨: 13, 中國國民黨: 13, 台灣民眾黨: 8 });
    for (const c of d.data.counties) expect(c.districts).toHaveLength(1);
    // 塗色照政黨票最高的
    const t = d.byCode.get('63000020')!; // 臺北市信義區
    expect(['民主進步黨', '中國國民黨', '台灣民眾黨']).toContain(t.party);
    expect(t.share).toBeGreaterThan(0.25);
  });
  it('council: party totals color each area, Taipei has 6 districts', async () => {
    const d = await loadSeats('council', 2022);
    const taipei = d.data.counties.find((c) => c.name === '臺北市')!;
    expect(taipei.districts).toHaveLength(6);
    for (const t of taipei.towns) expect(t.parts).toHaveLength(1);
    const t = d.byCode.get('63000020')!;
    const [di, ...votes] = t.parts[0];
    // 政黨總得票：同一黨的候選人加起來
    const sums = new Map<string, number>();
    taipei.districts[di].cands.forEach((x, i) => sums.set(x[2], (sums.get(x[2]) ?? 0) + votes[i]));
    const top = [...sums].sort((a, b) => b[1] - a[1])[0];
    expect(t.party).toBe(top[0]);
    expect(t.share).toBeCloseTo(top[1] / votes.reduce((a, b) => a + b, 0), 6);
    expect((await loadSeats('council', 2026)).data.counties).toHaveLength(22);
    expect((await loadSeats('council', 2006)).byCode.get('10014010')).toBeUndefined(); // 2005 臺東市
  });
  it('has village results for seats', async () => {
    const d = await loadSeats('legis', 2024);
    const v = (await loadAnyVillages(d)!) as SeatVillageSet;
    expect(v.list.filter((x) => x.matched).length).toBeGreaterThan(7600);
    const at = v.at(25.0336, 121.5648)!; // 台北 101
    expect(at.town.code).toBe('63000020');
    expect(at.matched).toBe(true);
    expect(at.parts).toHaveLength(1);
    expect(at.town.county.districts[at.parts[0][0]].name).toBe('第 7 選區');
    expect(at.total).toBe(at.parts[0].slice(1).reduce((a, b) => a + b, 0));
  });
});
