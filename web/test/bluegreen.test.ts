import { describe, expect, it } from 'vitest';
import { BG_ELECTIONS, loadBlueGreen } from '../src/bluegreen';

describe('藍綠分析（2026-12-03）', () => {
  it('matches the totals worked out with the user', async () => {
    const rows = await loadBlueGreen();
    expect(rows.filter((r) => r.year >= 2014).map((r) => [r.label, r.green, r.blue])).toEqual([
      ['2014 縣市長', 6762162, 5499622],
      ['2016 總統', 6894744, 5390226],
      ['2016 立委政黨票', 6804533, 5385606],
      ['2018 縣市長', 4897431, 7609402],
      ['2020 總統', 8170231, 6130709],
      ['2020 立委政黨票', 6945101, 7215037],
      ['2022 縣市長', 4917847, 6573128],
      ['2024 總統', 5586019, 8361487],
      ['2024 立委政黨票', 5730138, 8046598],
      ['2026 縣市長', 6095598, 6461358],
    ]);
  });
  it('adds 1996–2012 with the independents the user decided on', async () => {
    const rows = await loadBlueGreen();
    expect(rows.filter((r) => r.year < 2014).map((r) => [r.label, r.green, r.blue])).toEqual([
      ['1996 總統', 2274586, 8491533],
      ['1997/98 縣市長', 4540874, 5422287],
      ['2000 總統', 4977697, 7686696],
      ['2001/02 縣市長', 4723908, 5804266],
      ['2004 總統', 6471970, 6442452],
      ['2005/06 縣市長', 4840756, 6090343],
      ['2008 立委政黨票', 4013466, 5767107],
      ['2008 總統', 5444949, 7659014],
      ['2009/10 縣市長', 5782882, 6156167],
      ['2012 總統', 6093578, 7260727],
      ['2012 立委政黨票', 5964787, 7197285],
    ]);
  });
  it('finds every independent counted as green in its election', async () => {
    const { GREEN_PEOPLE } = await import('../src/bluegreen');
    for (const p of GREEN_PEOPLE) {
      const rows = (await BG_ELECTIONS.find((e) => e.key === p.election)!.load()).national;
      expect(rows.some((r) => r.county === p.county && r.name === p.name)).toBe(true);
    }
  });
  it('adds the counties up to the national numbers', async () => {
    for (const e of await loadBlueGreen()) {
      if (!e.counties) continue;
      expect(e.counties.length).toBeGreaterThanOrEqual(22);
      expect(e.counties.reduce((a, c) => a + c.green, 0)).toBe(e.green);
    }
  });
});
