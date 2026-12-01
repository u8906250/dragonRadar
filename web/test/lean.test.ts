import { describe, expect, it } from 'vitest';
import { cityShare, cityShift, cityWhyMedian, coreIdx, idx, LEAN_CITIES, LEAN_ELECTIONS, leanPaint, leanVillage, leanVillages, pearson, pointsText, ranked, sideText, whyMeans, whyOf, whyStats, whySummary, whyText } from '../src/lean';

/** 一里每一次的 [綠, 藍, 有效票]（-1 是對不上） */
const row = (...xs: Array<[number, number, number] | null>): number[] => xs.flatMap((x) => x ?? [-1, -1, -1]);

describe('藍綠（2026-12-01）', () => {
  it('has the eight elections and both cities', () => {
    expect(LEAN_ELECTIONS.map((e) => e.year)).toEqual([2012, 2014, 2016, 2018, 2020, 2022, 2024, 2026]);
    expect(LEAN_CITIES['63000'].name).toBe('臺北市');
    expect(LEAN_CITIES['65000'].name).toBe('新北市');
    // 2014 臺北市長民進黨沒推人；2018 臺北市長民進黨第三，不算正面對決
    expect(LEAN_CITIES['63000'].elections[idx(2014)]).toBeNull();
    expect(LEAN_CITIES['63000'].elections[idx(2018)]?.top2).toBe(false);
    expect(coreIdx('63000').map((i) => LEAN_ELECTIONS[i].year)).toEqual([2012, 2016, 2020, 2022, 2024, 2026]);
    expect(coreIdx('65000')).toHaveLength(8);
    // 全市兩黨票：2026 臺北市長 沈伯洋 664,586、蔣萬安 781,312
    expect(cityShare('63000', idx(2026))).toBeCloseTo(664586 / (664586 + 781312), 6);
    expect(cityShift('65000')).toBeGreaterThan(0.1);
  });
  it('works out one village: two-party share, average, steady, trend, shift', () => {
    const v = leanVillage('63000010099', row([600, 400, 1100], null, [700, 300, 1000], [200, 500, 1000], [650, 350, 1000], [550, 450, 1300], [500, 300, 1200], [600, 400, 1000]));
    expect(v.city).toBe('63000');
    expect(v.share[0]).toBeCloseTo(0.6);
    expect(v.share[1]).toBeNull();
    expect(v.deep).toBeCloseTo((0.6 + 0.7 + 0.65 + 0.625) / 4);
    // 2018 臺北市長藍贏但不算，其他每次都綠贏
    expect(v.steady).toBe('green');
    expect(v.shift).toBeCloseTo(0.6 - 0.55);
    expect(v.small).toBe(false);
    const swing = leanVillage('63000010098', row([400, 600, 1000], null, [700, 300, 1000], [200, 500, 1000], [650, 350, 1000], [550, 450, 1000], [500, 300, 200], [600, 400, 1000]));
    expect(swing.steady).toBe('swing');
    expect(swing.small).toBe(true);
    // 少一次總統：沒有平均、不排
    const gap = leanVillage('65000010097', row(null, [1, 1, 2], [1, 1, 2], [1, 1, 2], [1, 1, 2], [1, 1, 2], [1, 1, 2], [1, 1, 2]));
    expect(gap.deep).toBeNull();
    expect(gap.steady).toBeNull();
    expect(gap.trend).toBeNull();
  });
  it('paints by mode', () => {
    const v = leanVillage('63000010099', row([800, 200, 1000], null, [800, 200, 1000], [1, 1, 2], [800, 200, 1000], [500, 500, 1000], [800, 200, 1000], [400, 600, 1000]));
    expect(leanPaint(v, 'deep')).toEqual({ side: 'green', strength: 1 });
    expect(leanPaint(v, 'shift')).toEqual({ side: 'blue', strength: expect.closeTo(0.1 / 0.15, 6) });
    // 2022 平手：不算每次都綠贏
    expect(leanPaint(v, 'steady')?.side).toBe('swing');
  });
  it('ranks the real villages, leaving out the tiny ones', () => {
    const all = leanVillages();
    expect(all.length).toBeGreaterThan(1400);
    const r = ranked('63000', (v) => v.deep);
    expect(r.length).toBeGreaterThan(400);
    expect(r.every((v) => !v.small && v.city === '63000')).toBe(true);
    expect(r[0].deep!).toBeGreaterThan(r[r.length - 1].deep!);
    expect(r[0].deep!).toBeGreaterThan(0.7);
  });
  it('writes the numbers', () => {
    expect(sideText(0.62)).toBe('綠 62%');
    expect(sideText(0.3)).toBe('藍 70%');
    expect(pointsText(0.032)).toBe('+3.2');
    expect(pointsText(-0.015)).toBe('−1.5');
  });
  it('has the background of every village and relates it to the votes', () => {
    // 大安區龍坡里：內政部 2025 年 12 月、114 年底，財政部 112 年度（中位數 906 千元）
    const w = whyOf('63000030011')!;
    expect(w.income).toBe(906);
    expect(w.uni).toBeGreaterThan(0.6);
    expect(w.old).toBeGreaterThan(0.2);
    expect(leanVillages().every((v) => whyOf(v.code) !== null)).toBe(true);
    expect(whyText('income', 906)).toBe('90.6 萬');
    expect(whyText('uni', 0.523)).toBe('52%');
    expect(whyText('indig', 0.0083)).toBe('0.8%');
    expect(cityWhyMedian('63000', 'uni')).toBeGreaterThan(0.3);
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1);
    // 兩個市都是大學以上越多的里越藍
    for (const city of ['63000', '65000']) {
      const st = whyStats(city, (v) => v.deep);
      const uni = st.find((x) => x.key === 'uni')!;
      expect(uni.r).toBeLessThan(-0.4);
      expect(uni.bottom).toBeGreaterThan(uni.top);
    }
    const text = whySummary(
      [
        { key: 'uni', label: '大學以上', phrase: '大學以上的比例', r: -0.56, top: 0.37, bottom: 0.52 },
        { key: 'young', label: '20～39 歲', phrase: '20～39 歲的比例', r: 0.22, top: 0.22, bottom: 0.21 },
        { key: 'old', label: '65 歲以上', phrase: '65 歲以上的比例', r: -0.07, top: 0.25, bottom: 0.25 },
      ],
      '越綠',
      '越藍',
    );
    expect(text).toBe('大學以上的比例越高的里越藍（明顯，−0.56）；20～39 歲的比例越高的里越綠（有一點，0.22）；65 歲以上關係不大');
    expect(whyMeans([]).uni).toBeNull();
  });
});
