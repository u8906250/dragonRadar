import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPost } from '../src/events';
import { bioNameInsteadOfPlainName, nameInsteadOfHandle, profileOfPostText, storeNameOf } from '../src/sources/profile';
import { profilePostText } from '../src/reports';
import { taipaiSpec } from '../src/taipai';
import { BOOKS_SPEC } from '../src/books';

describe('帳號名稱只是英文名字時用簡介第一行的店名（2026-12-09）', () => {
  const namo = { username: 'saladshop', name: 'Amy', bio: '青葉輕食沙拉\n台中市西屯區某某街23號' };
  it('uses the first bio line when the display name is only a person name', () => {
    expect(bioNameInsteadOfPlainName('Amy', [namo])).toBe('青葉輕食沙拉');
    expect(bioNameInsteadOfPlainName('阿明', [{ ...namo, name: '阿明 🌿' }])).toBe('青葉輕食沙拉');
  });
  it('keeps the title otherwise', () => {
    // 判讀的店名不是帳號名稱、或本身就像店名
    expect(bioNameInsteadOfPlainName('青葉沙拉', [namo])).toBeNull();
    expect(bioNameInsteadOfPlainName('Amy Cafe', [{ ...namo, name: 'Amy Cafe' }])).toBeNull();
    // 簡介第一行是一串介紹、地址、太短、看不出是店
    expect(bioNameInsteadOfPlainName('Amy', [{ ...namo, bio: '咖啡 | 甜點 | 刨冰\n大稻埕' }])).toBeNull();
    expect(bioNameInsteadOfPlainName('Amy', [{ ...namo, bio: '台中市西屯區某某街23號' }])).toBeNull();
    expect(bioNameInsteadOfPlainName('Amy', [{ ...namo, bio: '喜歡旅行和拍照\n台中' }])).toBeNull();
    expect(bioNameInsteadOfPlainName('Amy', [{ ...namo, bio: null }])).toBeNull();
  });
});

describe('店名用帳號的名稱，不用 @ 帳號（2026-12-01）', () => {
  const chill = { username: 'chillman.coffee', name: 'Chillman Coffee ☕️｜板橋甜點', bio: null };
  it('cleans a display name into a store name', () => {
    expect(storeNameOf('Chillman Coffee ☕️｜板橋甜點')).toBe('Chillman Coffee');
    expect(storeNameOf('希望麵包工廠 🍞 | 觀音')).toBe('希望麵包工廠');
    expect(storeNameOf('🍞')).toBeNull();
  });
  it('swaps a handle for the account name when the name looks like a store', () => {
    expect(nameInsteadOfHandle('chillman.coffee', [chill])).toBe('Chillman Coffee');
    expect(nameInsteadOfHandle('@Chillman.Coffee', [chill])).toBe('Chillman Coffee');
    expect(nameInsteadOfHandle('hope.bread.factory', [{ username: 'hope.bread.factory', name: '希望麵包工廠', bio: null }])).toBe('希望麵包工廠');
    // 名稱跟帳號的英文一樣（沒有店、咖啡這些字也換）
    expect(nameInsteadOfHandle('mengyen_dessert', [{ username: 'mengyen_dessert', name: 'Mengyen Dessert', bio: null }])).toBe('Mengyen Dessert');
  });
  it('keeps the title when it is already a name, or the account name is only a person', () => {
    // 判讀已經用了中文店名
    expect(nameInsteadOfHandle('冷人咖啡', [chill])).toBeNull();
    // 名稱只是人名
    expect(nameInsteadOfHandle('abc.studio', [{ username: 'abc.studio', name: '王小明', bio: null }])).toBeNull();
    // 帳號沒有另外取名稱、或不是這個帳號
    expect(nameInsteadOfHandle('chillman.coffee', [{ username: 'chillman.coffee', name: null, bio: '板橋甜點' }])).toBeNull();
    expect(nameInsteadOfHandle('other.cafe', [chill])).toBeNull();
  });
  it('reads the name back from a profile report', () => {
    const text = profilePostText({ username: 'hope.bread.factory', name: '希望麵包工廠', bio: '觀音區福新路646號' });
    expect(profileOfPostText('hope.bread.factory', text).name).toBe('希望麵包工廠');
    // 沒有另外取名稱：名稱那一行寫的是帳號
    expect(profileOfPostText('hope.bread.factory', profilePostText({ username: 'hope.bread.factory', name: null, bio: 'x' })).name).toBeNull();
  });
  it('tells the judge to prefer the account name', () => {
    const spec = taipaiSpec({ adopted: [], rejected: [] });
    expect(spec.system).toContain('先用那個帳號的「名稱」');
    expect(spec.system).not.toContain('簡介沒有店名就用帳號名稱');
    expect(BOOKS_SPEC.system).toContain('先用那個帳號的「名稱」');
  });
  describe('個人頁判讀還是用了帳號', () => {
    afterEach(() => vi.unstubAllGlobals());
    it('改用名稱', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL | Request) => {
          const url = String(input instanceof Request ? input.url : input);
          if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.08, 25.03] }, properties: { type: 'house', street: '福新路', housenumber: '646', city: '桃園市', district: '觀音區' } }] });
          if (url.includes('nominatim')) return Response.json([]);
          return Response.json({ elements: [] });
        }),
      );
      const run = vi.fn(async () => ({ response: { is_event: true, reason: null, tags: ['麵包'], events: [{ name: 'hope.bread.factory', type: 'dessert', hours: null, place_text: '觀音區福新路646號', place_query: '桃園市觀音區福新路646號', confidence: 0.9 }] } }));
      const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
      const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
      const text = profilePostText({ username: 'hope.bread.factory', name: '希望麵包工廠 🍞', bio: '歐包、法棍｜觀音區福新路646號' });
      const post = { id: 'prof-hope-bread-factory.food', module: 'food', text, posted_at: 1_800_000_000, source: 'profile', username: 'hope.bread.factory', supplement: null } as never;
      const r = await planPost(env, post, 1_800_000_100);
      expect(r.items[0].plan).toMatchObject({ kind: 'store', title: '希望麵包工廠' });
    }, 60_000);
  });
});
