import { describe, expect, it } from 'vitest';
import { FISH, HERONS, HERON_SHY_M, inLake, inRing, ringDist, TURTLE_BANK_M, TURTLES, Wildlife, type Pt, type WildLand } from '../src/park-wildlife';
import { ZHONGSHAN_PARK as Z } from '../src/zhongshan';

// 真的國館：草地（不含花台）、翠湖（第二個水面）
const O = Z.outline[0];
const en = ([lat, lng]: Pt): Pt => [(lng - O[1]) * 111320 * Math.cos((O[0] * Math.PI) / 180), (lat - O[0]) * 110574];
const ring = (r: Pt[]): Pt[] => r.map(en);
const [outer, ...islands] = Z.water[1].map(ring);
const lake = { outer, islands };
const lawns = Z.green.filter((_, i) => !Z.flowerBeds.includes(i)).map(ring);
// 岸上：不在水裡、離翠湖 3 公尺內（測試用；3D 用人走不走得到），或小島上
const bankOk = (p: Pt): boolean => islands.some((i) => inRing(p, i)) || (!inRing(p, outer) && ringDist(p, outer) < 3);
const land: WildLand = { lawns, lake, bankOk };
const seeded = (x: number) => () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
const DT = 1 / 20;

describe('國館的黑冠麻鷺', { timeout: 60_000 }, () => {
  it('10 隻散在草地上，大多站著、偶爾走幾步、啄地、伸長脖子；一直待在自己那塊草地', () => {
    const w = new Wildlife(land, seeded(3));
    expect(w.herons.length).toBe(HERONS);
    expect(new Set(w.herons.map((h) => h.lawn)).size).toBeGreaterThan(3);
    const did = new Map<string, number>();
    const start = w.herons.map((h) => [...h.at] as Pt);
    for (let t = 0; t < 900; t += DT) {
      w.step(DT, null);
      for (const h of w.herons) {
        did.set(h.do, (did.get(h.do) ?? 0) + DT);
        expect(inRing(h.at, lawns[h.lawn])).toBe(true);
      }
    }
    const all = [...did.values()].reduce((a, b) => a + b, 0);
    // 站著（含警戒）的時間最多
    expect(((did.get('stand') ?? 0) + (did.get('alert') ?? 0)) / all).toBeGreaterThan(0.6);
    for (const k of ['walk', 'peck', 'alert']) expect(did.get(k) ?? 0).toBeGreaterThan(5);
    // 有走動，但不會跑很遠（都在原本的草地）
    expect(w.herons.some((h, i) => Math.hypot(h.at[0] - start[i][0], h.at[1] - start[i][1]) > 1)).toBe(true);
  });
  it('你走太近：伸長脖子，再近就慢慢走開（還在草地上）', () => {
    const w = new Wildlife(land, seeded(5));
    const h = w.herons[0];
    const you: Pt = [h.at[0] + 1, h.at[1]];
    let [far, neck] = [0, 0];
    for (let t = 0; t < 20; t += DT) {
      w.step(DT, you);
      far = Math.max(far, Math.hypot(h.at[0] - you[0], h.at[1] - you[1]));
      neck = Math.max(neck, h.neck);
      expect(inRing(h.at, lawns[h.lawn])).toBe(true);
    }
    expect(far).toBeGreaterThan(HERON_SHY_M + 0.5);
    expect(neck).toBeGreaterThan(0.5);
  });
});

describe('翠湖的魚和烏龜', { timeout: 60_000 }, () => {
  it('魚一直在水裡游，不碰岸和小島', () => {
    const w = new Wildlife(land, seeded(7));
    expect(w.fish.length).toBe(FISH);
    const start = w.fish.map((f) => [...f.at] as Pt);
    for (let t = 0; t < 600; t += DT) {
      w.step(DT, null);
      for (const f of w.fish) expect(inLake(lake, f.at, 0.3)).toBe(true);
    }
    expect(w.fish.filter((f, i) => Math.hypot(f.at[0] - start[i][0], f.at[1] - start[i][1]) > 2).length).toBeGreaterThan(FISH / 2);
  });
  it('你站在湖邊：魚游過來', () => {
    const w = new Wildlife(land, seeded(9));
    // 湖邊一點（岸上，離水 0.5 公尺）
    let you: Pt = outer[0];
    for (const p of outer) {
      const q: Pt = [p[0] + 0.5, p[1]];
      if (!inRing(q, outer)) {
        you = q;
        break;
      }
    }
    const near = (): number => w.fish.filter((f) => Math.hypot(f.at[0] - you[0], f.at[1] - you[1]) < 4).length;
    const before = near();
    for (let t = 0; t < 240; t += DT) w.step(DT, you);
    expect(near()).toBeGreaterThan(before + 2);
  });
  it('烏龜在水裡游，有時候爬到岸邊（離水邊不到 0.9 公尺）曬太陽，再回到水裡', () => {
    const w = new Wildlife(land, seeded(11));
    expect(w.turtles.length).toBe(TURTLES);
    const seen = new Set<string>();
    let landed = 0;
    let backIn = 0;
    const was = w.turtles.map((t) => t.do);
    for (let t = 0; t < 1800; t += DT) {
      w.step(DT, null);
      w.turtles.forEach((tu, i) => {
        seen.add(tu.do);
        if (tu.do === 'walk' || tu.do === 'bask') {
          expect(bankOk(tu.at)).toBe(true);
          const edge = Math.min(ringDist(tu.at, outer), ...islands.map((r) => ringDist(tu.at, r)));
          expect(edge).toBeLessThan(TURTLE_BANK_M + 0.05);
        } else if (tu.do === 'swim') expect(inLake(lake, tu.at, 0.1)).toBe(true);
        if (was[i] !== 'bask' && tu.do === 'bask') landed++;
        if (was[i] === 'dive' && tu.do === 'swim') backIn++;
        was[i] = tu.do;
      });
    }
    for (const k of ['swim', 'climb', 'walk', 'bask', 'back', 'dive']) expect(seen.has(k)).toBe(true);
    expect(landed).toBeGreaterThan(2);
    expect(backIn).toBeGreaterThan(1);
  });
  it('你走近曬太陽的烏龜：牠趕快滑回水裡', () => {
    const w = new Wildlife(land, seeded(13));
    let tu = w.turtles[0];
    for (let t = 0; t < 3600 && !w.turtles.some((x) => x.do === 'bask'); t += DT) w.step(DT, null);
    tu = w.turtles.find((x) => x.do === 'bask')!;
    expect(tu).toBeTruthy();
    const you: Pt = [tu.at[0] + 1.5, tu.at[1]];
    let t = 0;
    for (; t < 30 && tu.do !== 'swim'; t += DT) w.step(DT, you);
    expect(tu.do).toBe('swim');
    expect(t).toBeLessThan(12);
  });
});
