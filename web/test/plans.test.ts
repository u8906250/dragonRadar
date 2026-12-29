import { describe, expect, it, vi } from 'vitest';
import { onRequestGet } from '../functions/p/[id]';
import { AIRPORT_ALIASES, CM_ALIASES, fold, localMatches } from '../src/find';
import { TW_POIS } from '../src/pois-tw';
import { CHIANG_MAI_POIS } from '../src/pois-chiangmai';
import { addStop, dateOfDay, dayMark, dayTapped, draftWorth, dueText, emptyPlan, giftWithPost, hotelsIn, mergeDayNotes, moveStop, placeMapUrl, type PlanStop, setDays, setHotel, sorted, splitLinks, threadsLink, todayOf, toDay, typeOfKind } from '../src/plans';

/** 自己排的規劃（2026-12-23）：排順序、換天、直線距離、今天是第幾天、連結的預覽 */
const s = (id: string, day: number, lat = 18.7885, lng = 98.9822): PlanStop => ({ id, day, name: id, type: 'other', lat, lng, place: '', time: null, stay: null, what: null, note: null, by: null, photos: [] });
const ids = (l: PlanStop[]): string => l.map((x) => `${x.day}${x.id}`).join(' ');
const base = [s('a', 1), s('b', 1), s('c', 2), s('d', 3)];

it('以前存的草稿沒有後來加的欄位：打開時補上', () => {
  const { by: _by, photos: _photos, stay: _stay, ...old } = s('a', 1);
  expect(sorted([old as PlanStop])).toEqual([s('a', 1)]);
});

describe('排順序', () => {
  it('同一天裡往上、往下移一格', () => {
    expect(ids(moveStop(base, 'b', -1, 3))).toBe('1b 1a 2c 3d');
    expect(ids(moveStop(base, 'a', 1, 3))).toBe('1b 1a 2c 3d');
  });
  it('移到那天的頭尾再移，換到前一天的最後、後一天的最前面；最前、最後不動', () => {
    expect(ids(moveStop(base, 'b', 1, 3))).toBe('1a 2b 2c 3d');
    expect(ids(moveStop(base, 'c', -1, 3))).toBe('1a 1b 1c 3d');
    expect(moveStop(base, 'a', -1, 3)).toBe(base);
    expect(moveStop(base, 'd', 1, 3)).toBe(base);
  });
  it('那天滿 10 站就換不過去', () => {
    const full = [...Array.from({ length: 10 }, (_, i) => s(`x${i}`, 1)), s('y', 2)];
    expect(moveStop(full, 'y', -1, 2)).toBe(full);
  });
  it('換到別天接在最後；天數改少時後面的併到最後一天，超過就不能改', () => {
    expect(ids(toDay(base, 'a', 2))).toBe('1b 2c 2a 3d');
    expect(ids(sorted(setDays(base, 2)!))).toBe('1a 1b 2c 2d');
    // 每天的備註跟著併，不會不見；太長跟站一樣不能改
    expect(mergeDayNotes(['a', null, 'c', 'd'], 2)).toEqual(['a', 'c\nd']);
    expect(mergeDayNotes(['a', null], 1)).toEqual(['a']);
    expect(mergeDayNotes(undefined, 3)).toEqual([]);
    expect(mergeDayNotes(['字'.repeat(200), '字'.repeat(200)], 1)).toBeNull();
    expect(setDays([...Array.from({ length: 6 }, (_, i) => s(`x${i}`, 1)), ...Array.from({ length: 6 }, (_, i) => s(`y${i}`, 2))], 1)).toBeNull();
  });
});

