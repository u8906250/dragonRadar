import { describe, expect, it } from 'vitest';
import type { LatLng } from '../src/geo';
import { legGo, type LegState, type LegStop } from '../src/legs';
import { clockText, dayClock, type Travel } from '../src/plan-clock';
import { barAt, glide, legMs, nextSpeed, seekIn, SPEEDS, stepsOf, stopMs, type PlayStop } from '../src/plan-play';
import { type PlanStop, spanText } from '../src/plans';

/** 播放行程、檢查時間（2026-12-23） */
const st = (name: string, time: string | null = null, stay: number | null = null) => ({ name, time, stay });
const day = (stops: ReturnType<typeof st>[], mins: Travel[]) => dayClock(stops, (i) => ({ min: mins[i], label: '搭車' }));
const text = (r: ReturnType<typeof day>) => r.map((c) => [c.arrive, c.leave].map((m) => (m === null ? '-' : clockText(m))).join('~'));

describe('幾點到、趕不趕得上', () => {
  it('寫了到的時間和停留多久，後面沒寫的往下推', () => {
    const r = day([st('機場', '10:00', 30), st('塔佩門', null, 60), st('帕邢寺')], [10, 19]);
    expect(text(r)).toEqual(['10:00~10:30', '10:40~11:40', '11:59~-']);
    expect(r.every((c) => c.late === null)).toBe(true);
  });
  it('趕不上的寫最快幾點到；差 5 分鐘以內不說', () => {
    const r = day([st('機場', '10:00', 30), st('塔佩門', '10:15', 60), st('帕邢寺', '12:00')], [30, 19]);
    expect(r[1].late).toBe('趕不上：最快 10:30 離開機場，搭車 30 分，11:00 才到（寫的是 10:15）');
    // 晚到的接著往下算：11:00 + 60 + 19 = 12:19
    expect(r[2].late).toContain('12:19 才到（寫的是 12:00）');
    expect(day([st('A', '10:00', 60), st('B', '11:00')], [5])[1].late).toBeNull();
    expect(day([st('A', '10:00', 60), st('B', '11:00')], [6])[1].late).not.toBeNull();
  });
  it('沒寫停留多久：一到就走還是趕不上才說；趕得上的往回推幾點要走', () => {
    expect(day([st('A', '10:00'), st('B', '10:15')], [30])[1].late).toContain('最快 10:00 離開A');
    const r = day([st('A', '10:00'), st('B', '14:00')], [20]);
    expect(text(r)).toEqual(['10:00~13:40', '14:00~-']);
    // 中間一站什麼都沒寫：不猜幾點到，但還是知道後面趕不上
    const mid = day([st('A', '10:00'), st('B', null, 120), st('C', '11:00')], [20, 20]);
    expect(mid[1].arrive).toBeNull();
    expect(mid[2].late).toContain('最快 12:20 離開B');
  });
  it('路上多久不知道：只看順序對不對；搭飛機的不比（時區不一樣）', () => {
    expect(day([st('A', '10:00', 60), st('B', '10:15')], [null])[1].late).toBe('最快 11:00 離開A，這裡卻寫 10:15 到');
    expect(day([st('A', '10:00', 60), st('B', '11:30')], [null])[1].late).toBeNull();
    expect(day([st('東京', '10:00', 60), st('台北', '10:30', 30), st('飯店')], ['fly', 20])).toEqual([
      { arrive: 600, leave: 660, late: null },
      { arrive: 630, leave: 660, late: null },
      { arrive: 680, leave: null, late: null },
    ]);
  });
  it('過半夜', () => {
    const r = day([st('夜市', '22:30', 90), st('酒吧', '00:30', 60), st('飯店')], [15, 10]);
    expect(text(r)).toEqual(['22:30~隔天 00:00', '隔天 00:30~隔天 01:30', '隔天 01:40~-']);
    expect(r[1].late).toBeNull();
    // 早一點點的是寫反了，不是過半夜
    expect(day([st('A', '10:00'), st('B', '09:00')], [10])[1].late).not.toBeNull();
  });
  it('都沒寫就都不知道', () => expect(text(day([st('A'), st('B', null, 60)], [10]))).toEqual(['-~-', '-~-']));
});

