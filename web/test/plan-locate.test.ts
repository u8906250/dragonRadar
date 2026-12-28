import { describe, expect, it } from 'vitest';
import type { FoundPlace } from '../src/find';
import { alike, createFinder, landmark, mergeText, queriesOf, type Placed, type TextPlan, type TextStop } from '../src/plan-locate';
import { emptyPlan, type PlanStop } from '../src/plans';
import { CHIANG_MAI_POIS } from '../src/pois-chiangmai';
import { TW_POIS } from '../src/pois-tw';

/** 貼上文字變成行程：找位置、放進規劃（2026-12-24） */
const CM = { lat: 18.79, lng: 98.98 };
const data = { counties: [], towns: [], pois: [...TW_POIS, ...CHIANG_MAI_POIS] };
const ts = (day: number, name: string, more: Partial<TextStop> = {}): TextStop => ({ day, time: null, stay: null, name, type: 'other', what: null, note: null, find: [], ...more });
const hit = (name: string, lat: number, lng: number, kind = '景點'): FoundPlace => ({ name, area: '泰國', kind, lat, lng, km: 1 });

describe('名稱對不對得上', () => {
  it('拼法差一點的算同一個', () => {
    for (const [h, w] of [['Khao Soy Mae Sai', 'Khao Soi Mae Sai'], ['Buatong Waterfall', 'Bua Thong Waterfall'], ['Old Chiang Mai Cultural Center', 'Old Chiangmai Cultural Center'], ['ChangChill Elephant Sanctuary', 'ChangChill'], ['臺北101', '台北 101']]) expect(alike(h, w), `${h} / ${w}`).toBe(2);
  });
  it('簡體、日文、繁體是同一個字', () => {
    for (const [h, w] of [['伏见稻荷大社', '伏見稲荷大社'], ['锦市场', '錦市場'], ['关西国际机场', '關西國際機場'], ['黒門市場', '黑門市場'], ['関西国際空港', '關西國際空港'], ['金沢21世紀美術館', '金澤21世紀美術館'], ['龍安寺', '竜安寺']]) expect(alike(h, w), `${h} / ${w}`).toBe(2);
    expect(alike('锦天满宫', '錦市場')).toBe(0);
  });
  it('只是有點像的不算', () => {
    for (const [h, w] of [['Doi Khao Kwai Soi 1', 'Khao Soi Mae Sai'], ['Chiang Mai', 'Chiang Mai Night Bazaar'], ['Wat Umong', 'Wat Phra Singh'], ['Ban Nong Bua', 'Bua Tong'], ['', 'A']]) expect(alike(h, w), `${h} / ${w}`).toBe(0);
  });
  it('名字太短、只是裡面有：可能是別的', () => {
    for (const [h, w] of [['台南孔子廟', '台南孔廟'], ['嘉義市孔廟', '孔廟'], ['文章牛肉湯安平總店', '牛肉湯']]) expect(alike(h, w), `${h} / ${w}`).toBe(1);
  });
  it('照什麼名稱查：台灣先用原本的中文；英文店名照抄；沒有店名的不查', () => {
    const tn = { lat: 23, lng: 120.21 };
    expect(queriesOf(ts(1, '林百貨', { find: ['Hayashi Department Store', '林百貨'] }), tn)).toEqual(['林百貨', 'Hayashi Department Store']);
    expect(queriesOf(ts(1, '素帖寺', { find: ['Wat Phra That Doi Suthep'] }), CM)).toEqual(['Wat Phra That Doi Suthep', '素帖寺']);
    expect(queriesOf(ts(1, 'Khao Soi Nimman'), CM)).toEqual(['Khao Soi Nimman']);
    expect(queriesOf(ts(1, '週六夜市（Wualai Walking Street）'), CM)).toEqual(['週六夜市', 'Wualai Walking Street']);
    for (const n of ['午餐', '腳底按摩', '吃晚餐', '飯店']) expect(queriesOf(ts(1, n), CM), n).toEqual([]);
  });
});

