import { describe, expect, it } from 'vitest';
import { cleanSlots, formatHours, joinDayLines, parseHours, type OpenSlot } from '../src/hours';

/** 每天的時段寫成「1:11:00-20:00」好比對 */
const fmt = (s: ReturnType<typeof parseHours>): string[] =>
  (s ?? []).map(([d, a, b]) => `${d}:${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}-${String(Math.floor(b / 60)).padStart(2, '0')}:${String(b % 60).padStart(2, '0')}`);

describe('parseHours', () => {
  it('每天同一個時段', () => {
    expect(fmt(parseHours('11:00-20:00'))).toEqual([1, 2, 3, 4, 5, 6, 7].map((d) => `${d}:11:00-20:00`));
    expect(fmt(parseHours('每日 11：00～20：00'))).toHaveLength(7);
  });
  it('週一公休', () => {
    expect(fmt(parseHours('11:00-20:00，週一公休'))).toEqual([2, 3, 4, 5, 6, 7].map((d) => `${d}:11:00-20:00`));
    expect(fmt(parseHours('週二至週日 11:00–20:00（週一公休）'))).toEqual([2, 3, 4, 5, 6, 7].map((d) => `${d}:11:00-20:00`));
    expect(fmt(parseHours('11:00-20:00 公休日：週一、週二'))).toEqual([3, 4, 5, 6, 7].map((d) => `${d}:11:00-20:00`));
    expect(fmt(parseHours('11:00-20:00 每週三休'))).toEqual([1, 2, 4, 5, 6, 7].map((d) => `${d}:11:00-20:00`));
  });
  it('平日、假日不一樣', () => {
    expect(fmt(parseHours('平日 0930-2030 假日 1000-1800'))).toEqual([...[1, 2, 3, 4, 5].map((d) => `${d}:09:30-20:30`), '6:10:00-18:00', '7:10:00-18:00']);
    expect(fmt(parseHours('週一至週五 11:00-14:00、17:00-21:00\n週六日 11:00-21:00'))).toEqual([
      ...[1, 2, 3, 4, 5].flatMap((d) => [`${d}:11:00-14:00`, `${d}:17:00-21:00`]),
      '6:11:00-21:00',
      '7:11:00-21:00',
    ]);
  });
  it('沒寫的星期幾照「其他天」', () => {
    expect(fmt(parseHours('11:00-20:00，週六 10:00-22:00'))).toEqual([...[1, 2, 3, 4, 5].map((d) => `${d}:11:00-20:00`), '6:10:00-22:00', '7:11:00-20:00']);
  });
  it('開到半夜以後', () => {
    expect(fmt(parseHours('週二～週六 18:00-02:00'))).toEqual([2, 3, 4, 5, 6].map((d) => `${d}:18:00-26:00`));
    expect(fmt(parseHours('晚上 6 點到 10 點'))).toHaveLength(7);
    expect(parseHours('晚上 6 點到 10 點')?.[0]).toEqual([1, 18 * 60, 22 * 60]);
    expect(parseHours('下午2點-晚上12點')?.[0]).toEqual([1, 14 * 60, 24 * 60]);
  });
  it('24 小時', () => {
    expect(parseHours('24小時營業')).toEqual([1, 2, 3, 4, 5, 6, 7].map((d) => [d, 0, 1440]));
  });
  it('午休從時段扣掉', () => {
    expect(fmt(parseHours('週一至週五 09:00-18:00，12:00-13:00 休息'))).toEqual([1, 2, 3, 4, 5].flatMap((d) => [`${d}:09:00-12:00`, `${d}:13:00-18:00`]));
    expect(fmt(parseHours('10:00-21:00 午休 14:00-17:00'))[0]).toBe('1:10:00-14:00');
  });
  it('讀不懂的是 null', () => {
    expect(parseHours('週一公休')).toBeNull();
    expect(parseHours('營業到賣完為止')).toBeNull();
    expect(parseHours('')).toBeNull();
    expect(parseHours('電話 02-2345-6789')).toBeNull();
  });
  it('存起來的時段', () => {
    expect(cleanSlots([[1, 660, 1200], [8, 0, 10], 'x', [2, 1300, 1200]])).toEqual([[1, 660, 1200]]);
    expect(cleanSlots(null)).toBeNull();
  });
});

