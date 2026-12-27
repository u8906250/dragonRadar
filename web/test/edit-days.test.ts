import { describe, expect, it } from 'vitest';
import { activityKey, expandDays, groupDays, mergeDays } from '../src/edit-days';

const at = (s: string, tz = '+08:00'): number => Date.parse(`${s}${tz}`) / 1000;
const day = (d: string, from = '11:00', to: string | null = '18:00', o: Record<string, unknown> = {}) => ({
  title: '冬日市集', topic: '市集', tags: ['市集'], place: '華山文創園區', lat: 25.044 as number | null, lng: 121.529 as number | null,
  startAt: at(`${d}T${from}:00`), endAt: to === null ? null : at(`${d}T${to}:00`), ...o,
});

describe('好幾天、每天同一個時段的活動合成一場（2026-12-28）', () => {
  it('merges days in a row with the same hours and expands back to the same days', () => {
    const days = [day('2027-01-01'), day('2027-01-02'), day('2027-01-03')];
    const [one, ...rest] = mergeDays(days, activityKey);
    expect(rest).toEqual([]);
    expect([one.startAt, one.endAt, (one as { lastAt?: number }).lastAt]).toEqual([days[0].startAt, days[0].endAt, days[2].startAt]);
    expect(expandDays([one])).toEqual(days);
  });

  it('keeps other hours, other places, other titles and days with a gap apart', () => {
    const list = [day('2027-01-01'), day('2027-01-02', '10:00'), day('2027-01-03', '11:00', '20:00'), day('2027-01-05'), day('2027-01-06', '11:00', '18:00', { place: '松山文創園區' }), day('2027-01-06', '11:00', '18:00', { title: '講座' })];
    expect(mergeDays(list, activityKey)).toEqual(list);
    expect(mergeDays([day('2027-01-01'), day('2027-01-02', '11:00', '18:00', { lat: 25.05 })], activityKey)).toHaveLength(2);
  });

  it('merges two slots a day into two rows', () => {
    const list = ['2027-01-01', '2027-01-02'].flatMap((d) => [day(d, '12:00', '13:30'), day(d, '18:00', '20:30')]);
    expect(groupDays(list, activityKey)).toEqual([[0, 2], [1, 3]]);
  });

  it('handles late nights, no end time, and a day without a position', () => {
    const late = ['2027-01-01', '2027-01-02'].map((d) => ({ ...day(d, '20:00'), endAt: at(`${d}T20:00:00`) + 6 * 3600 }));
    expect(expandDays(mergeDays(late, activityKey))).toEqual(late);
    const open = [day('2027-01-01', '11:00', null, { lat: null, lng: null }), day('2027-01-02', '11:00', null)];
    const [one] = mergeDays(open, activityKey);
    expect([one.endAt, one.lat]).toEqual([null, 25.044]);
    expect(expandDays([one]).map((x) => x.startAt)).toEqual(open.map((x) => x.startAt));
  });

  it('leaves a camp that runs through the night, stores, work days and notices alone', () => {
    const camp = [{ ...day('2027-01-01'), endAt: at('2027-01-03T16:00:00') }];
    expect(mergeDays(camp, activityKey)).toEqual(camp);
    for (const o of [{ storeType: 'cafe' }, { days: true }, { notice: true }]) expect(mergeDays([day('2027-01-01', '11:00', '18:00', o), day('2027-01-02', '11:00', '18:00', o)], activityKey)).toHaveLength(2);
  });

  it('counts days by the local clock abroad, across a change to summer time', () => {
    // 巴黎 2027-03-28 換夏令時間：當地都是 14:00，實際只差 23 小時
    const tz = 'Europe/Paris';
    const a = { ...day('2027-03-27'), tz, startAt: at('2027-03-27T14:00:00', '+01:00'), endAt: at('2027-03-27T18:00:00', '+01:00') };
    const b = { ...a, startAt: at('2027-03-28T14:00:00', '+02:00'), endAt: at('2027-03-28T18:00:00', '+02:00') };
    expect(groupDays([a, b], activityKey)).toEqual([[0, 1]]);
  });

  it('expands at most a month', () => {
    const one = { ...day('2027-01-01'), lastAt: at('2027-03-30T11:00:00') };
    expect(expandDays([one])).toHaveLength(31);
  });
});