describe('這一段怎麼走', () => {
  const at = (lat: number, lng: number, type = 'other', by: 'car' | 'walk' | null = null): LegStop => ({ lat, lng, type, by });
  const go = (a: LegStop, b: LegStop, l: LegState) => legGo(a, b, { get: () => l });
  const [A, B] = [at(18.78776, 98.99327), at(18.78857, 98.98125)];
  const road: LegState = { sec: 1140, km: 1.42, levels: [[{ lat: 18.788, lng: 98.99 }, { lat: 18.788, lng: 98.985 }] as LatLng[]] };
  it('有路的沿著路、頭尾接到站上', () => {
    expect(go(A, at(18.78857, 98.98125, 'temple', 'walk'), road)).toMatchObject({ look: 'walk', label: '走路', min: 19, text: '約 19 分・1.4 km', waiting: false });
    expect(go(A, B, road).points).toHaveLength(4);
    expect(go(A, B, 'wait')).toMatchObject({ look: 'car', min: null, points: [A, B], waiting: true });
  });
  it('飛機、船、不知道怎麼去的', () => {
    const [tpe, cnx] = [at(25.0797, 121.2342, 'airport'), at(18.7685, 98.9687, 'airport')];
    expect(go(tpe, cnx, { no: 'far' })).toMatchObject({ look: 'plane', label: '搭飛機', min: null });
    expect(go(at(22.6, 120.3), at(23.56, 119.6), { no: 'ferry' })).toMatchObject({ look: 'ship', label: '搭船' });
    expect(go(at(25.03, 121.5), at(18.78, 98.98), { no: 'far' })).toMatchObject({ look: 'plane', label: '' });
  });
});

describe('播放', () => {
  const s = (id: string, d: number, i: number): PlayStop => ({ stop: { id, name: id, what: null, note: null, photos: [] } as unknown as PlanStop, day: d, i, n: 2 });
  it('同一天的站之間才走過去', () => {
    const steps = stepsOf([s('a', 1, 1), s('b', 1, 2), s('c', 2, 1), s('d', 2, 2)]);
    expect(steps.map((x) => (x.kind === 'stop' ? x.s.stop.id : `${x.a.stop.id}>${x.b.stop.id}`))).toEqual(['a', 'a>b', 'b', 'c', 'c>d', 'd']);
  });
  it('一天 10 站大約一分鐘', () => {
    const total = 10 * stopMs({ name: '帕邢寺', what: '看佛像', note: null, photos: [] }) + 9 * legMs(10);
    expect(total).toBeGreaterThan(50_000);
    expect(total).toBeLessThan(75_000);
    expect(stopMs({ name: 'x', what: null, note: '字'.repeat(200), photos: ['a', 'b', 'c'] })).toBe(9000);
    expect([legMs(0), legMs(600), legMs(null)].every((ms) => ms >= 2600 && ms <= 6500)).toBe(true);
  });
  it('進度條：走到哪裡、拖到哪裡是同一個地方', () => {
    const ms = [3000, 5000, 2000];
    expect([barAt(ms, 0, 0), barAt(ms, 1, 0), barAt(ms, 1, 2500), barAt(ms, 2, 9999)]).toEqual([0, 0.3, 0.55, 1]);
    expect([0, 0.3, 0.55, 1, -1, 2].map((f) => seekIn(ms, f))).toEqual([{ i: 0, t: 0 }, { i: 1, t: 0 }, { i: 1, t: 2500 }, { i: 2, t: 2000 }, { i: 0, t: 0 }, { i: 2, t: 2000 }]);
  });
  it('起步、到站慢一點，從頭走到尾', () => {
    const at = Array.from({ length: 21 }, (_, i) => glide(i / 20));
    expect(at[0]).toBe(0);
    expect(at[20]).toBeCloseTo(1);
    expect(at.every((v, i) => i === 0 || v > at[i - 1])).toBe(true);
    expect(at[1] - at[0]).toBeLessThan(at[11] - at[10]);
  });
  it('停留多久的寫法', () => expect([45, 60, 90].map(spanText)).toEqual(['45 分', '1 小時', '1 小時 30 分']));
});

it('播放速度：1、2、4 倍輪著換', () => {
  expect(SPEEDS.map(nextSpeed)).toEqual([2, 4, 1]);
});
