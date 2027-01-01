import { describe, expect, it } from 'vitest';
import { adviceText, applyAdvice, daysIn, editLine, type PlanAdvice, type PlanEdit } from '../src/plan-edits';
import { emptyPlan, type PlanBody, type PlanStop } from '../src/plans';

/** 規劃「問 AI」的建議怎麼寫、怎麼放進行程（2026-12-28） */
const st = (id: string, day: number, name: string, more: Partial<PlanStop> = {}): PlanStop => ({ id, day, name, type: 'temple', lat: 18.79, lng: 98.98, place: '泰國 清邁', time: null, stay: null, what: null, note: null, by: null, photos: [], ...more });
const plan = (more: Partial<PlanBody> = {}): PlanBody => ({
  ...emptyPlan(),
  title: '清邁',
  days: 2,
  stops: [st('a', 1, '帕辛寺', { time: '10:00', stay: 60, by: 'walk', photos: ['p1'], what: '拜拜' }), st('b', 1, '夜市', { time: '18:00', note: '帶現金' }), st('h', 1, '飯店', { type: 'hotel', what: '回飯店' }), st('c', 2, '按摩', { time: '15:30' })],
  ...more,
});
const SPOT = { lat: 18.8, lng: 98.97, place: '尼曼' };
const run = (p: PlanBody, edits: PlanEdit[][], spot: typeof SPOT | null = SPOT, use = edits.map((_, i) => i)) => applyAdvice(p, edits.map((e): PlanAdvice => ({ why: '', edits: e })), new Set(use), () => spot);
const names = (p: PlanBody, day: number): string[] => p.stops.filter((s) => s.day === day).map((s) => s.name);

describe('放進行程', () => {
  it('改：只動有寫的欄位，照片、沒寫的留著；原本的規劃不動', () => {
    const p = plan();
    const r = run(p, [[{ op: 'change', id: 'a', time: '10:30', note: '穿長褲' }]]);
    expect(r).toMatchObject({ done: 1, left: [] });
    expect(r.plan.stops[0]).toEqual({ ...p.stops[0], time: '10:30', note: '穿長褲' });
    expect(p.stops[0].time).toBe('10:00');
  });
  it('換：位置、名稱換掉，時間留著，上一個地方的照片和字不留', () => {
    const r = run(plan(), [[{ op: 'swap', id: 'a', name: '契迪龍寺', type: 'temple', find: ['Wat Chedi Luang'] }]]);
    expect(r.plan.stops[0]).toMatchObject({ id: 'a', name: '契迪龍寺', lat: 18.8, place: '尼曼', time: '10:00', stay: 60, what: null, by: null, photos: [] });
  });
  it('移、加：排在說的那一站後面；連著加兩站照順序；最前面', () => {
    const add = (name: string, after: string | null): PlanEdit => ({ op: 'add', day: 1, after, name, type: 'eat', find: [] });
    expect(names(run(plan(), [[add('一', 'a'), add('二', 'a')]]).plan, 1)).toEqual(['帕辛寺', '一', '二', '夜市', '飯店']);
    expect(names(run(plan(), [[add('一', null), add('二', null)]]).plan, 1)).toEqual(['一', '二', '帕辛寺', '夜市', '飯店']);
    const r = run(plan(), [[{ op: 'move', id: 'a', day: 2, after: 'c', time: '17:00' }]]).plan;
    expect([names(r, 1), names(r, 2)]).toEqual([['夜市', '飯店'], ['按摩', '帕辛寺']]);
    expect(r.stops.find((s) => s.id === 'a')).toMatchObject({ day: 2, time: '17:00', by: null, photos: ['p1'] });
  });
  it('排在後面的那一站剛拿掉：接在那天最後，「回飯店」前面', () => {
    expect(names(run(plan(), [[{ op: 'remove', id: 'b' }, { op: 'add', day: 1, after: 'b', name: '餐廳', type: 'eat', find: [] }]]).plan, 1)).toEqual(['帕辛寺', '餐廳', '飯店']);
  });
  it('一項裡有一個做不了，整項不動；別項照做', () => {
    const p = plan();
    const r = run(p, [[{ op: 'remove', id: 'b' }, { op: 'remove', id: 'zz' }], [{ op: 'change', id: 'c', time: '16:00' }]]);
    expect(r).toMatchObject({ done: 1, left: [0] });
    expect(names(r.plan, 1)).toEqual(['帕辛寺', '夜市', '飯店']);
    expect(run(p, [[{ op: 'swap', id: 'a', name: '沒位置', type: 'eat', find: [] }]], null)).toMatchObject({ done: 0, left: [0] });
    expect(run(p, [[{ op: 'remove', id: 'a' }], [{ op: 'change', id: 'a', time: '09:00' }]]).left).toEqual([1]);
  });
  it('滿 10 站、全部拿光的不放；沒勾的不動', () => {
    const full = plan({ stops: Array.from({ length: 10 }, (_, i) => st(`s${i}`, 1, `站${i}`)) });
    expect(run(full, [[{ op: 'add', day: 1, after: null, name: '多的', type: 'eat', find: [] }]]).left).toEqual([0]);
    // 同一天裡移動不算多一站
    expect(run(full, [[{ op: 'move', id: 's9', day: 1, after: null }]]).plan.stops[0].id).toBe('s9');
    expect(run(plan({ stops: [st('a', 1, '帕辛寺')] }), [[{ op: 'remove', id: 'a' }]]).left).toEqual([0]);
    expect(run(plan(), [[{ op: 'remove', id: 'a' }]], SPOT, []).plan.stops.length).toBe(4);
  });
  it('待辦：一樣的不重複', () => {
    const p = plan({ todos: [{ id: 't', text: '訂位', due: null, done: true }] });
    const r = run(p, [[{ op: 'todo', text: '訂位', due: null }], [{ op: 'todo', text: '換泰銖', due: '2026-12-31' }]]);
    expect(r.plan.todos!.map((t) => [t.text, t.due, t.done])).toEqual([['訂位', null, true], ['換泰銖', '2026-12-31', false]]);
  });
});