describe('距離、日期、類型', () => {
  it('今天是第幾天：照裝置的日期，跨年也算得對', () => {
    const p = { startDate: '2026-12-31', days: 3 };
    expect(todayOf(p, new Date(2026, 11, 30, 23))).toBeNull();
    expect(todayOf(p, new Date(2026, 11, 31, 0, 5))).toBe(1);
    expect(todayOf(p, new Date(2027, 0, 2, 23, 50))).toBe(3);
    expect(todayOf(p, new Date(2027, 0, 3))).toBeNull();
    expect(todayOf({ startDate: null, days: 3 }, new Date())).toBeNull();
    expect(dateOfDay('2026-12-31', 2)).toBe('1/1（週五）');
    expect(dateOfDay(null, 2)).toBe('');
  });
  it('編號：好幾天的寫第幾天第幾站', () => {
    expect(dayMark(2, 1, 3)).toBe('2-1');
    expect(dayMark(1, 4, 1)).toBe('4');
  });
  it('照搜尋結果猜類型', () => {
    expect(typeOfKind('寺廟')).toBe('temple');
    expect(typeOfKind('咖啡店')).toBe('cafe');
    expect(typeOfKind('市場', '塔佩門週日夜市')).toBe('street');
    expect(typeOfKind('景點')).toBe('other');
    // 飯店（2026-12-23 使用者說類型沒有飯店選項）
    expect(typeOfKind('旅館', 'Night Bazaar Inn')).toBe('hotel');
    expect(typeOfKind('民宿')).toBe('hotel');
    expect(typeOfKind('', '清邁香格里拉大酒店')).toBe('hotel');
    expect(typeOfKind('路', '飯店路')).toBe('other');
  });
});

describe('規劃的連結 /p/代碼', () => {
  const ID = 'Abcdefgh12345678';
  const get = (id: string): Promise<Response> => onRequestGet({ params: { id }, request: new Request(`https://current.taipeiopen.com/p/${id}`), env: {} });
  it('預覽寫名稱、幾天幾站，不寫出發日期；不收錄、不快取', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ title: '清邁<b>三天</b>', days: 3, startDate: '2027-01-15', stops: [{ name: '帕辛寺' }, { name: '雙龍寺' }] })));
    const r = await get(ID);
    const html = await r.text();
    expect(html).toContain('清邁&lt;b&gt;三天');
    expect(html).toContain('3 天・2 站：帕辛寺、雙龍寺');
    expect(html).toContain(`/?module=sights&plan=${ID}`);
    expect(html).toContain('noindex');
    expect(html).not.toContain('2027');
    expect(r.headers.get('cache-control')).toBe('no-store');
    vi.unstubAllGlobals();
  });
  it('刪掉了、代碼不對', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    expect(await (await get(ID)).text()).toContain('找不到這個規劃');
    expect((await get('../x')).headers.get('location')).toBe('https://current.taipeiopen.com/?module=sights');
    vi.unstubAllGlobals();
  });
});

describe('機場（2026-12-23 使用者說機場也要標）', () => {
  it('台灣的機場都有地標，正式名稱、代碼、別的說法都找得到，選了就是機場類型', () => {
    const names = TW_POIS.filter((p) => p[3] === 'airport').map((p) => p[0]);
    expect(names).toHaveLength(17);
    for (const n of Object.keys(AIRPORT_ALIASES)) expect(names, n).toContain(n);
    const pois = [...TW_POIS, ...CHIANG_MAI_POIS];
    const find = (q: string) => localMatches(q, { counties: [], towns: [], pois }, { lat: 25.03, lng: 121.56 })[0];
    expect(find('桃園國際機場')).toMatchObject({ name: '桃園機場', kind: '機場' });
    expect(find('台中機場').name).toBe('臺中機場');
    expect(find('小港機場').name).toBe('高雄機場');
    expect(find('TPE').name).toBe('桃園機場');
    expect(find('CNX')).toMatchObject({ name: '清邁機場', kind: '機場' });
    expect(typeOfKind(find('松山機場').kind)).toBe('airport');
  });
});

describe('清邁地標的其他說法', () => {
  it('每個別名都對得到真的地標；打別的譯名、英文找得到', () => {
    const names = new Set(CHIANG_MAI_POIS.map((p) => p[0]));
    for (const n of Object.keys(CM_ALIASES)) expect(names.has(n), n).toBe(true);
    const find = (q: string): string => localMatches(q, { counties: [], towns: [], pois: CHIANG_MAI_POIS }, { lat: 18.7885, lng: 98.985 })[0]?.name;
    expect(find('帕辛寺')).toBe('帕邢寺');
    expect(find('雙龍寺')).toBe('素帖寺（雙龍寺）');
    expect(find('wat phra singh')).toBe('帕邢寺');
    expect(find('Sunday walking')).toBe('週日夜市');
    expect(fold('Night Bazaar')).toBe('nightbazaar');
  });
});

