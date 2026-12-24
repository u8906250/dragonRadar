import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { dateFrom, PER_DAY, PER_IP_HOUR, planFromText, readTextPlan, TEXT_MAX } from '../src/planText';
import { ReportError } from '../src/reports';

/** 貼上文字變成行程（2026-12-24） */
const NOW = Date.UTC(2026, 11, 24, 4) / 1000;
const read = (o: Record<string, unknown>) => readTextPlan(o, NOW);

describe('日期', () => {
  it('沒寫年份：最近的那一次；星期幾對得上的優先；剛過的是正在走的行程', () => {
    const at = (v: string, wd?: number) => dateFrom(v, NOW * 1000, wd);
    expect(at('1/3')).toBe('2027-01-03');
    expect(at('1/3', 7)).toBe('2027-01-03');
    expect(at('1/3', 1)).toBe('2028-01-03');
    expect(at('12/20')).toBe('2026-12-20');
    expect(at('2028/2/29')).toBe('2028-02-29');
    expect(at('2月30日')).toBeNull();
    expect(at('下週')).toBeNull();
  });
  it('待辦在出發前：出發 1/3，12/31 是前一年的', () => {
    const p = read({ days: 5, start: '1/3', weekday: 7, todos: [{ text: '填 TDAC', due: '12/31' }, { text: '帝王餐', due: '1/6' }, { text: '帶現金' }, { text: '' }], stops: [{ day: 1, name: '清邁機場' }] })!;
    expect(p.startDate).toBe('2027-01-03');
    expect(p.todos).toEqual([{ text: '填 TDAC', due: '2026-12-31' }, { text: '帝王餐', due: '2027-01-06' }, { text: '帶現金', due: null }]);
  });
});

it('放錯天的備註：寫的日期在出發前是待辦，是別天的移過去，沒寫日期的照 AI 說的', () => {
  const p = read({ days: 4, start: '1/16', weekday: 6, day_notes: [{ day: 3, text: '1/13 起可以填 TDAC' }, { day: 1, text: '1/17 早點起床' }, { day: 2, text: '2/3 的店沒開' }, { day: 4, text: '退房' }], stops: [{ day: 1, name: 'A' }] })!;
  expect(p.dayNotes).toEqual([null, '1/17 早點起床\n2/3 的店沒開', null, '退房']);
  expect(p.todos).toEqual([{ text: '1/13 起可以填 TDAC', due: '2027-01-13' }]);
});

describe('AI 回的整理成規劃', () => {
  it('停留多久用結束時間算；認不得的類型是其他；太長的切掉', () => {
    const p = read({ days: 2, stops: [{ day: 1, time: '9:30', until: '15:30', name: 'ChangChill', type: 'park', find: ['ChangChill', 'ChangChill', ''] }, { day: 2, time: '25:00', name: '字'.repeat(60), type: 'xxx', what: '逛\n街', note: 'null' }] })!;
    expect(p.stops[0]).toEqual({ day: 1, time: '09:30', stay: 360, name: 'ChangChill', type: 'park', what: null, note: null, find: ['ChangChill'] });
    expect(p.stops[1]).toMatchObject({ time: null, stay: null, type: 'other', what: '逛 街', note: null });
    expect([...p.stops[1].name]).toHaveLength(40);
  });
  it('「A、B」拆成兩站，時間只留第一個；寫了待多久的', () => {
    const p = read({ days: 1, stops: [{ day: 1, time: '17:00', name: '塔佩門、柴迪隆寺', type: 'history', find: ['Tha Phae Gate'], what: '走路逛' }, { day: 1, time: '17:00', name: '孔廟', mins: 60 }, { day: 1, time: '18:00', name: '夜市（吃的、喝的）' }] })!;
    expect(p.stops.map((s) => [s.name, s.time, s.stay, s.what, s.find])).toEqual([['塔佩門', '17:00', null, '走路逛', []], ['柴迪隆寺', null, null, null, []], ['孔廟', null, 60, null, []], ['夜市（吃的、喝的）', '18:00', null, null, []]]);
  });
  it('天數照最後一站；沒名稱、超過 7 天的站不要；一站都沒有是 null', () => {
    expect(read({ days: 1, stops: [{ day: 3, name: 'A' }, { day: 9, name: 'B' }, { day: 1, name: ' ' }] })).toMatchObject({ days: 3, stops: [{ name: 'A' }], dayNotes: [null, null, null] });
    expect(read({ days: 3, stops: [] })).toBeNull();
    expect(read({})).toBeNull();
  });
  it('每天在哪裡：照天數分；沒寫的用第一個；亂寫的不用', () => {
    const p = read({ days: 3, areas: [{ days: [1, 2], lat: 35.68, lng: 139.76 }, { days: [3], lat: 35.01, lng: 135.77 }], stops: [{ day: 3, name: 'A' }] })!;
    expect(p.near).toEqual([{ lat: 35.68, lng: 139.76 }, { lat: 35.68, lng: 139.76 }, { lat: 35.01, lng: 135.77 }]);
    expect(read({ areas: [{ days: [1], lat: 999, lng: 1 }], stops: [{ day: 1, name: 'A' }] })!.near).toEqual([null]);
  });
});

describe('問 AI', () => {
  const env = (reply: unknown, counts: Record<string, number> = {}): Env =>
    ({
      AI_MODEL: '@cf/test/model',
      AI: { run: async () => { if (reply instanceof Error) throw reply; return { response: JSON.stringify(reply) }; } },
      DB: { prepare: () => ({ bind: (k: string) => ({ k }) }), batch: async (l: Array<{ k: string }>) => l.map((x) => ({ results: [{ n: counts[x.k.split(':')[0]] ?? 1 }] })) },
    }) as unknown as Env;
  const code = (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));
  const good = { days: 1, stops: [{ day: 1, name: '帕邢寺' }] };
  const T = { text: 'Day 1 09:00 帕邢寺，10:00 契迪龍寺' };
  it('讀得出來的回規劃；太短、太長、看不出來、AI 壞掉都說清楚', async () => {
    expect((await planFromText(env(good), T, 'ip', NOW)).stops).toHaveLength(1);
    expect(await code(planFromText(env(good), { text: '清邁' }, 'ip', NOW))).toBe(400);
    expect(await code(planFromText(env(good), { text: '字'.repeat(TEXT_MAX + 1) }, 'ip', NOW))).toBe(400);
    expect(await code(planFromText(env(good), null, 'ip', NOW))).toBe(400);
    expect(await code(planFromText(env({ days: 1, stops: [] }), T, 'ip', NOW))).toBe(422);
    expect(await code(planFromText(env(new Error('down')), T, 'ip', NOW))).toBe(503);
  });
  it('每個網路一小時、全部一天的次數（要花錢）', async () => {
    expect(await code(planFromText(env(good, { text: PER_IP_HOUR }), T, 'ip', NOW))).toBe(200);
    expect(await code(planFromText(env(good, { text: PER_IP_HOUR + 1 }), T, 'ip', NOW))).toBe(429);
    expect(await code(planFromText(env(good, { textall: PER_DAY + 1 }), T, 'ip', NOW))).toBe(429);
  });
});