describe('一句話裡寫了幾天', () => {
  it('看得出去幾天，最多 7 天', () => {
    for (const [t, n] of [['清邁五天四夜，喜歡寺廟', 5], ['3天2夜 台南', 3], ['京都 兩天一夜', 2], ['台中一日遊', 1], ['東京 4 天', 4], ['去 10 天', 7], ['玩十天', 7]] as const) expect(daysIn(t), t).toBe(n);
  });
  it('日期、第幾天、每一天的不算', () => {
    for (const t of ['清邁，喜歡寺廟', '1/3日出發', '1月3日去', '第二天要休息', '每一天都想吃小吃', '最後一天晚點走', '其中一天去海邊', '三日月沙灘']) expect(daysIn(t), t).toBeNull();
  });
});

describe('寫給人看的', () => {
  const p = plan();
  const text = (e: PlanEdit): string => {
    const l = editLine(p, e);
    return [`${l.tag}｜${l.text}`, ...l.more].join('｜');
  };
  it('照動作寫：原本 → 後來', () => {
    expect(text({ op: 'change', id: 'a', time: '10:30', stay: 90, by: 'car' })).toBe('改｜第 1 天 帕辛寺：10:00 → 10:30，停留 1 小時 → 1 小時 30 分，搭車過去');
    expect(text({ op: 'change', id: 'b', note: '帶現金、早點去' })).toBe('改｜第 1 天 夜市｜備註改成：帶現金、早點去');
    expect(text({ op: 'swap', id: 'c', name: 'Muse', type: 'other', find: [], stay: 120 })).toBe('換｜第 2 天 15:30 按摩 → Muse，停留 2 小時');
    expect(text({ op: 'move', id: 'a', day: 2, after: 'c', time: '17:00' })).toBe('移｜第 1 天 10:00 帕辛寺 → 第 2 天 按摩後面，17:00 到');
    expect(text({ op: 'move', id: 'b', day: 1, after: null })).toBe('移｜第 1 天 18:00 夜市 → 第 1 天 最前面');
    expect(text({ op: 'remove', id: 'b' })).toBe('拿掉｜第 1 天 18:00 夜市');
    expect(text({ op: 'add', day: 2, after: 'c', name: '咖啡', type: 'cafe', find: [], time: '14:00', what: '休息' })).toBe('加｜第 2 天 14:00 咖啡｜做什麼：休息');
    expect(text({ op: 'add', day: 2, after: 'c', name: '咖啡', type: 'cafe', find: [] })).toBe('加｜第 2 天 咖啡，排在第 2 天 按摩後面');
    expect(text({ op: 'todo', text: '換泰銖', due: '2026-12-31' })).toBe('待辦｜換泰銖（12/31（週四））');
  });
  it('一項寫成一行（接著問的時候送給 AI）', () => {
    const edits: PlanEdit[] = [{ op: 'remove', id: 'b' }, { op: 'change', id: 'a', stay: 90 }];
    expect(adviceText({ why: '太趕', edits }, edits.map((e) => editLine(p, e)))).toMatch(/^太趕：拿掉 第 1 天 18:00 夜市；改 第 1 天 帕辛寺：停留 .+ → .+$/);
    expect(adviceText({ why: '', edits: [edits[0]] }, [editLine(p, edits[0])])).toBe('拿掉 第 1 天 18:00 夜市');
  });
  it('只有一天的不寫第幾天', () => {
    expect(editLine({ ...p, days: 1 }, { op: 'remove', id: 'a' }).text).toBe('10:00 帕辛寺');
  });
});