describe('設定住宿（2026-12-24）：每天從飯店出發、回飯店', () => {
  const A = { name: 'A 飯店', place: '泰國 清邁', lat: 18.79, lng: 98.98 };
  const B = { name: 'B 飯店', place: '泰國 清邁', lat: 18.7, lng: 98.9 };
  const ho = (id: string, day: number, h = A, what: string | null = null): PlanStop => ({ ...s(id, day), type: 'hotel', name: h.name, lat: h.lat, lng: h.lng, what });
  const show = (stops: PlanStop[]): string => [1, 2, 3].map((d) => stops.filter((x) => x.day === d).map((x) => (x.type === 'hotel' ? x.name[0] : x.id)).join(' ')).join(' | ');
  it('每天頭尾加上；第一天早上、最後一天晚上不加；再按一次不會重複', () => {
    const r = setHotel([s('a1', 1), s('a2', 1), s('b1', 2), s('c1', 3)], A, 1, 2, 3);
    expect(show(r.stops)).toBe('a1 a2 A | A b1 A | A c1');
    expect(r.stops.filter((s) => s.type === 'hotel').map((s) => s.what)).toEqual(['回飯店', '從飯店出發', '回飯店', '從飯店出發']);
    const again = setHotel(r.stops, A, 1, 2, 3);
    expect(again.changed).toBe(0);
    expect(again.stops).toEqual(r.stops);
  });
  it('已經自己加過的不動：入住、晚上回來', () => {
    const mine = [s('a1', 1), ho('h1', 1, A, 'check in'), s('a2', 1), ho('h2', 1, A, '走路回飯店')];
    expect(show(setHotel(mine, A, 1, 2, 3).stops)).toBe('a1 A a2 A | A A | A');
    // 第一天到了就入住、還沒排別的：那一站就是
    expect(show(setHotel([s('a1', 1), ho('h1', 1)], A, 1, 1, 2).stops)).toBe('a1 A | A | ');
  });
  it('中途換飯店：後面幾晚換成另一間，前面的、早上從舊的出發都留著，時間也留著', () => {
    const one = setHotel([s('a1', 1), ho('h1', 1), s('a2', 1), s('b1', 2), s('c1', 3)], A, 1, 2, 3).stops.map((x) => (x.type === 'hotel' ? { ...x, time: '08:00' } : x));
    const r = setHotel(one, B, 2, 2, 3);
    expect(show(r.stops)).toBe('a1 A a2 A | A b1 B | B c1');
    expect(r.stops.every((s) => s.type !== 'hotel' || s.time === '08:00')).toBe(true);
    expect(show(setHotel(one, B, 1, 2, 3).stops)).toBe('a1 B a2 B | B b1 B | B c1');
  });
  it('那天滿 10 站：說是哪一天', () => {
    const many = Array.from({ length: 10 }, (_, i) => s(`x${i}`, 2));
    const r = setHotel([s('a1', 1), ...many], A, 1, 2, 3);
    expect(r.full).toEqual([2]);
    expect(show(r.stops).split(' | ')[2]).toBe('A');
  });
  it('之後加的站放在「回飯店」前面；剛入住的那一站後面照樣接著加', () => {
    const r = setHotel([s('a1', 1), s('b1', 2)], A, 1, 2, 3).stops;
    expect(show(addStop(r, s('b2', 2)))).toBe('a1 A | A b1 b2 A | A');
    expect(show(addStop([s('a1', 1), ho('h1', 1, A, 'check in')], s('a2', 1)))).toBe('a1 A a2 |  | ');
    expect(hotelsIn([...r, ho('h9', 3, B)]).map((h) => h.name)).toEqual(['A 飯店', 'B 飯店']);
  });
});

it('待辦的日期：今天、過了的標出來', () => {
  const now = new Date(2026, 11, 31, 9);
  expect(dueText('2026-12-31', now)).toEqual({ text: '12/31（週四）・今天', late: true });
  expect(dueText('2027-01-05', now)).toEqual({ text: '1/5（週二）', late: false });
  expect(dueText('2026-12-30', now)).toEqual({ text: '12/30（週三）・過了', late: true });
  expect(dueText(null, now).text).toBe('');
});