describe('找位置', () => {
  it('網頁裡的地標：中文、英文別名都認得；同名的用那一天的城市附近的', () => {
    expect(landmark(['帕辛寺 Wat Phra Singh', 'Wat Phra Singh'], data, CM)).toMatchObject({ lat: 18.78859 });
    expect(landmark(['素帖寺', 'Wat Phra That Doi Suthep'], data, CM)).toMatchObject({ lat: 18.80501, place: '泰國 清邁' });
    expect(landmark(['清邁機場'], data, { lat: 25.03, lng: 121.56 })).toBeNull();
    expect(landmark(['清邁機場'], data, null)).not.toBeNull();
  });
  const finder = (replies: Record<string, FoundPlace[] | number>, have: PlanStop[] = []) => {
    const asked: string[] = [];
    const f = createFinder({
      data,
      near: () => CM,
      known: () => true,
      have,
      search: async (q) => {
        asked.push(q);
        const r = replies[q] ?? [];
        return typeof r === 'number' ? { ok: false, status: r, message: '太多次' } : { ok: true, data: r };
      },
    });
    return { f, asked };
  };
  it('名稱對不上的不用，換下一個名稱再問；同一個地方只問一次', async () => {
    const { f, asked } = finder({ 'Khao Soi Mae Sai': [hit('Doi Khao Kwai Soi 1', 19.89, 99.82, '路')], 'Khao Soy Mae Sai': [hit('Khao Soy Mae Sai', 18.7996, 98.9752, '餐廳')] });
    const s = ts(1, 'Khao Soi Mae Sai', { find: ['Khao Soi Mae Sai', 'Khao Soy Mae Sai'] });
    expect(await f.find(s)).toMatchObject({ lat: 18.7996 });
    await f.find({ ...s, day: 3 });
    expect(asked).toEqual(['Khao Soi Mae Sai', 'Khao Soy Mae Sai']);
  });
  it('用當地文字查到、比不出來的：標成請確認；太遠的不要', async () => {
    const { f } = finder({ น้ำตกบัวตอง: [hit('Buatong Falls', 19.068, 99.0795)], ไกล: [hit('Far Away', 7.8, 98.3)] });
    expect(await f.find(ts(4, '黏黏瀑布', { find: ['Sticky Waterfall', 'น้ำตกบัวตอง'] }))).toMatchObject({ lat: 19.068, unsure: true });
    expect(await f.find(ts(4, '遠的', { find: ['ไกล'] }))).toBeNull();
  });
  it('AI 沒給名稱的用自己的名字查：一模一樣才放心，其他的請看一下', async () => {
    const { f } = finder({ 'Khao Soi Nimman': [hit('Khao Soi Nimman', 18.8, 98.967, '餐廳')], 牛肉湯: [hit('六千牛肉湯', 18.8, 98.96, '餐廳')] });
    expect((await f.find(ts(1, 'Khao Soi Nimman')))?.unsure).toBeUndefined();
    expect(await f.find(ts(1, '牛肉湯'))).toMatchObject({ unsure: true });
  });
  it('名稱一樣但在別的縣市：先找近的，沒有才請看一下', async () => {
    const far = hit('Doi Pui', 19.689, 99.765, '山');
    const a = finder({ 'Doi Pui': [far, hit('Doi Pui', 18.8155, 98.8855, '山')] });
    expect(await a.f.find(ts(2, 'Doi Pui', { find: ['Doi Pui'] }))).toEqual({ lat: 18.8155, lng: 98.8855, place: '泰國' });
    const b = finder({ 'Doi Pui': [far] });
    expect(await b.f.find(ts(2, 'Doi Pui', { find: ['Doi Pui'] }))).toMatchObject({ lat: 19.689, unsure: true });
  });
  it('改了名字的飯店：查到的是旅館就請看一下', async () => {
    const { f } = finder({ 'Le Meridien Chiang Mai': [hit('Chiang Mai Marriott Hotel', 18.784, 99.0, '旅館')] });
    expect(await f.find(ts(1, 'Le Meridien Chiang Mai', { type: 'hotel', find: ['Le Meridien Chiang Mai'] }))).toMatchObject({ lat: 18.784, unsure: true });
  });
  it('AI 排的：知道在哪一區，遠一點的同名寺廟請看一下；機場本來就遠；路名回英文的請看一下', async () => {
    const near = { lat: 35.02, lng: 135.7 };
    const f = (hits: FoundPlace[]) => createFinder({ sureKm: 25, data: { ...data, pois: [] }, near: () => near, known: () => true, have: [], search: async () => ({ ok: true, data: hits }) });
    const osaka = hit('天龍寺', 34.708, 135.492);
    expect(await f([osaka]).find(ts(1, '天龍寺', { find: ['Tenryu-ji'] }))).toMatchObject({ lat: 34.708, unsure: true });
    expect(await f([osaka, hit('天龙寺', 35.016, 135.677)]).find(ts(1, '天龍寺', { find: ['Tenryu-ji'] }))).toEqual({ lat: 35.016, lng: 135.677, place: '泰國' });
    expect(await f([hit('关西国际机场', 34.434, 135.223, '機場')]).find(ts(1, '關西國際機場', { type: 'airport', find: ['Kansai International Airport'] }))).toEqual({ lat: 34.434, lng: 135.223, place: '泰國' });
    const lane = hit('Hanamikoji-dori', 35.003, 135.775, '路');
    expect(await f([lane]).find(ts(1, '花見小路', { type: 'street', find: ['花見小路通'] }))).toMatchObject({ lat: 35.003, unsure: true });
    expect(await f([lane]).find(ts(1, '花見小路茶屋', { type: 'cafe', find: ['花見茶屋'] }))).toBeNull();
  });
  it('規劃裡已經有的同一間飯店：用它的位置', async () => {
    const { f, asked } = finder({}, [{ ...ts(1, 'Baannalin Hometel'), id: 'h', lat: 18.7947, lng: 98.9819, place: '', by: null, photos: [] }]);
    expect(await f.find(ts(2, 'Baannalin Hometel', { type: 'hotel', find: ['Baannalin Hometel'] }))).toMatchObject({ lat: 18.7947 });
    expect(asked).toEqual([]);
  });
  it('查太多次：後面的不再問，說原因', async () => {
    const { f, asked } = finder({ A1: 429 });
    await f.find(ts(1, '甲店', { find: ['A1', 'A2'] }));
    await f.find(ts(1, '乙店', { find: ['B1'] }));
    expect(asked).toEqual(['A1']);
    expect(f.stopped()).toBe('太多次');
  });
});

