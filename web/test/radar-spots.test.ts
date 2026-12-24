import { describe, expect, it } from 'vitest';
import { clip, curbOf, mergeSpots, pickSession, signAt, spotIcon, spotState } from '../src/radar-spots';
import type { EventOut } from '../src/types';
import { ringDist, segDist, toEN, toLL, type Pt } from '../src/woof-land';
import { houses, inHouse, roadList } from './earth-data';

/** 地球 3D 裡雷達上的點（2026-12-24 使用者說「幫我把大安跟信義區的雷達上的點 標註進3D裡面」） */
const T = Math.floor(Date.UTC(2026, 11, 24, 6, 0) / 1000); // 12/24（四）14:00
const H = 3600;
const ev = (o: Partial<EventOut>): EventOut => ({
  id: 1, kind: 'store', title: '小店', item: null, startAt: T - 1e6, endAt: T + 1e7, placeText: '大安區', lat: 25.03, lng: 121.55, status: 'active', confidence: 1, keyword: null,
  post: { id: 'x', username: null, permalink: null, postedAt: T, text: '' }, ...o,
});
const all = (): boolean => true;

describe('3D 要標哪些點', () => {
  it('結束的、線上的、只知道哪一區的、範圍外的不標', () => {
    const list = [
      ev({ id: 1, title: '開著' }),
      ev({ id: 2, title: '結束', endAt: T - 1 }),
      ev({ id: 3, title: '線上', extra: { online: true } }),
      ev({ id: 4, title: '沒位置', lat: null as unknown as number, lng: null as unknown as number }),
      ev({ id: 5, title: '只知道區', approxArea: '臺北市大安區' }),
      ev({ id: 6, title: '別區', lat: 25.08 }),
    ];
    expect(mergeSpots([['taipai', list]], T, (p) => p[1] < 1000).map((s) => s.ev.title)).toEqual(['開著']);
  });
  it('複製到別的雷達的店家合成一個，兩個雷達都寫；同名不同位置的分開', () => {
    const r = mergeSpots([['taipai', [ev({ id: 1 }), ev({ id: 2, lat: 25.035 })]], ['dog', [ev({ id: 9 })]]], T, all);
    expect(r.length).toBe(2);
    expect(r[0].radars).toEqual(['taipai', 'dog']);
    expect(r[0].all.length).toBe(1);
  });
  it('同一個活動好幾場合成一個，顯示還沒結束的第一場', () => {
    const day = (id: number, d: number): EventOut => ev({ id, kind: 'activity', title: '讀劇', startAt: T + d * 24 * H, endAt: T + d * 24 * H + 2 * H, extra: { topic: '演出' } });
    const [s] = mergeSpots([['current', [day(3, 2), day(1, 0), day(2, 1)]]], T, all);
    expect(s.all.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(spotState(s, T)).toMatchObject({ pale: false, short: '進行中', line: '進行中・到 16:00（共 3 場）' });
    expect(pickSession(s, T + 3 * H)).toBe(true);
    expect(s.ev.id).toBe(2);
    expect(spotState(s, T + 3 * H)).toMatchObject({ pale: true, short: '明天 14:00', line: '明天 14:00–16:00（共 2 場）' });
    expect(pickSession(s, T + 80 * H)).toBe(false);
  });
});

describe('招牌上寫的', () => {
  const store = (open: unknown, m: 'taipai' | 'sights' | 'dog' = 'taipai', type = 'eat') => mergeSpots([[m, [ev({ extra: { type, open } })]]], T, all)[0];
  it('店家：營業中、休息中（幾點開）、沒寫營業時間；景點說「開放」', () => {
    const daily = [1, 2, 3, 4, 5, 6, 7].map((d) => [d, 11 * 60, 21 * 60 + 30]);
    expect(spotState(store(daily), T)).toEqual({ pale: false, short: '營業中', line: '營業中・開到 21:30' });
    expect(spotState(store(daily), T + 8 * H)).toEqual({ pale: true, short: '休息中・明天 11:00 開門', line: '休息中・明天 11:00 開門' });
    expect(spotState(store([[4, 18 * 60, 24 * 60]]), T + 5 * H).line).toBe('營業中・開到 24:00');
    expect(spotState(store(null), T)).toEqual({ pale: true, short: '', line: '沒寫營業時間' });
    expect(spotState(store(null, 'sights', 'park'), T).pale).toBe(false);
    expect(spotState(store(null, 'dog', 'outdoor'), T).pale).toBe(false);
    expect(spotState(store(daily, 'sights', 'museum'), T).line).toBe('開放中・開到 21:30');
  });
  it('圖示、顏色跟雷達一樣；沒有類型的也有顏色', () => {
    expect(spotIcon(ev({ extra: { type: 'cafe' } })).glyph).toBe('cafe');
    expect(spotIcon(ev({ kind: 'activity', extra: { topic: '市集' } })).glyph).toBe('market');
    expect(spotIcon(ev({ kind: 'giveaway' })).glyph).toBe('gift');
    for (const e of [ev({}), ev({ kind: 'activity', title: '不知道' }), ev({ kind: 'job' }), ev({ kind: 'session' })]) expect(spotIcon(e).color).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('太長的名字截掉', () => {
    expect(clip('旺德刈包Want Taiwanese Burger', 12)).toMatch(/…$/);
    expect(clip('永康公園', 12)).toBe('永康公園');
  });
});

describe('招牌掛在哪裡', () => {
  // 一條往東的路（寬 6）、北邊 8 公尺開始是房子
  const road = [{ cls: 'm', w: 6, pts: [[-50, 0], [50, 0]] as Pt[] }];
  const wall = (p: Pt): boolean => p[1] > 8 && p[1] < 30;
  it('店在房子裡：掛在馬路那一面的牆外面；房子還沒讀到先放路邊；沒有房子就在原位', () => {
    const c = curbOf([5, 18], road)!;
    expect(c.q[0]).toBeCloseTo(5);
    expect(c.q[1]).toBeCloseTo(0);
    const at = signAt([5, 18], c, wall);
    expect(at[0]).toBeCloseTo(5);
    expect(at[1]).toBeGreaterThan(7);
    expect(at[1]).toBeLessThan(8);
    expect(signAt([5, 18], c)[1]).toBeCloseTo(3.9);
    expect(signAt([5, 18], c, () => false)).toEqual([5, 18]);
    expect(curbOf([5, 200], road)).toBeNull();
    expect(signAt([5, 200], null)).toEqual([5, 200]);
  });
  it('定位在路中間的（只查得到路名）：掛在其中一邊', () => {
    const at = signAt([5, 0.1], curbOf([5, 0.1], road), wall);
    expect(Math.abs(at[1])).toBeGreaterThan(3);
  });
  it('真的街道：隨便挑幾百棟房子當店家，招牌都不在房子裡、不在路中間，離那棟房子不遠', () => {
    const picks = houses.filter((b, i) => i % 97 === 0 && b.mh < 2.2 && b.ring.length < 12);
    expect(picks.length).toBeGreaterThan(200);
    let [n, inWall, mid, far] = [0, 0, 0, 0];
    for (const b of picks) {
      const home: Pt = [b.ring.reduce((a, p) => a + p[0], 0) / b.ring.length, b.ring.reduce((a, p) => a + p[1], 0) / b.ring.length];
      const c = curbOf(home, roadList);
      if (!c) continue;
      n++;
      const at = signAt(home, c, inHouse);
      if (inHouse(at)) inWall++;
      if (Math.hypot(at[0] - c.q[0], at[1] - c.q[1]) < Math.min(c.hw, 2) - 0.8) mid++;
      if (ringDist(at, b.ring) > 45) far++;
    }
    expect(n / picks.length).toBeGreaterThan(0.9);
    expect(inWall / n).toBeLessThan(0.04);
    expect(mid / n).toBeLessThan(0.02);
    expect(far / n).toBeLessThan(0.03);
  });
  it('座標換算跟雷達的位置一樣', () => {
    const p = toEN(25.0301, 121.5531);
    const [lat, lng] = toLL(...p);
    expect(lat).toBeCloseTo(25.0301, 6);
    expect(lng).toBeCloseTo(121.5531, 6);
    expect(segDist([0, 1], [-5, 0], [5, 0])).toBe(1);
  });
});
