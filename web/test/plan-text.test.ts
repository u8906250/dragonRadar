import { describe, expect, it } from 'vitest';
import { mergeText } from '../src/plan-locate';
import { planToText, sameTrip, swapText, textToPlan } from '../src/plan-text';
import { emptyPlan, type PlanBody, type PlanStop } from '../src/plans';

/** 規劃匯出文字、貼回來（2026-12-24） */
const types = [
  { key: 'airport', label: '機場' },
  { key: 'hotel', label: '飯店民宿' },
  { key: 'other', label: '其他' },
];
const stop = (o: Partial<PlanStop>): PlanStop => ({ id: Math.random().toString(36).slice(2), day: 1, name: '某地', type: 'other', lat: 18.788, lng: 98.9853, place: '', time: null, stay: null, what: null, note: null, by: null, photos: [], ...o });
const plan: PlanBody = {
  title: '清邁五天四夜',
  days: 3,
  startDate: '2027-01-03',
  note: '換泰銖\n\n第 2 天要早起\n1. 帶轉接頭',
  dayNotes: ['步行街：4 點開始\n位置：塔佩門', null, null],
  todos: [
    { id: 'a', text: '預訂 ChangChill（1/5，最優先）', due: null, done: false },
    { id: 'b', text: 'Agoda 會扣住宿費', due: '2026-12-31', done: true },
  ],
  gifts: [
    { id: 'g', text: '海鹽巧克力布朗尼（Bruno）', place: 'Big C、Tops', note: '65 泰銖 https://www.threads.com/@a/post/b', done: false },
    { id: 'h', text: '芒果乾', place: null, note: null, done: true },
  ],
  public: true,
  stops: [
    stop({ name: '清邁機場', type: 'airport', time: '16:00', lat: 18.766801, lng: 98.962644, place: '60 Mahidol Rd (T1), Mueang', what: '入境、領行李', stay: 90, note: '帶 2 萬泰銖\n類型：現金' }),
    stop({ name: '週日步行街 -> 塔佩門', by: 'walk', photos: ['x'] }),
    stop({ day: 3, name: 'Baannalin Hometel', type: 'hotel', time: '09:05', lat: -8.5, lng: 115, by: 'car', stay: 60 }),
  ],
};
const text = planToText(plan, { types, at: () => '約 17:20', leg: () => '走路 約 11 分・800 m' });
const back = (t: string, into = emptyPlan()): PlanBody => {
  const r = textToPlan(t, types)!;
  return mergeText(into, r, r.stops.map((s) => ({ ...s, at: s.at ?? null })), new Set(r.stops.map((s) => s.day))).plan;
};
const bare = (p: PlanBody) => ({ ...p, public: false, todos: p.todos!.map((t) => ({ ...t, id: '' })), gifts: p.gifts!.map((g) => ({ ...g, id: '' })), stops: p.stops.map((s) => ({ ...s, id: '', photos: [] })) });

describe('匯出文字', () => {
  it('伴手禮：貼回同一個行程不會變兩份；以前匯出的（沒有這一段）貼回來，本來的留著', () => {
    const swap = (t: string): PlanBody => {
      const r = textToPlan(t, types)!;
      return swapText(plan, r, r.stops.map((s) => ({ ...s, at: s.at ?? null })), new Set([1, 2, 3])).plan;
    };
    expect(swap(text.replace('□ 海鹽', '☑ 海鹽')).gifts!.map((g) => [g.text, g.done])).toEqual([['海鹽巧克力布朗尼（Bruno）', true], ['芒果乾', true]]);
    const old = text.replace(/伴手禮清單[\s\S]*?\n\n/, '');
    expect(old).not.toContain('芒果乾');
    expect(textToPlan(old, types)!.gifts).toBeUndefined();
    expect(swap(old).gifts).toEqual(plan.gifts);
  });
  it('貼回來跟原本一樣（照片、公開除外）：備註裡像欄位、像下一站的字也不會弄錯', () => {
    expect(bare(back(text))).toEqual(bare(plan));
  });
  it('人看得懂：每天、每一站、怎麼去、待辦', () => {
    expect(text.split('\n').slice(0, 3)).toEqual(['清邁五天四夜', '天數：3', '出發日期：2027/1/3']);
    for (const s of ['☑ Agoda 會扣住宿費（期限 2026/12/31）', '第 1 天　1/3（週日）', '1. 16:00 清邁機場', '停留：1 小時 30 分', '↓ 走路 約 11 分・800 m', '2. 約 17:20 週日步行街 -> 塔佩門', '位置：18.766801, 98.962644（60 Mahidol Rd (T1), Mueang）\nGoogle 地圖：https://www.google.com/maps/search/?api=1&query=18.766801%2C98.962644']) expect(text).toContain(s);
  });
  it('Windows 換行、每行前後多了空白也讀得回來', () => {
    expect(bare(back(text.split('\n').map((l) => `  ${l} `).join('\r\n')))).toEqual(bare(plan));
  });
  it('自己加一行、拿掉位置：當成一站，位置再找；其他的字留在備註', () => {
    const t = textToPlan(text.replace('位置：-8.5, 115', '18:30 吃晚餐\n記得訂位'), types)!;
    expect(t.stops.slice(-2).map((s) => [s.name, s.time, s.at, s.note])).toEqual([
      ['Baannalin Hometel', '09:05', undefined, null],
      ['吃晚餐', '18:30', undefined, '記得訂位'],
    ]);
    expect(t.near[2]).toEqual(expect.objectContaining({ lat: 18.766801 }));
  });
  it('加連結以前匯出的文字也讀得回來', () => {
    expect(bare(back(text.replace(/^Google 地圖：.*\n/gm, '')))).toEqual(bare(plan));
  });
  it('別的行程文字不當成這個格式，照舊給 AI 讀', () => {
    expect(textToPlan('Day 1 1/3（日）\n16:00 抵達清邁機場', types)).toBeNull();
    expect(textToPlan('第 1 天\n1. 10:00 清邁機場', types)).toBeNull();
  });
  it('改幾個字貼回同一個行程：換掉、不會多一份，照片留著，沒勾的那天不動', () => {
    const t = textToPlan(text.replace('週日步行街 -> 塔佩門', '週日步行街').replace('16:00 清邁機場', '15:00 清邁機場'), types)!;
    expect(sameTrip(plan, t)).toBe(true);
    expect(sameTrip(emptyPlan(), t)).toBe(false);
    const p = swapText(plan, t, t.stops.map((s) => ({ ...s, at: s.at ?? null })), new Set([1])).plan;
    expect(p.stops.map((s) => [s.id, s.name, s.time, s.photos])).toEqual([
      [plan.stops[0].id, '清邁機場', '15:00', []],
      [plan.stops[1].id, '週日步行街', null, ['x']],
      [plan.stops[2].id, 'Baannalin Hometel', '09:05', []],
    ]);
    expect([p.note, p.dayNotes, p.todos!.length, p.public]).toEqual([plan.note, plan.dayNotes, 2, true]);
  });
});
