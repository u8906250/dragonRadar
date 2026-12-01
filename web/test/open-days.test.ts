import { describe, expect, it } from 'vitest';
import { onDay, slotsOn, storeWindow, type OpenSlot } from '../src/open-days';

/** 台灣時間那一天（「2026-12-10」）是從 1970-01-01 算的第幾天、那天幾點的 unix */
const dayOf = (ymd: string): number => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86400_000;
const at = (ymd: string, hm: string): number => dayOf(ymd) * 86400 - 8 * 3600 + Number(hm.slice(0, 2)) * 3600 + Number(hm.slice(3, 5)) * 60;

describe('營業時段是哪幾天（v1.901 每個月的）', () => {
  it('每週、每月幾號、第幾個星期幾、最後一個', () => {
    expect(onDay(2, dayOf('2026-12-01'))).toBe(true); // 週二
    expect(onDay(110, dayOf('2026-12-10'))).toBe(true);
    expect(onDay(110, dayOf('2026-12-11'))).toBe(false);
    expect(onDay(216, dayOf('2026-12-05'))).toBe(true); // 12 月第一個週六
    expect(onDay(216, dayOf('2026-12-12'))).toBe(false);
    expect(onDay(261, dayOf('2026-12-28'))).toBe(true); // 12 月最後一個週一
    expect(onDay(261, dayOf('2026-12-21'))).toBe(false);
    expect(onDay(130, dayOf('2027-02-28'))).toBe(false); // 2 月沒有 30 號
  });
  it('每月公休的那天沒有時段', () => {
    const slots: OpenSlot[] = [1, 2, 3, 4, 5, 6, 7].map((d) => [d, 660, 1200] as OpenSlot).concat([[261, 0, 0]]);
    expect(slotsOn(slots, dayOf('2026-12-28'))).toEqual([]);
    expect(slotsOn(slots, dayOf('2026-12-21'))).toEqual([[1, 660, 1200]]);
  });
  it('每個月10號20號30號 12:00–18:00：照日期算營業中、下次開門', () => {
    const slots: OpenSlot[] = [[110, 720, 1080], [120, 720, 1080], [130, 720, 1080]];
    expect(storeWindow(slots, at('2026-12-10', '13:00'))).toEqual({ start: at('2026-12-10', '12:00'), end: at('2026-12-10', '18:00') });
    expect(storeWindow(slots, at('2026-12-10', '19:00'))).toEqual({ start: at('2026-12-20', '12:00'), end: at('2026-12-20', '18:00') });
    // 2 月沒有 30 號：1/30 之後是 2/10
    expect(storeWindow(slots, at('2027-01-30', '19:00'))?.start).toBe(at('2027-02-10', '12:00'));
    // 每月 31 號：隔兩個月才有也找得到
    expect(storeWindow([[131, 720, 1080]], at('2027-01-31', '19:00'))?.start).toBe(at('2027-03-31', '12:00'));
  });
});
