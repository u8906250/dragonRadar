import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPost } from '../src/events';
import type { ExtractedEvent } from '../src/extract';
import { editItemsOf } from '../src/reports';
import { dropSelfStorePlace, normalizeTaipai, TAIPAI_SPEC } from '../src/taipai';

/** 2026-12-23 使用者說活動雷達的兩條地點規則台派雷達也要：只寫「本店」的當成沒寫地點、沒寫地點時用貼文的地點標記 */
const storeOf = (o: Record<string, unknown>): ExtractedEvent =>
  normalizeTaipai({ is_event: true, taipai: true, reason: null, tags: [], events: [{ name: null, type: 'cafe', hours: null, place_text: null, place_query: null, from_profile: [], confidence: 0.8, ...o }] })!.events[0];
const after = (o: Record<string, unknown>): [boolean, string, string | null, string | null] => {
  const ex = storeOf(o);
  return [dropSelfStorePlace(ex), ex.title, ex.place_text, ex.place_query];
};

describe('dropSelfStorePlace', () => {
  it('looks up the store name instead of 本店', () => {
    expect(after({ name: '慢工咖啡', place_text: '本店' })).toEqual([true, '慢工咖啡', '慢工咖啡', '慢工咖啡']);
    expect(after({ name: '慢工咖啡', place_text: '店裡', place_query: '台北市' })).toEqual([true, '慢工咖啡', '慢工咖啡', '台北市 慢工咖啡']);
    expect(after({ name: '慢工咖啡', place_text: '本店', place_query: '台北市大安區 本店' })).toEqual([true, '慢工咖啡', '慢工咖啡', '台北市大安區 慢工咖啡']);
    // AI 只在查詢填「本店」
    expect(after({ name: '慢工咖啡', place_query: '台北市 本店' })).toEqual([true, '慢工咖啡', '慢工咖啡', '台北市 慢工咖啡']);
  });
  it('leaves the place empty when there is no store name either', () => {
    expect(after({ place_text: '本店', place_query: '台北市' })).toEqual([true, '', null, null]);
    expect(after({ name: '本店' })).toEqual([true, '', null, null]);
  });
  it('keeps real places', () => {
    expect(after({ name: '慢工咖啡', place_text: '本店', place_query: '台北市大安區師大路 100 號' })).toEqual([false, '慢工咖啡', '本店', '台北市大安區師大路 100 號']);
    expect(after({ name: '青雲 Misty', place_text: '青雲 Misty 本店', place_query: '青雲 Misty 本店' })[0]).toBe(false);
    expect(after({ name: '慢工咖啡' })).toEqual([false, '慢工咖啡', '慢工咖啡', '慢工咖啡']);
    expect(after({ name: '慢工咖啡', place_text: '台北市', place_query: '台北市' })[0]).toBe(false);
    // 原文有寫地點、只有查詢填錯：用原文的
    expect(after({ name: '慢工咖啡', place_text: '師大路 100 號', place_query: '台北市 本店' })).toEqual([true, '慢工咖啡', '師大路 100 號', '台北市 師大路 100 號']);
  });
});

describe('不知道店名', () => {
  const list = (events: Array<Record<string, unknown>>) =>
    normalizeTaipai({ is_event: true, taipai: true, reason: null, tags: [], events: events.map((e) => ({ type: 'cafe', hours: '11:00-20:00', place_text: null, place_query: null, from_profile: [], confidence: 0.8, ...e })) })!.events;
  it('does not treat a generic word as the store name', () => {
    for (const name of ['未知', '台派咖啡店', '這家店', null]) expect(list([{ name }])).toMatchObject([{ title: '', place_text: null, place_query: null, extra: { no_name: true, hours: '11:00-20:00' } }]);
    // 地點標記照樣拿去查
    expect(list([{ name: '未知', place_text: '浮光書店' }])).toMatchObject([{ title: '浮光書店', place_text: '浮光書店' }]);
    // 真的店名不動
    for (const name of ['台派咖啡', '我們的咖啡店 Ours', '無名子', '好小店']) expect(list([{ name }])[0].title).toBe(name);
  });
  it('drops a nameless store only from a list of several', () => {
    expect(list([{ name: null }, { name: '慢工咖啡' }]).map((e) => e.title)).toEqual(['慢工咖啡']);
  });
});

describe('台派雷達的地點規則', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('tells the AI about 本店 and the location tag', () => {
    expect(TAIPAI_SPEC.system).toContain('只寫「本店」「店裡」「門市」「現場」這種不算地點');
    expect(TAIPAI_SPEC.system).toContain('「📍 貼文的地點標記：XX」');
  });
  it('never asks the map for 本店, and opens the form with what was read', async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = decodeURIComponent(String(input instanceof Request ? input.url : input));
        asked.push(url);
        // 什麼都查得到（查「本店」會對到不相干的店）；帳號頁讀不到
        if (url.includes('nominatim')) return Response.json([{ lat: '25.06', lon: '121.53', display_name: '本店, 中山區, 臺北市, 臺灣', class: 'amenity', type: 'cafe', importance: 0.3, address: { city: '臺北市' } }]);
        return url.includes('threads.com') ? new Response('', { status: 404 }) : Response.json({ features: [], elements: [] });
      }),
    );
    const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
    const store = { name: null, type: 'cafe', hours: '11:00-20:00', place_text: '本店', place_query: '台北市', from_profile: [], confidence: 0.8 };
    const run = vi.fn(async () => ({ response: { is_event: true, taipai: true, reason: null, tags: [], events: [store] } }));
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const post = { id: 'link-self', module: 'taipai', text: '台派咖啡，本店 11:00-20:00，歡迎來坐', posted_at: 1_800_000_000, source: 'link', username: 'someone', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(r.items.map((it) => [it.plan, it.reason])).toEqual([[null, 'no_place']]);
    expect(asked.some((u) => u.includes('nominatim') || u.includes('photon'))).toBe(false);
    // 沒寫地點：去讀了發文帳號的簡介
    expect(asked.some((u) => u.includes('threads.com/@someone'))).toBe(true);
    // 補充資料的表單：營業時間先填好，店名、地點空著
    expect(editItemsOf(r.items, 'taipai')).toMatchObject([{ title: '', place: '', hours: '11:00-20:00', storeType: 'cafe' }]);
  }, 30_000);
});
