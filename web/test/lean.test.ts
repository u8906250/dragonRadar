import { describe, expect, it } from 'vitest';
import { cityShare, cityTurnout, cityWhyMedian, coreIdx, gapWord, idx, incumbent, pointsText, rateText, shiftStory, turnoutStory, LEAN_CITIES, LEAN_ELECTIONS, leanPaint, leanVillage, leanVillages, pearson, ranked, sideText, whyMeans, whyOf, whyPlain, whyStats, whyText } from '../src/lean';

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
    expect(cityShare('65000', idx(2026))! - cityShare('65000', idx(2022))!).toBeGreaterThan(0.1);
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
    expect(gap.shift).toBeCloseTo(0);
  });
  it('paints by mode', () => {
    const v = leanVillage('63000010099', row([800, 200, 1000], null, [800, 200, 1000], [1, 1, 2], [800, 200, 1000], [500, 500, 1000], [800, 200, 1000], [400, 600, 1000]));
    expect(leanPaint(v, 'deep')).toEqual({ side: 'green', strength: 1 });
    expect(leanPaint(v, 'shift')).toEqual({ side: 'blue', strength: expect.closeTo(0.1 / 0.15, 6) });
    // 2022 平手：不算每次都綠贏
    expect(v.steady).toBe('swing');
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

  });
  it('has the background of every village and relates it to the votes', () => {
    // 大安區龍坡里：內政部 2025 年 12 月、114 年底，財政部 112 年度（中位數 906 千元）
    const w = whyOf('63000030011')!;
    expect(w.income).toBe(906);
    expect(w.uni).toBeGreaterThan(0.6);
    expect(w.old).toBeGreaterThan(0.2);
    expect(leanVillages().every((v) => whyOf(v.code) !== null)).toBe(true);
    expect(whyText('income', 906)).toBe('91 萬');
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
    // 白話：差得明顯的說比較大的那一邊，差不多的合成一句，中間的不說（v1.912 使用者說要簡單）
    const text = whyPlain(
      [
        { key: 'uni', r: -0.56, top: 0.37, bottom: 0.52 },
        { key: 'income', r: -0.45, top: 555, bottom: 708 },
        { key: 'young', r: 0.3, top: 0.22, bottom: 0.21 },
        { key: 'old', r: -0.07, top: 0.25, bottom: 0.25 },
      ],
      '最綠的里',
      '最藍的里',
    );
    expect(text).toBe('最藍的里，大學畢業的比較多（52%，最綠的里 37%）；最藍的里，所得中位數比較高（71 萬，最綠的里 56 萬）；65 歲以上差不多');
    expect(whyMeans([]).uni).toBeNull();
  });
  it('works out where the 2026 shift came from (2026-12-01)', () => {
    const tp = shiftStory('63000')!;
    // 2022 黃珊珊等其他候選人 35 萬票，2026 幾乎沒有
    expect(tp.names).toEqual({ green: ['陳時中', '沈伯洋'], blue: ['蔣萬安', '蔣萬安'], third: '黃珊珊' });
    expect(tp.before[2]).toBeGreaterThan(300_000);
    expect(tp.after[2]).toBeLessThan(20_000);
    expect(tp.before[0] + tp.before[1] + tp.before[2]).toBe(tp.before[3]);
    // 比 2022 綠、比 2024 總統藍
    expect(tp.vs2024!.share26).toBeLessThan(tp.vs2024!.share24);
    expect(tp.vs2024!.bluer).toBeGreaterThan(0.9);
    expect(tp.thirdR).toBeLessThan(0);
    expect(tp.incumbent).toEqual([null, 'blue']);
    const ntp = shiftStory('65000')!;
    expect(ntp.names.third).toBeNull();
    expect(ntp.after[1]).toBeLessThan(ntp.before[1]);
    expect(ntp.blueFell).toBeGreaterThan(ntp.n / 2);
    // 投票數多最多的里多出來的票大多投給綠；投票數沒變的里藍少綠多
    expect(ntp.growth.top[1] - ntp.growth.top[2]).toBeGreaterThan(0.2);
    expect(ntp.growth.bottom[2]).toBeLessThan(0);
    expect(ntp.incumbent).toEqual(['blue', null]);
    expect(ntp.districts[0].after - ntp.districts[0].before).toBeGreaterThan(ntp.districts.at(-1)!.after - ntp.districts.at(-1)!.before);
    // 2018 臺北市長是柯文哲當選：2022 沒有現任
    expect(incumbent('63000', idx(2022))).toBeNull();
    expect(incumbent('63000', idx(2024))).toBeNull();
  });
});

describe('投票率跟年齡（2026-12-02）', () => {
  it('has the official city turnout and every village with 2026 votes', () => {
    // 中選會選舉概況表：2026 臺北市長選舉人 2,031,431、投票 1,465,498；2022 新北市長 3,316,517、1,877,186
    expect(cityTurnout('63000')[1]).toBeCloseTo(1465498 / 2031431, 6);
    expect(cityTurnout('65000')[0]).toBeCloseTo(1877186 / 3316517, 6);
    const vs = leanVillages();
    expect(vs.filter((v) => v.votes[idx(2026)] && v.turnout[1] === null)).toHaveLength(0);
    expect(vs.filter((v) => v.votes[idx(2022)] && v.turnout[0] === null)).toHaveLength(0);
    for (const v of vs) for (const t of v.turnout) if (t !== null) expect(t).toBeGreaterThan(0.15), expect(t).toBeLessThan(1);
  });
  it('paints above the city purple-side (high), below orange-side (low)', () => {
    const c = cityTurnout('63000')[1]!;
    const v = { ...leanVillages().find((x) => x.city === '63000')!, turnout: [null, c + 0.03] as [number | null, number | null] };
    expect(leanPaint(v, 'turnout')).toEqual({ side: 'high', strength: expect.closeTo(0.5, 5) });
    expect(leanPaint({ ...v, turnout: [null, c - 0.09] }, 'turnout')).toEqual({ side: 'low', strength: 1 });
    expect(leanPaint({ ...v, turnout: [null, null] }, 'turnout')).toBeNull();
  });
  it('splits villages into five age groups and compares turnout', () => {
    const st = turnoutStory('63000')!;
    expect(st.n).toBeGreaterThan(400);
    for (const a of st.ages) {
      expect(a.groups).toHaveLength(5);
      // 照比例從少到多
      for (let i = 1; i < 5; i++) expect(a.groups[i].share).toBeGreaterThanOrEqual(a.groups[i - 1].share);
      for (const g of a.groups) expect(g.t26).toBeGreaterThan(0.5);
    }
    // 2026 臺北：65 歲以上多的里投票率比較低、增加得比較少（各里的平均）
    const old = st.ages.find((a) => a.key === 'old')!;
    expect(old.groups[4].t26).toBeLessThan(old.groups[0].t26);
    expect(old.groups[4].change!).toBeLessThan(old.groups[0].change!);
  });
  it('words the gap so it matches the numbers', () => {
    expect(gapWord(-0.032, -0.33, '高', '低')).toBe('比較低');
    expect(gapWord(0.019, 0.19, '高', '低')).toBe('稍微高一點');
    expect(gapWord(-0.008, -0.13, '高', '低')).toBe('差不多');
    expect(gapWord(0.02, -0.3, '高', '低')).toBe('差不多');
    expect(gapWord(0.05, 0.05, '高', '低')).toBe('差不多');
    expect(rateText(0.72143)).toBe('72.1%');
    expect(pointsText(0.0441)).toBe('多 4.4 個百分點');
    expect(pointsText(-0.012)).toBe('少 1.2 個百分點');
  });
});

