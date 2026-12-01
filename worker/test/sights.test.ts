import { describe, expect, it } from 'vitest';
import { reportModules } from '../src/reports';
import { SIGHT_TYPES, SIGHTS_SPEC, normalizeSights } from '../src/sights';
import { moduleSpec } from '../src/events';
import { isStoreModule, MODULE_IDS } from '../src/modules';
import { isStoreTypeOf, storeTypeName } from '../src/stores';
import { STORE_TYPES } from '../src/taipai';
import { BOOK_TYPES } from '../src/books';
import { FOOD_SHOP_TYPES } from '../src/food';
import { parseEmbedHtml, postImages } from '../src/sources/link';
import { purgeSightPhotos, sightPhoto } from '../src/sightPhotos';

describe('景點雷達的判讀（2026-12-02）', () => {
  it('reads each sight with its type and opening hours', () => {
    const r = normalizeSights({
      is_event: true,
      reason: null,
      tags: ['步道', '夕陽'],
      events: [
        { name: '象山步道', type: 'nature', hours: '全天開放', place_text: '信義區', place_query: '象山步道 信義區', confidence: 0.9 },
        { name: '十三行博物館', type: 'MUSEUM', hours: '週二至週日 09:30–17:00，週一休館', place_text: null, place_query: null, confidence: 0.8 },
        { name: '', type: 'park', hours: null, place_text: null, place_query: null, confidence: 0.9 },
      ],
    });
    expect(r?.events).toHaveLength(2);
    expect(r?.events[0]).toMatchObject({ kind: 'store', title: '象山步道', place_query: '象山步道 信義區', start_at: null, spot: false });
    expect(r?.events[0].extra).toMatchObject({ type: 'nature', hours: '全天開放' });
    // 只有名稱：拿名稱去查；類型大小寫不分；沒有帳號簡介
    expect(r?.events[1]).toMatchObject({ title: '十三行博物館', place_query: '十三行博物館', extra: { type: 'museum' } });
    expect((r?.events[1].extra?.open as unknown[]).length).toBe(6);
    expect(r?.events[1].extra).not.toHaveProperty('from_profile');
    expect(r?.tags).toEqual(['步道', '夕陽']);
  });
  it('keeps the reason when it is not a sight, and only takes sight types', () => {
    expect(normalizeSights({ is_event: false, reason: '是餐廳', tags: [], events: [{ name: 'x', type: 'nature', hours: null, place_text: 'y', place_query: null, confidence: 0.9 }] })).toMatchObject({ is_event: false, reason: '是餐廳', events: [] });
    expect(normalizeSights({ is_event: true, reason: null, tags: [], events: [{ name: 'x', type: 'cafe', hours: null, place_text: 'y', place_query: null, confidence: 0.9 }] })?.events[0].extra).toMatchObject({ type: 'other' });
  });
  it('has its own type keys (other is shared) and is a store radar that takes reports', () => {
    for (const types of [STORE_TYPES, BOOK_TYPES, FOOD_SHOP_TYPES]) expect(Object.keys(SIGHT_TYPES).filter((k) => k !== 'other' && k in types)).toEqual([]);
    expect(storeTypeName('temple')).toBe('廟宇');
    expect(isStoreTypeOf('sights', 'rail')).toBe(true);
    expect(isStoreTypeOf('sights', 'cafe')).toBe(false);
    expect(isStoreTypeOf('taipai', 'rail')).toBe(false);
    expect(MODULE_IDS).toContain('sights');
    expect(isStoreModule('sights')).toBe(true);
    expect(reportModules('true')).toContain('sights');
    expect(moduleSpec('sights')).toBe(SIGHTS_SPEC);
  });
  it('turns away restaurants, lodging and events', () => {
    expect(SIGHTS_SPEC.system).toContain('餐廳、小吃、咖啡廳、酒吧、商店（請到美食雷達、台派雷達）、民宿飯店等住宿');
    expect(SIGHTS_SPEC.system).toContain('遊記、一日遊、推薦清單提到好幾個景點：每個景點各列一筆');
    expect(JSON.stringify(SIGHTS_SPEC.schema)).toContain('"rail"');
  });
});

describe('景點的照片', () => {
  const avatar = 'https://scontent-tpe1-1.cdninstagram.com/v/t51.2885-19/1_n.jpg?stp=x&amp;oh=1';
  const photo = 'https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-15/2_n.jpg?stp=y&amp;oh=2';
  const html =
    `<div class="OuterContainer OuterContainerFull"><div class="HeaderContainer"><img src="${avatar}"><a class="HeaderLink"><span>hiker</span></a></div>` +
    `<span class="BodyTextContainer"><span>象山步道看夕陽</span></span><div class="SoloMediaContainer"><img alt="" src="${photo}"><img src="https://evil.example.com/x.jpg"></div></div>`;
  it('reads the post images, not the avatar or other hosts', () => {
    expect(postImages(html)).toEqual(['https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-15/2_n.jpg?stp=y&oh=2']);
    expect(parseEmbedHtml(html)).toMatchObject({ status: 'ok', text: '象山步道看夕陽', images: ['https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-15/2_n.jpg?stp=y&oh=2'] });
    // 沒有圖的照舊（不多一個 images）
    expect(parseEmbedHtml(html.replace(/<div class="SoloMediaContainer">.*?<\/div>/, ''))).not.toHaveProperty('images');
  });
  it('serves stored photos and 404s the rest', async () => {
    const store = new Map<string, Uint8Array>([['sight/link-ABC.sights', new Uint8Array([1, 2, 3])]]);
    const bucket = {
      get: async (k: string) => (store.has(k) ? { body: store.get(k), httpMetadata: { contentType: 'image/jpeg' } } : null),
      list: async () => ({ objects: [...store.keys()].map((key) => ({ key })) }),
      delete: async (keys: string[]) => keys.forEach((k) => store.delete(k)),
    };
    const env = (live: string[]) => {
      const stmt = { bind: () => stmt, all: async () => ({ results: live.map((post_id) => ({ post_id })) }) };
      return { BOTTLE_PHOTOS: bucket, DB: { prepare: () => stmt } } as never;
    };
    const ok = await sightPhoto(env([]), 'link-ABC.sights');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/jpeg');
    expect((await sightPhoto(env([]), 'link-NOPE.sights')).status).toBe(404);
    expect((await sightPhoto(env([]), '../x')).status).toBe(404);
    // 景點還在雷達上不清；都不在了才清
    expect(await purgeSightPhotos(env(['link-ABC.sights']))).toBe(0);
    expect(await purgeSightPhotos(env([]))).toBe(1);
    expect(store.size).toBe(0);
  });
});
