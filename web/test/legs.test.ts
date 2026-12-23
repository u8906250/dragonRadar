import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { haversineKm, type LatLng } from '../src/geo';
import { createLegs, legBy, legInfo, legLines, type LegState, type LegStop, legText, minText, pathInView, type RoadPath } from '../src/legs';
import { decodeLine, encodeLine, type LegBy, type LegReply, simplifyLine } from '../src/road-leg';

/** 規劃兩站之間的搭車時間、沿著馬路的線（2026-12-23） */
const at = (lat: number, lng: number, type = 'other', by: LegBy | null = null): LegStop => ({ lat, lng, type, by });
const CNX = at(18.7685, 98.9687, 'airport');
const GATE = at(18.78777, 98.99317);
const TPE = at(25.07931, 121.23459, 'airport');
const road = (sec: number, km: number, pts: LatLng[] = [CNX, GATE], off?: number): RoadPath => ({ sec, km, off, levels: [pts] });

describe('沿路的線', () => {
  it('壓縮再解開是同一條線（含南半球、西半球）', () => {
    const pts = [{ lat: 18.76912, lng: 98.96871 }, { lat: 18.7, lng: 98.9 }, { lat: -33.86, lng: 151.2 }, { lat: 40.7, lng: -74.00001 }];
    expect(decodeLine(encodeLine(pts))).toEqual(pts);
    // Google 文件的例子
    expect(encodeLine([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }])).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  });
  it('簡化：直的路中間的點拿掉，轉彎和開過頭再迴轉的留著', () => {
    const line = [0, 1, 2, 3].map((i) => ({ lat: 18.7, lng: 98.9 + i * 0.01 }));
    expect(simplifyLine(line, 0.01)).toEqual([line[0], line[3]]);
    const uturn = [line[0], line[3], line[2]];
    expect(simplifyLine(uturn, 0.01)).toEqual(uturn);
  });
  it('只給畫面附近的那幾段，拉遠用粗的', () => {
    const pts = Array.from({ length: 2001 }, (_, i) => ({ lat: 18 + i * 0.001, lng: 98.9 + (i % 2) * 0.0001 }));
    const p = road(9000, 220, pts);
    const near = pathInView(p, { lat: 19, lng: 98.9 }, 1);
    expect(near).toHaveLength(1);
    expect(near[0].length).toBeLessThan(80);
    expect(haversineKm(near[0][0], near[0][near[0].length - 1])).toBeGreaterThan(5);
    expect(pathInView(p, { lat: 19, lng: 98.9 }, 200)[0]).toHaveLength(2);
    expect(pathInView(p, { lat: 25, lng: 121.5 }, 5)).toEqual([]);
  });
  it('查到了沿著馬路畫；還在查、到不了的畫直的虛線；站離馬路有一段的用虛線接', () => {
    expect(legLines('x', CNX, GATE, 'wait', 'car', CNX, 5)).toEqual([]);
    expect(legLines('x', CNX, GATE, 'fail', 'car', CNX, 5)).toEqual([{ id: 'x', points: [CNX, GATE], road: null }]);
    expect(legLines('x', CNX, GATE, { no: 'ferry' }, 'car', CNX, 5)[0].road).toBeNull();
    const path = [{ lat: 18.7685, lng: 98.9688 }, { lat: 18.77, lng: 98.98 }, { lat: 18.785, lng: 98.99 }];
    const l = legLines('x', CNX, GATE, road(600, 5, path), 'walk', CNX, 5);
    expect(l.map((x) => [x.id, x.road])).toEqual([['x-r0', 'walk'], ['x-b', null]]);
    expect(l[1].points).toEqual([path[2], GATE]);
  });
});

