import { describe, expect, it } from 'vitest';
import { BG_ELECTIONS, loadBlueGreen } from '../src/bluegreen';

describe('藍綠分析（2026-12-03）', () => {
  it('matches the totals worked out with the user', async () => {
    const rows = await loadBlueGreen();
    expect(rows.map((r) => [r.label, r.green, r.blue])).toEqual([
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
      expect(e.counties).toHaveLength(22);
      expect(e.counties.reduce((a, c) => a + c.green, 0)).toBe(e.green);
    }
  });
});
