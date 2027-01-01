import { describe, expect, it } from 'vitest';
import market from '../src/td-stages/market.json';
import { HEARTS, judgeTd, TdSim, type TdStage, VEGS, WAVES } from '../src/td-sim';
import { playTd } from './td-bot';

/** 守住果菜市場（2027-01-01）的模擬 */
const S: TdStage = market;
const gap = (x: number, y: number, r: readonly number[]): number => {
  let m = Infinity;
  for (let i = 0; i + 3 < r.length; i += 2) {
    const [dx, dy] = [r[i + 2] - r[i], r[i + 3] - r[i + 1]];
    const t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (y - r[i + 1]) * dy) / (dx * dx + dy * dy)));
    m = Math.min(m, Math.hypot(r[i] + dx * t - x, r[i + 1] + dy * t - y));
  }
  return m;
};

describe('守住果菜市場：地圖', () => {
  it('每個屋頂都打得到路，每顆高麗菜都擋在路上，三條路都有得擋', () => {
    const near = (x: number, y: number): number => Math.min(...S.routes.map((r) => gap(x, y, r)));
    for (const [x, y] of S.spots) expect(near(x, y)).toBeLessThan(VEGS.onion.lv[0].range - 5);
    for (const [x, y] of S.walls) expect(near(x, y)).toBeLessThan(1);
    for (const r of S.routes) expect(S.walls.filter(([x, y]) => gap(x, y, r) < 1).length).toBeGreaterThan(1);
  });
  it('小法都從市場門口出發，卡片一張比一張遠', () => {
    const end = S.routes[0].slice(-2);
    const len = S.cards.map((w) => {
      expect(w.slice(0, 2)).toEqual(end);
      return w.reduce((n, _, i) => (i > 1 && i % 2 === 0 ? n + Math.hypot(w[i] - w[i - 2], w[i + 1] - w[i - 1]) : n), 0);
    });
    expect([...len].sort((a, b) => a - b)).toEqual(len);
    expect(S.cards.length).toBeGreaterThanOrEqual(WAVES);
  });
});

describe('守住果菜市場：玩', () => {
  it('同一個種子、同樣的動作，重算出來一模一樣', () => {
    for (const seed of [1, 77, 2 ** 31 - 1]) {
      const s = playTd(S, seed);
      expect(judgeTd(S, seed, s.log.join(','))).toEqual({ score: s.score, clear: s.phase === 'won', waves: s.wave, hearts: s.hearts, facts: s.facts, kills: s.kills, sec: Math.round(s.tick / 2) / 10 });
    }
  });
  it('會想的過得了；什麼都不做、只守不派小法的過不了', () => {
    const wins = Array.from({ length: 8 }, (_, i) => playTd(S, 500 + i)).filter((s) => s.phase === 'won');
    expect(wins.length).toBeGreaterThanOrEqual(7);
    expect(wins.every((s) => s.facts === WAVES && s.hearts > 0 && s.score > 1500)).toBe(true);
    expect(playTd(S, 5, []).phase).toBe('lost');
    const guard = playTd(S, 5, undefined, null);
    expect([guard.phase, guard.wave, guard.facts]).toEqual(['lost', 0, 0]);
  });
  it('早一點拿到卡片分數比較多', () => {
    expect(playTd(S, 9).score).toBeGreaterThan(playTd(S, 9, undefined, 25).score);
  });
  it('買不起、放錯地方、還沒有卡片就派小法：做不到，也不會記下來', () => {
    const s = new TdSim(S, 3);
    expect(s.build(0, 'cabbage')).toBe(false);
    expect(s.build(s.roofs, 'potato')).toBe(false);
    expect(s.build(99, 'potato')).toBe(false);
    expect(s.fetch()).toBe(false);
    expect(s.build(0, 'potato')).toBe(true);
    expect(s.build(0, 'onion')).toBe(false);
    expect(s.build(1, 'chili')).toBe(true);
    expect(s.build(2, 'chili')).toBe(false);
    expect(s.log).toEqual(['0b0p', '0b1c']);
    expect(s.hearts).toBe(HEARTS);
  });
  it('剛放的反悔全部拿回；時間動了以後收掉只拿回七成，被吵過的高麗菜更少', () => {
    const s = new TdSim(S, 3);
    s.build(s.roofs, 'cabbage');
    expect(s.sellCash(s.roofs)).toBe(40);
    s.next();
    s.step();
    expect(s.sellCash(s.roofs)).toBe(28);
    s.plots[s.roofs].hp /= 2;
    expect(s.sellCash(s.roofs)).toBe(14);
    const had = s.cash;
    s.sell(s.roofs);
    expect([s.cash - had, s.plots[s.roofs].veg]).toEqual([14, null]);
  });
});

describe('守住果菜市場：伺服器檢查紀錄', () => {
  const s = playTd(S, 77);
  const log = s.log.join(',');
  it('亂編的不算', () => {
    for (const bad of [null, 3, '', 'x', '0b0q', `${log},`, '0b0p,0b0p', '0b0p,0b1p,0b2p,0b3p', '5b0p', '0d', '0n,0n', '0b0p', '9999999n', '1,'.repeat(9000)]) expect(typeof judgeTd(S, 77, bad), String(bad).slice(0, 30)).toBe('string');
    // 沒玩完（最後一波沒按開始）、時間倒著走
    const last = s.log.map((x) => x.endsWith('n')).lastIndexOf(true);
    expect(judgeTd(S, 77, s.log.slice(0, last).join(','))).toBe('還沒玩完');
    expect(typeof judgeTd(S, 77, [...s.log.slice(0, 20), '3b6p', ...s.log.slice(20)].join(','))).toBe('string');
  });
});