describe('Google 地圖複製的營業時間（v1.880）', () => {
  const gmaps = '星期一\n休息\n\n星期二\n休息\n\n星期三\n16:00–23:00\n\n星期四\n16:00–23:00\n\n星期五\n16:00–23:00\n\n星期六\n15:00–23:00\n\n星期日\n15:00–23:00';
  const want = [
    [3, 960, 1380],
    [4, 960, 1380],
    [5, 960, 1380],
    [6, 900, 1380],
    [7, 900, 1380],
  ];
  it('讀一行星期幾、一行時間或休息', () => {
    expect(parseHours(gmaps)).toEqual(want);
  });
  it('換行被壓成空格、連在一起也一樣', () => {
    expect(parseHours(gmaps.replace(/\s+/g, ' '))).toEqual(want);
    expect(parseHours(gmaps.replace(/\s+/g, ''))).toEqual(want);
  });
  it('整理成好讀的文字', () => {
    expect(joinDayLines(gmaps)).toBe('週三至週五 16:00–23:00，週六、週日 15:00–23:00，週一、週二公休');
  });
  it('一天兩段、24 小時營業', () => {
    const two = '星期一\n11:00–14:00\n17:00–21:00\n星期二\n24 小時營業';
    expect(parseHours(two)).toEqual([
      [1, 660, 840],
      [1, 1020, 1260],
      [2, 0, 1440],
    ]);
  });
  it('平常的寫法不動', () => {
    expect(joinDayLines('週二至週日 11:00–20:00，週一公休')).toBe('週二至週日 11:00–20:00，週一公休');
  });
});

describe('營業時間寫成好讀的說明（formatHours）', () => {
  const cases: Array<[string, string]> = [
    ['週二至週日 11:00–20:00，週一公休', '週二至週日 11:00–20:00，週一公休'],
    ['每天24小時營業', '每天 24 小時營業'],
    ['週一到週五 18:00-02:00 週六日 11:00-14:00 17:00-21:00', '週一至週五 18:00–02:00，週六、週日 11:00–14:00、17:00–21:00'],
    ['週一、週四公休，其他 12:00-22:00', '週二、週三、週五至週日 12:00–22:00，週一、週四公休'],
    ['11:00-21:00 週三公休 14:00-17:00 休息', '週一、週二、週四至週日 11:00–14:00、17:00–21:00，週三公休'],
  ];
  it.each(cases)('%s → %s，再讀一次一樣', (raw, want) => {
    const open = parseHours(raw)!;
    expect(formatHours(open)).toBe(want);
    expect(parseHours(want)).toEqual(open);
  });
});

describe('Google 地圖中文版寫上午、下午的營業時間（2026-11-30）', () => {
  const gmaps = '星期日\n\n休息\n\n星期一\n\n休息\n\n' + ['二', '三', '四', '五', '六'].map((d) => `星期${d}\n\n上午11:30 – 下午2:30\n下午5:30 – 晚上8:30\n\n`).join('');
  it('讀成 24 小時制，星期幾不會對錯', () => {
    expect(joinDayLines(gmaps)).toBe('週二至週六 11:30–14:30、17:30–20:30，週一、週日公休');
    const open = parseHours(gmaps)!;
    expect(open).toHaveLength(10);
    expect(open.filter((s) => s[0] === 7 || s[0] === 1)).toEqual([]);
    expect(open).toContainEqual([2, 690, 870]);
    expect(open).toContainEqual([6, 1050, 1230]);
    expect(formatHours(open)).toBe('週二至週六 11:30–14:30、17:30–20:30，週一、週日公休');
  });
  it('連在一起、中午、開到半夜也可以', () => {
    expect(joinDayLines(gmaps.replace(/\s+/g, ''))).toBe('週二至週六 11:30–14:30、17:30–20:30，週一、週日公休');
    const late = '星期五 中午12:00 – 晚上11:00 星期六 下午6:00 – 凌晨2:00 星期日 休息';
    expect(joinDayLines(late)).toBe('週五 12:00–23:00，週六 18:00–02:00，週日公休');
    expect(parseHours(late)).toEqual([
      [5, 720, 1380],
      [6, 1080, 1560],
    ]);
  });
});

describe('Google 地圖複製下來夾著看不見的圖示字元（2026-11-30）', () => {
  // 使用者貼的：每天的時段後面都有一個私用區字元 U+E14D（網頁上的小圖示）
  const gmaps = ['一', '二', '三', '四', '五', '六'].map((d) => `星期${d}\n11:30–14:30\n16:30–21:30\n\ue14d\n`).join('') + '星期日\n休息\n';
  it('拿掉再讀，週日休息讀得出來', () => {
    expect(joinDayLines(gmaps)).toBe('週一至週六 11:30–14:30、16:30–21:30，週日公休');
    const open = parseHours(gmaps)!;
    expect(open).toHaveLength(12);
    expect(open.filter((s) => s[0] === 7)).toEqual([]);
    expect(formatHours(open)).toBe('週一至週六 11:30–14:30、16:30–21:30，週日公休');
  });
  it('零寬字元、方向標記也拿掉', () => {
    expect(joinDayLines('星期一\u200e 休息\ufeff 星期二 \u200b11:00–20:00\u202c')).toBe('週二 11:00–20:00，週一公休');
  });
});

