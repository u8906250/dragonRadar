import { describe, expect, it, vi } from 'vitest';
import { onRequestGet } from '../functions/p/[id]';
import { AIRPORT_ALIASES, CM_ALIASES, fold, localMatches } from '../src/find';
import { TW_POIS } from '../src/pois-tw';
import { CHIANG_MAI_POIS } from '../src/pois-chiangmai';
import { dateOfDay, dayMark, mergeDayNotes, moveStop, type PlanStop, setDays, sorted, todayOf, toDay, typeOfKind } from '../src/plans';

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
