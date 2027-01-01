import { HZ, TdSim, type TdStage, VEGS, type Veg } from '../src/td-sim';

/** 照清單買的機器人（測試用）：「4c」是在第 4 個點請辣椒、「4+」是升級；錢不夠就等。delay：卡片出現後幾秒派小法，null 是不派 */
const CODE: Record<string, Veg> = { p: 'potato', o: 'onion', c: 'chili', w: 'cabbage' };
export const GOOD_PLAN = '0p 4c 1p 17w 2o 4+ 0+ 1+ 5p 2+ 7c 3p 4+ 1+ 0+ 2+ 18w 19w 7+ 3+ 13c 6p 5+ 3+ 13+ 6+'.split(' ');
export function playTd(stage: TdStage, seed: number, plan: readonly string[] = GOOD_PLAN, delay: number | null = 0): TdSim {
  const s = new TdSim(stage, seed);
  let i = 0;
  let seen = 0;
  const shop = (): void => {
    for (; i < plan.length; i++) {
      const spot = parseInt(plan[i], 10);
      const veg = CODE[plan[i].slice(-1)];
      const cost = veg ? (s.plots[spot].veg ? null : VEGS[veg].lv[0].cost) : s.upCost(spot);
      if (cost === null) continue;
      if (s.cash < cost) return;
      if (veg) s.build(spot, veg);
      else s.upgrade(spot);
    }
  };
  while (s.phase === 'build' || s.phase === 'wave') {
    shop();
    if (s.phase === 'build') {
      s.next();
      seen = 0;
    }
    if (s.card.on && delay !== null && ++seen > delay * HZ) s.fetch();
    s.step();
    s.take();
  }
  return s;
}