describe('放進規劃', () => {
  const text: TextPlan = { title: '清邁兩天', days: 2, startDate: '2027-01-03', note: '帶現金', dayNotes: ['早點睡', null], todos: [{ text: '填 TDAC', due: '2026-12-31' }], stops: [], near: [CM, CM] };
  const at = { ...CM, place: '泰國 清邁' };
  const put = (day: number, name: string, more: Partial<Placed> = {}): Placed => ({ ...ts(day, name), at, ...more });
  it('空的規劃：名稱、天數、日期、備註、待辦都帶進去；沒有位置的寫在當天的備註', () => {
    const r = mergeText(emptyPlan(), text, [put(1, 'A', { time: '09:00', stay: 60 }), put(1, '午餐', { at: null, time: '12:00', what: '吃麵' }), put(2, 'B')], new Set([1, 2]));
    expect(r.plan).toMatchObject({ title: '清邁兩天', days: 2, startDate: '2027-01-03', note: '帶現金', dayNotes: ['早點睡\n還沒有位置的：\n12:00 午餐：吃麵', null], public: false });
    expect(r.plan.stops.map((s) => [s.day, s.name, s.time, s.stay])).toEqual([[1, 'A', '09:00', 60], [2, 'B', null, null]]);
    expect(r.plan.todos).toMatchObject([{ text: '填 TDAC', due: '2026-12-31', done: false }]);
    expect(r).toMatchObject({ added: 2, noted: 1, lost: [] });
  });
  it('已經有的規劃：只放勾的那幾天，原本的名稱、日期、備註、那天的站都不動；一樣的待辦不重複', () => {
    const first = mergeText(emptyPlan(), text, [put(1, 'A')], new Set([1])).plan;
    const mine = { ...first, title: '我的', note: '我的備註', startDate: '2027-02-01' };
    const r = mergeText(mine, text, [put(1, 'A2'), put(2, 'B')], new Set([2]));
    expect(r.plan).toMatchObject({ title: '我的', startDate: '2027-02-01', note: '我的備註\n\n帶現金' });
    expect(r.plan.stops.map((s) => s.name)).toEqual(['A', 'B']);
    expect(r.plan.stops[0].id).toBe(first.stops[0].id);
    expect(r.plan.todos).toHaveLength(1);
  });
  it('一天超過 10 站：放不下的寫進備註；備註也滿了就說出來', () => {
    const many = Array.from({ length: 12 }, (_, i) => put(1, `第${i + 1}站`));
    const r = mergeText(emptyPlan(), text, many, new Set([1]));
    expect(r).toMatchObject({ added: 10, noted: 2 });
    expect(r.plan.dayNotes?.[0]).toContain('第12站');
    const full = mergeText({ ...emptyPlan(), dayNotes: ['字'.repeat(299)] }, text, [put(1, '午餐', { at: null })], new Set([1]));
    expect(full.lost).toEqual(['午餐']);
    expect(full.plan.dayNotes?.[0]).toHaveLength(299);
  });
});