describe('Google 地圖中文版開到半夜寫「午夜12:00」（2026-11-30）', () => {
  // 使用者貼的：星期日開始，星期二休息
  const gmaps = '星期日\n下午6:00 – 午夜12:00\n星期一\n下午6:00 – 午夜12:00\n星期二\n休息\n星期三\n下午6:00 – 午夜12:00\n星期四\n下午6:00 – 午夜12:00\n星期五\n下午6:00 – 午夜12:00\n星期六\n下午6:00 – 午夜12:00';
  it('開到 24:00，週二公休', () => {
    expect(joinDayLines(gmaps)).toBe('週一、週三至週日 18:00–24:00，週二公休');
    const open = parseHours(gmaps)!;
    expect(open).toHaveLength(6);
    expect(open).toContainEqual([1, 1080, 1440]);
    expect(open.filter((s) => s[0] === 2)).toEqual([]);
    expect(formatHours(open)).toBe('週一、週三至週日 18:00–24:00，週二公休');
  });
  it('午夜、凌晨 12 點開始是 0 點', () => {
    expect(parseHours('每天 午夜12:00 – 凌晨2:00')).toEqual([1, 2, 3, 4, 5, 6, 7].map((d) => [d, 0, 120]));
    expect(parseHours('週五 晚上10點到凌晨12點')).toEqual([[5, 1320, 1440]]);
  });
});

describe('每個月幾號、第幾個星期幾（v1.901）', () => {
  it('每個月10號20號30號（使用者貼的）', () => {
    const want = [[110, 720, 1080], [120, 720, 1080], [130, 720, 1080]];
    expect(parseHours('每個月10號20號30號\n12:00～18:00')).toEqual(want);
    expect(parseHours('每月10、20、30日 12:00-18:00')).toEqual(want);
    // 時段寫在前面也一樣，不是每天
    expect(parseHours('12:00-18:00 每月10、20、30號')).toEqual(want);
    expect(formatHours(want as OpenSlot[])).toBe('每月 10、20、30 號 12:00–18:00');
    expect(parseHours('每月1-5號 10:00-17:00')?.map((s) => s[0])).toEqual([101, 102, 103, 104, 105]);
    expect(formatHours(parseHours('每月1-5號 10:00-17:00')!)).toBe('每月 1–5 號 10:00–17:00');
    // 「12-18點」不是日期
    expect(parseHours('每月10號 12-18點')).toEqual([[110, 720, 1080]]);
  });
  it('每月第幾個星期幾、最後一個', () => {
    expect(parseHours('每月第一個週六 10:00-18:00')).toEqual([[216, 600, 1080]]);
    expect(parseHours('每月第二、四個週日 13:00-17:00')).toEqual([[227, 780, 1020], [247, 780, 1020]]);
    expect(parseHours('每月第1週的週三 下午2點-5點')).toEqual([[213, 840, 1020]]);
    expect(formatHours(parseHours('每月第二、四個週日 13:00-17:00')!)).toBe('每月第二、四個週日 13:00–17:00');
  });
  it('每月公休的那幾天蓋掉每週的', () => {
    const o = parseHours('每天 11:00-20:00，每月最後一個週一公休')!;
    expect(o.at(-1)).toEqual([261, 0, 0]);
    expect(o).toHaveLength(8);
    expect(formatHours(o)).toBe('每天 11:00–20:00，每月最後一個週一公休');
    expect(parseHours('11:00-20:00 公休日：每月第一個週一')?.at(-1)).toEqual([211, 0, 0]);
    expect(formatHours(parseHours('週二至週日 11:00–20:00，週一公休，每月最後一個週二店休')!)).toBe('週二至週日 11:00–20:00，週一公休，每月最後一個週二公休');
  });
  it('每週、每個月一起寫', () => {
    expect(parseHours('週六 10:00-18:00，每月 1 號 12:00-18:00')).toEqual([[6, 600, 1080], [101, 720, 1080]]);
    expect(formatHours(parseHours('週六 10:00-18:00，每月 1 號 12:00-18:00')!)).toBe('週六 10:00–18:00，每月 1 號 12:00–18:00');
    // 沒寫哪幾天的時段還是每天
    expect(parseHours('11:00-20:00，每月第一個週六 10:00-12:00')).toHaveLength(8);
    expect(parseHours('每月 1 號、每月第一個週六 12:00-18:00')).toEqual([[101, 720, 1080], [216, 720, 1080]]);
  });
  it('寫了每月卻讀不出哪幾天的不猜', () => {
    expect(parseHours('每月不定期營業 12:00-18:00')).toBeNull();
    expect(parseHours('每月最後一天 12:00-18:00')).toBeNull();
  });
  it('整理好的說明再讀一次一樣', () => {
    for (const s of ['每月 10、20、30 號 12:00–18:00', '每月第一、三個週六 10:00–18:00', '每天 11:00–20:00，每月最後一個週一公休', '週六 10:00–18:00，每月 1 號、每月第一個週日 12:00–18:00']) {
      expect(formatHours(parseHours(s)!)).toBe(s);
    }
  });
  it('存起來的每個月時段', () => {
    expect(cleanSlots([[110, 720, 1080], [261, 0, 0], [1, 0, 0], [132, 0, 60], [271, 0, 60], [216, 600, 1080]])).toEqual([[110, 720, 1080], [261, 0, 0], [216, 600, 1080]]);
  });
});