describe('兩站之間寫的字', () => {
  it('時間：20 分以上湊到 5 分，一小時以上寫小時', () => {
    expect([20, 600, 984, 1260, 2559, 3500, 3600, 4700].map(minText)).toEqual(['1 分', '10 分', '17 分', '25 分', '45 分', '1 小時', '1 小時', '1 小時 20 分']);
  });
  const say = (a: LegStop, b: LegStop, car: LegState, walk: LegState = 'wait') => legInfo(a, b, { get: (by: LegBy) => (by === 'car' ? car : walk) });
  const WAT = at(18.78857, 98.98125);
  it('搭車三分鐘的也寫走路多久；手動選走路就換成走路的時間和距離', () => {
    expect(legText(say(GATE, WAT, road(137, 1.25), road(1140, 1.42)))).toBe('搭車約 3 分・1.3 km（走路約 19 分）');
    const walk = say(GATE, { ...WAT, by: 'walk' }, road(137, 1.25), road(1140, 1.42));
    expect(legText(walk)).toBe('走路約 19 分・1.4 km（搭車約 3 分）');
    expect(walk.picks.map((p) => [p.by, p.time, p.on])).toEqual([['car', '3 分', false], ['walk', '19 分', true]]);
    // 遠的還沒查走路：可以選，不寫時間
    expect(legText(say(CNX, GATE, road(543, 5.16)))).toBe('搭車約 10 分・5.2 km');
    expect(say(CNX, GATE, road(543, 5.16)).picks[1]).toEqual({ by: 'walk', label: '走路', time: '', on: false });
    expect(legText(say(CNX, GATE, road(12000, 179, [CNX, GATE], 6.8)))).toBe('搭車約 3 小時 20 分・179 km，另外約 6.8 km 沒有路');
  });
  it('沒選過的：走路 15 分鐘以內走路、超過搭車；手動選的照選的', () => {
    const NEAR = at(18.78857, 98.98625);
    const by = (b: LegStop, walk: LegState) => legBy(GATE, b, { get: (k: LegBy) => (k === 'car' ? road(100, 0.9) : walk) });
    expect([by(NEAR, road(900, 1)), by(NEAR, road(901, 1))]).toEqual(['walk', 'car']);
    expect(legText(say(GATE, NEAR, road(100, 0.9), road(900, 1)))).toBe('走路約 15 分・1.0 km（搭車約 2 分）');
    // 還在查：很近的先當走路，遠的一定超過 15 分；走不到、查不到的搭車
    expect([by(NEAR, 'wait'), by(NEAR, 'fail'), by(NEAR, { no: 'road' }), by(CNX, 'wait')]).toEqual(['walk', 'car', 'car', 'car']);
    expect([by({ ...NEAR, by: 'car' }, road(300, 0.4)), by({ ...WAT, by: 'walk' }, road(1140, 1.4))]).toEqual(['car', 'walk']);
  });
  it('兩個機場搭飛機；走不到的遠地方只有搭車', () => {
    expect(say(TPE, CNX, { no: 'far' })).toMatchObject({ picks: [], detail: expect.stringMatching(/^搭飛機・直線 \d+ km$/) });
    expect(say(at(22.57221, 120.34173, 'airport'), at(23.56039, 119.62944, 'airport'), { no: 'ferry' }).detail).toMatch(/^搭飛機/);
    const far = say(at(25.03, 121.56), at(24.15, 120.68, 'other', 'walk'), road(7200, 170));
    expect(far.picks.map((p) => [p.by, p.on])).toEqual([['car', true]]);
  });
  it('要搭船、沒有路、查不到的寫清楚，不亂給時間', () => {
    const states: LegState[] = ['wait', 'fail', { no: 'ferry' }, { no: 'road' }];
    expect(states.map((l) => legText(say(CNX, GATE, l)).replace(/直線 [\d.]+ km/, 'D'))).toEqual(['搭車・時間查詢中…', '搭車・D（時間暫時查不到）', '搭車・中間要搭船・D', '搭車・沒有路可以開車到・D']);
  });
});

describe('去查', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const reply = (n: number): LegReply[] => Array.from({ length: n }, () => ({ sec: 600, km: 5, path: encodeLine([CNX, GATE]) }));
  it('連續幾段一次問完，查過的不再問；遠的不先查走路，選了走路才查', async () => {
    const load = vi.fn(async (d: LatLng[], _by: LegBy) => reply(d.length - 1));
    const changed = vi.fn();
    const l = createLegs(load, changed);
    const near = at(18.789, 98.99);
    l.want([[CNX, GATE, near], [TPE, CNX], [GATE]]);
    expect(l.get('car', CNX, GATE)).toBe('wait');
    expect(l.get('car', TPE, CNX)).toEqual({ no: 'far' });
    await vi.runAllTimersAsync();
    expect(l.get('car', CNX, GATE)).toMatchObject({ sec: 600, km: 5 });
    expect(load.mock.calls.map(([d, by]) => [by, d.length])).toEqual([['car', 3], ['walk', 2]]);
    expect(changed).toHaveBeenCalledTimes(2);
    l.want([[CNX, { ...GATE, by: 'walk' }, near]]);
    await vi.runAllTimersAsync();
    expect(load.mock.calls.slice(2).map(([d, by]) => [by, d.length])).toEqual([['walk', 2]]);
    expect(l.get('walk', CNX, GATE)).toMatchObject({ sec: 600 });
  });
  it('連不上：說查不到，一分鐘內不一直試，之後再試', async () => {
    const load = vi.fn<(d: LatLng[], by: LegBy) => Promise<LegReply[] | null>>(async () => null);
    const l = createLegs(load, () => {});
    const days = [[CNX, GATE], [GATE, at(18.8, 98.92)]];
    l.want(days);
    await vi.runAllTimersAsync();
    expect(l.get('car', CNX, GATE)).toBe('fail');
    expect(load).toHaveBeenCalledTimes(1);
    l.want(days);
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 61_000);
    load.mockImplementation(async (d) => reply(d.length - 1));
    l.want(days);
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(3);
    expect(l.get('car', CNX, GATE)).toMatchObject({ sec: 600 });
  });
});
