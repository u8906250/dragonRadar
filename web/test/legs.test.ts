import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { haversineKm, type LatLng } from '../src/geo';
import { createLegs, legLines, type LegState, legText, minText, pathInView, type RoadPath } from '../src/legs';
import { decodeLine, encodeLine, type LegReply, simplifyLine } from '../src/road-leg';

/** 規劃兩站之間的搭車時間、沿著馬路的線（2026-12-23） */
const at = (lat: number, lng: number, type = 'other') => ({ lat, lng, type });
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
    expect(legLines('x', CNX, GATE, 'wait', CNX, 5)).toEqual([{ id: 'x', points: [CNX, GATE], road: false }]);
    expect(legLines('x', CNX, GATE, { no: 'ferry' }, CNX, 5)[0].road).toBe(false);
    const path = [{ lat: 18.7685, lng: 98.9688 }, { lat: 18.77, lng: 98.98 }, { lat: 18.785, lng: 98.99 }];
    const l = legLines('x', CNX, GATE, road(600, 5, path), CNX, 5);
    expect(l.map((x) => [x.id, x.road])).toEqual([['x-r0', true], ['x-b', false]]);
    expect(l[1].points).toEqual([path[2], GATE]);
  });
});

describe('兩站之間寫的字', () => {
  it('時間：20 分以上湊到 5 分，一小時以上寫小時', () => {
    expect([20, 600, 984, 1260, 2559, 3500, 3600, 4700].map(minText)).toEqual(['1 分', '10 分', '17 分', '25 分', '45 分', '1 小時', '1 小時', '1 小時 20 分']);
  });
  it('搭車多久、幾公里；很近的加走路多久', () => {
    expect(legText(CNX, GATE, road(984, 6.98))).toBe('搭車約 17 分・7.0 km');
    expect(legText(GATE, at(18.7899, 98.9931), road(100, 0.6))).toMatch(/^搭車約 2 分（走路約 \d+ 分）・600 m$/);
    expect(legText(CNX, GATE, road(12000, 179, [CNX, GATE], 6.8))).toBe('搭車約 3 小時 20 分・179 km，另外約 6.8 km 沒有馬路');
  });
  it('兩個機場搭飛機；要搭船、沒有路、查不到的寫清楚，不亂給時間', () => {
    expect(legText(TPE, CNX, { no: 'far' })).toMatch(/^搭飛機・直線 \d+ km$/);
    expect(legText(at(22.57221, 120.34173, 'airport'), at(23.56039, 119.62944, 'airport'), { no: 'ferry' })).toMatch(/^搭飛機/);
    const states: LegState[] = ['wait', 'fail', { no: 'ferry' }, { no: 'road' }, { no: 'far' }];
    expect(states.map((l) => legText(CNX, GATE, l).replace(/直線 [\d.]+ km/, 'D'))).toEqual(['搭車時間查詢中…', 'D（搭車時間暫時查不到）', '中間要搭船・D', '沒有路可以開車到・D', 'D']);
  });
});

describe('去查', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const reply = (n: number): LegReply[] => Array.from({ length: n }, () => ({ sec: 600, km: 5, path: encodeLine([CNX, GATE]) }));
  it('一天查一次，查過的不再查；太遠的不查', async () => {
    const load = vi.fn(async (d: LatLng[]) => reply(d.length - 1));
    const changed = vi.fn();
    const l = createLegs(load, changed);
    l.want([[CNX, GATE], [TPE, CNX], [GATE]]);
    expect(l.get(CNX, GATE)).toBe('wait');
    expect(l.get(TPE, CNX)).toEqual({ no: 'far' });
    await vi.runAllTimersAsync();
    expect(l.get(CNX, GATE)).toMatchObject({ sec: 600, km: 5 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    l.want([[CNX, GATE]]);
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('連不上：說查不到，一分鐘內不一直試，之後再試', async () => {
    const load = vi.fn<(d: LatLng[]) => Promise<LegReply[] | null>>(async () => null);
    const l = createLegs(load, () => {});
    const days = [[CNX, GATE], [GATE, at(18.8, 98.92)]];
    l.want(days);
    await vi.runAllTimersAsync();
    expect(l.get(CNX, GATE)).toBe('fail');
    expect(load).toHaveBeenCalledTimes(1);
    l.want(days);
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 61_000);
    load.mockImplementation(async (d) => reply(d.length - 1));
    l.want(days);
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(3);
    expect(l.get(CNX, GATE)).toMatchObject({ sec: 600 });
  });
});