it('在地圖上點路線切到哪一天：近的優先，疊在一起再點一次換下一天', () => {
  expect(dayTapped([], 0)).toBe(null);
  expect(dayTapped([3], 0)).toBe(3);
  expect(dayTapped([4, 1], 2)).toBe(4);
  // 正在看的那天：沒有別天就不動
  expect(dayTapped([2], 2)).toBe(null);
  expect(dayTapped([1, 5, 4], 1)).toBe(4);
  expect(dayTapped([1, 5, 4], 4)).toBe(5);
  expect(dayTapped([1, 5, 4], 5)).toBe(1);
});

describe('伴手禮清單', () => {
  it('備註裡的連結變成按鈕，其他字留著', () => {
    expect(splitLinks('65 泰銖 https://www.threads.com/@a/post/b?x=1 綠色盒子')).toEqual({ text: '65 泰銖 綠色盒子', links: [{ url: 'https://www.threads.com/@a/post/b?x=1', label: '看貼文' }] });
    expect(splitLinks('（https://www.bigc.co.th/product/1）').links[0]).toEqual({ url: 'https://www.bigc.co.th/product/1', label: '看連結' });
    expect(splitLinks('javascript:alert(1)')).toEqual({ text: 'javascript:alert(1)', links: [] });
  });
  it('認得 Threads 貼文連結（分享的短網址、完整的）；帳號頁、別的網站不算', () => {
    expect(threadsLink('好吃 https://www.threads.com/share/IJkKuKZug 謝謝')).toBe('https://www.threads.com/share/IJkKuKZug');
    expect(threadsLink('https://www.threads.net/@a.b_c/post/DhfCMhHDvn6?xmt=AQ&slof=1')).toBe('https://www.threads.net/@a.b_c/post/DhfCMhHDvn6?xmt=AQ&slof=1');
    expect(threadsLink('https://www.threads.com/@a.b_c')).toBeNull();
    expect(threadsLink('https://www.instagram.com/p/DhfCMhHDvn6')).toBeNull();
  });
  it('AI 讀貼文填的：只補空白的、自己寫的留著、連結在備註最後、不超過 200 字', () => {
    const L = 'https://www.threads.com/share/IJkKuKZug';
    const full = 'https://www.threads.com/@a/post/DhfCMhHDvn6';
    const g = { id: 'a', text: L, place: null, note: null, done: false };
    const item = { text: '芭樂糖', place: '7-11', note: '129 泰銖' };
    expect(giftWithPost(g, L)).toEqual({ ...g, text: '', note: L });
    expect(giftWithPost(giftWithPost(g, L), L, item, full)).toEqual({ ...g, text: '芭樂糖', place: '7-11', note: `129 泰銖 ${full}` });
    const own = { id: 'a', text: '糖果', place: '市場', note: `買三包。${L}`, done: true };
    expect(giftWithPost(own, L, { ...item, place: '市場' }, full)).toEqual({ ...own, note: `買三包。129 泰銖 ${full}` });
    // 自己寫的地方比貼文簡單：貼文寫的放進備註；一樣的不重複
    const air = { ...g, text: '米餅', place: '清邁機場', note: L };
    expect(giftWithPost(air, L, { text: '米餅', place: '清邁國際機場國內線一樓', note: null }, full).note).toBe(`貼文寫在清邁國際機場國內線一樓 ${full}`);
    expect(giftWithPost(air, L, { text: '米餅', place: '清邁機場', note: '一包 50 泰銖' }, full).note).toBe(`一包 50 泰銖 ${full}`);
    // 再按一次不會重複寫
    expect(giftWithPost(giftWithPost(own, L, item, full), full, item, full).note).toBe(`買三包。貼文寫在7-11，129 泰銖 ${full}`);
    const long = giftWithPost({ ...own, note: `${'字'.repeat(190)}${L}` }, L, item, full).note!;
    expect([[...long].length <= 200, long.endsWith(` ${full}`)]).toEqual([true, true]);
  });
  it('去哪買的地圖連結；只有寫了伴手禮的草稿也留著', () => {
    expect(placeMapUrl('Big C & Tops')).toBe('https://www.google.com/maps/search/?api=1&query=Big%20C%20%26%20Tops');
    expect(draftWorth({ ...emptyPlan(), gifts: [{ id: 'a', text: '芒果乾', place: null, note: null, done: false }] })).toBe(true);
    expect(draftWorth({ ...emptyPlan(), gifts: [{ id: 'a', text: ' ', place: null, note: null, done: false }] })).toBe(false);
  });
});
