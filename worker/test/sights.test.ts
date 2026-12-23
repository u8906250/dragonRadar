import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportModules } from '../src/reports';
import { SIGHT_TYPES, SIGHTS_SPEC, normalizeSights } from '../src/sights';
import { attachToPlan, followHint, isPlanStop, moduleSpec, planInfo, type PlanItem } from '../src/events';
import { sameAccount } from '../src/reports';
import type { Env } from '../src/env';
import { isStoreModule, MODULE_IDS } from '../src/modules';
import { isStoreTypeOf, storeTypeName } from '../src/stores';
import { STORE_TYPES } from '../src/taipai';
import { BOOK_TYPES } from '../src/books';
import { FOOD_SHOP_TYPES } from '../src/food';
import { parseEmbedHtml, postImages } from '../src/sources/link';
import { captureSightPhoto, imageSize, photoSized, purgeSightPhotos, removeSightPhoto, sightPhoto } from '../src/sightPhotos';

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
    expect(normalizeSights({ is_event: true, reason: null, tags: [], events: [{ name: 'x', type: 'book', hours: null, place_text: 'y', place_query: null, confidence: 0.9 }] })?.events[0].extra).toMatchObject({ type: 'other' });
  });
  it('飯店民宿、機場只給自己排的規劃、手動新增用，AI 判讀貼文不能選', () => {
    expect(isStoreTypeOf('sights', 'hotel')).toBe(true);
    expect(storeTypeName('hotel')).toBe('飯店民宿');
    const schema = JSON.stringify(SIGHTS_SPEC.schema);
    expect(schema).toContain('"rail"');
    expect(schema).not.toContain('"hotel"');
    expect(schema).not.toContain('"airport"');
    expect(storeTypeName('airport')).toBe('機場');
  });
  it('has its own type keys (other is shared) and is a store radar that takes reports', () => {
    // 景點規劃的餐廳、咖啡（2026-12-08）跟台派雷達共用 key，名稱一樣
    const shared = ['eat', 'cafe', 'other'];
    for (const types of [STORE_TYPES, BOOK_TYPES, FOOD_SHOP_TYPES]) {
      for (const k of Object.keys(SIGHT_TYPES).filter((x) => x in types)) {
        expect(shared).toContain(k);
        expect(types[k]).toBe(SIGHT_TYPES[k]);
      }
    }
    expect(storeTypeName('temple')).toBe('廟宇');
    expect(isStoreTypeOf('sights', 'rail')).toBe(true);
    expect(isStoreTypeOf('sights', 'cafe')).toBe(true);
    expect(isStoreTypeOf('sights', 'book')).toBe(false);
    expect(isStoreTypeOf('taipai', 'rail')).toBe(false);
    expect(MODULE_IDS).toContain('sights');
    expect(isStoreModule('sights')).toBe(true);
    expect(reportModules('true')).toContain('sights');
    expect(moduleSpec('sights')).toBe(SIGHTS_SPEC);
  });
  it('turns away restaurants, lodging and events', () => {
    expect(SIGHTS_SPEC.system).toContain('餐廳、小吃、咖啡廳、酒吧、商店（請到美食雷達、台派雷達）、民宿飯店等住宿');
    expect(SIGHTS_SPEC.system).toContain('不是照順序走的推薦清單提到好幾個景點：每個景點各列一筆');
    expect(JSON.stringify(SIGHTS_SPEC.schema)).toContain('"rail"');
  });
});

describe('景點規劃（2026-12-08）', () => {
  // 使用者給的參考：台南中西區散步紀錄，第一站杏源咖啡、第二站友愛牛肉湯、第三站蝸牛巷
  const walk = {
    is_event: true,
    reason: null,
    tags: ['散步', '咖啡'],
    plan_title: '台南中西區散步',
    events: [
      { name: '杏源咖啡', type: 'cafe', hours: null, place_text: '中西區府前路一段342巷2號', place_query: '台南市中西區府前路一段342巷2號', confidence: 0.9 },
      { name: '友愛牛肉湯', type: 'eat', hours: null, place_text: '中西區友愛街109號', place_query: '台南市中西區友愛街109號', confidence: 0.9 },
      { name: '', type: 'other', hours: null, place_text: null, place_query: null, confidence: 0.9 },
      { name: '蝸牛巷', type: 'street', hours: null, place_text: '蝸牛巷', place_query: '台南 蝸牛巷', confidence: 0.8 },
    ],
  };
  it('numbers every stop in order, cafes and restaurants included', () => {
    const r = normalizeSights(walk);
    expect(r?.is_event).toBe(true);
    expect(r?.events.map((e) => [e.title, e.extra?.type, e.extra?.plan])).toEqual([
      ['杏源咖啡', 'cafe', { title: '台南中西區散步', n: 1 }],
      ['友愛牛肉湯', 'eat', { title: '台南中西區散步', n: 2 }],
      // 沒名稱也沒地點的不列，後面的照樣接著編
      ['蝸牛巷', 'street', { title: '台南中西區散步', n: 3 }],
    ]);
  });
  it('needs two stops and a title to be a plan', () => {
    expect(normalizeSights({ ...walk, events: walk.events.slice(0, 1) })?.events[0].extra).not.toHaveProperty('plan');
    expect(normalizeSights({ ...walk, plan_title: null })?.events[0].extra).not.toHaveProperty('plan');
    expect(normalizeSights({ ...walk, plan_title: '一'.repeat(30) })?.events[0].extra?.plan).toMatchObject({ title: '一'.repeat(20) });
  });
  it('asks the model for the plan in walking order', () => {
    expect(SIGHTS_SPEC.system).toContain('plan_title');
    expect(SIGHTS_SPEC.system).toContain('規劃裡的每一站都要列、照走的順序，餐廳、小吃、咖啡、商店也算一站');
    expect(JSON.stringify(SIGHTS_SPEC.schema)).toContain('"plan_title"');
    expect(JSON.stringify(SIGHTS_SPEC.schema)).toContain('"eat"');
  });
  it('plan stops are not duplicates of other sights', () => {
    expect(isPlanStop(JSON.stringify({ type: 'cafe', plan: { title: '台南中西區散步', n: 1 } }))).toBe(true);
    expect(isPlanStop({ type: 'cafe', plan: { title: 'x', n: 2 } })).toBe(true);
    expect(isPlanStop(JSON.stringify({ type: 'cafe' }))).toBe(false);
    expect(isPlanStop(null)).toBe(false);
  });
});

describe('景點規劃的後續貼文（2026-12-08）', () => {
  const root = 'link-Dgo0a1WGAl8.sights';
  const stop = (post_id: string, n: number, of?: string, title = '台南中西區散步') => ({ post_id, extra: JSON.stringify({ type: 'cafe', plan: { title, n, ...(of ? { of } : {}) } }) });
  /** 假的 D1：events 照 SQL 的條件（第一則貼文、extra 裡的 of）回答 */
  function fakeEnv(rows: Array<{ post_id: string; extra: string }>, username = 'walker'): Env {
    const stmt = (q: string, args: unknown[] = []): D1PreparedStatement =>
      ({
        bind: (...a: unknown[]) => stmt(q, a),
        async all() {
          const like = String(args[1]).replace(/^%|%$/g, '');
          return { results: rows.filter((r) => r.post_id === args[0] || r.extra.includes(like)) };
        },
        async first() {
          if (q.startsWith('SELECT username FROM posts')) return { username };
          throw new Error(`unexpected first: ${q}`);
        },
      }) as unknown as D1PreparedStatement;
    return { DB: { prepare: (q: string) => stmt(q.trim()) } } as unknown as Env;
  }
  it('finds the plan, its last stop and every post in it', async () => {
    const env = fakeEnv([stop(root, 1), stop(root, 2), stop(root, 3), stop('link-B.sights', 4, root), stop('link-B.sights', 5, root), stop('link-C.sights', 1, 'link-other.sights', '別的規劃')]);
    expect(await planInfo(env, root)).toEqual({ root, title: '台南中西區散步', maxN: 5, username: 'walker', posts: [root, 'link-B.sights'] });
    // 後續貼文自己不算（重新判讀、確認時照其他站編號）
    expect(await planInfo(env, root, 'link-B.sights')).toMatchObject({ maxN: 3, posts: [root] });
    expect(await planInfo(fakeEnv([]), root)).toBeNull();
  });
  it('numbers the follow-up stops after the last one', () => {
    const item = (title: string, kind = 'store'): PlanItem => ({ group: 0, plan: { kind, title, extra: JSON.stringify({ type: 'eat', tags: ['散步'], plan: { title: 'AI 取的名稱', n: 1 } }) } }) as unknown as PlanItem;
    const out = attachToPlan([item('赤崁擔仔麵'), { group: 1, fail: { reason: 'no_place' } } as unknown as PlanItem, item('林百貨')], { root, title: '台南中西區散步', maxN: 3 });
    expect(out.map((it) => (it.plan ? JSON.parse(it.plan.extra!).plan : null))).toEqual([{ title: '台南中西區散步', n: 4, of: root }, null, { title: '台南中西區散步', n: 5, of: root }]);
    expect(JSON.parse(out[0].plan!.extra!)).toMatchObject({ type: 'eat', tags: ['散步'] });
    expect(isPlanStop(out[2].plan!.extra)).toBe(true);
  });
  it('tells the model which plan the post continues', () => {
    expect(followHint('台南中西區散步')).toContain('景點規劃「台南中西區散步」的後續貼文');
    expect(followHint('台南中西區散步')).toContain('咖啡、餐廳、小吃、商店也算一站');
  });
  it('only the same account can add a follow-up', () => {
    expect(sameAccount('Walker', 'walker')).toBe(true);
    expect(sameAccount('someone', 'walker')).toBe(false);
    expect(sameAccount(null, 'walker')).toBe(false);
    expect(sameAccount('walker', null)).toBe(false);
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
      get: async (k: string) => (store.has(k) ? { body: store.get(k), httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { w: '640', h: '480' } } : null),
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

/** 最小的 JPEG（APP0 + SOF0 + SOS，寬 w 高 h） */
const jpeg = (w: number, h: number): Uint8Array =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0, ...new Array(600).fill(0), 0xff, 0xd9]);

describe('景點的照片不要帳號的大頭貼（2026-12-02 使用者說的）', () => {
  afterEach(() => vi.unstubAllGlobals());
  const photo = 'https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-15/2_n.jpg?stp=dst-jpg_e35_s640x640_tt6&amp;oh=2';
  const threadsAvatar = 'https://scontent-tpe1-1.cdninstagram.com/v/t51.82787-19/9_n.jpg?stp=dst-jpg_s150x150_tt6&amp;oh=9';
  it('skips every kind of avatar in the embed page', () => {
    const html =
      `<div class="OuterContainer OuterContainerFull"><div class="HeaderContainer"><img class="AvatarImage" src="https://scontent.cdninstagram.com/v/t51.99999-15/a.jpg"><img src="${threadsAvatar}"><img src="https://scontent.cdninstagram.com/v/x/b.jpg?stp=dst-jpg_s150x150"><a class="HeaderLink"><span>jing_yu</span></a></div>` +
      `<span class="BodyTextContainer"><span>景美人權園區</span></span><div class="MediaContainer"><img alt="" src="${photo}"></div></div>`;
    expect(postImages(html)).toEqual([photo.replace('&amp;', '&')]);
    // 只有大頭貼：沒有圖
    expect(parseEmbedHtml(html.replace(/<div class="MediaContainer">.*?<\/div>/, ''))).not.toHaveProperty('images');
  });
  it('reads the image size of jpeg, png and webp', () => {
    expect(imageSize(jpeg(1080, 1350))).toEqual({ w: 1080, h: 1350 });
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 128, 0, 0, 1, 224]);
    expect(imageSize(png)).toEqual({ w: 640, h: 480 });
    const riff = (chunk: string, data: number[]): Uint8Array => new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...`WEBP${chunk}`].map((c) => c.charCodeAt(0)), [0, 0, 0, 0], data, new Array(20).fill(0)));
    expect(imageSize(riff('VP8X', [0, 0, 0, 0, 0x7f, 2, 0, 0xdf, 1, 0]))).toEqual({ w: 640, h: 480 });
    expect(imageSize(riff('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 128, 2, 224, 1]))).toEqual({ w: 640, h: 480 });
    // VP8L：(w-1) | (h-1) << 14
    const bits = 639 | (479 << 14);
    expect(imageSize(riff('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255]))).toEqual({ w: 640, h: 480 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(photoSized({ w: 150, h: 150 })).toBe(false);
    expect(photoSized({ w: 320, h: 320 })).toBe(false);
    expect(photoSized({ w: 1080, h: 150 })).toBe(false);
    expect(photoSized({ w: 640, h: 480 })).toBe(true);
    expect(photoSized(null)).toBe(false);
  });
  const fakeBucket = () => {
    const store = new Map<string, { bytes: Uint8Array; meta?: Record<string, string> }>();
    return {
      store,
      head: async (k: string) => (store.has(k) ? { customMetadata: store.get(k)?.meta ?? {} } : null),
      get: async (k: string, o2?: { onlyIf?: { etagDoesNotMatch?: string } }) => {
        const o = store.get(k);
        if (!o) return null;
        const etag = `e${o.bytes.byteLength}`;
        const head = { httpEtag: `"${etag}"`, httpMetadata: { contentType: 'image/jpeg' }, customMetadata: o.meta ?? {} };
        return o2?.onlyIf?.etagDoesNotMatch === etag ? head : { ...head, body: new Response(o.bytes).body };
      },
      put: async (k: string, bytes: Uint8Array, opts: { customMetadata?: Record<string, string> }) => void store.set(k, { bytes, meta: opts.customMetadata }),
      delete: async (k: string) => void store.delete(k),
    };
  };
  const embed = (imgs: string[]) =>
    `<div class="OuterContainer OuterContainerFull"><div class="HeaderContainer"><img src="${threadsAvatar}"><a class="HeaderLink"><span>hiker</span></a></div><span class="BodyTextContainer"><span>象山步道</span></span><div>${imgs.map((u) => `<img src="${u}">`).join('')}</div></div>`;
  const stubFetch = (html: string, sizes: Record<string, [number, number]>) =>
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('threads.com')) return new Response(html, { status: 200 });
      const hit = Object.entries(sizes).find(([k]) => url.includes(k));
      return hit ? new Response(jpeg(...hit[1]), { headers: { 'content-type': 'image/jpeg' } }) : new Response('no', { status: 404 });
    });
  const post = { id: 'link-ABC', permalink: 'https://www.threads.com/@hiker/post/DgaODNNHzXO' };
  it('stores the first big enough post image with its size', async () => {
    const b = fakeBucket();
    stubFetch(embed(['https://scontent.cdninstagram.com/v/t51.82787-15/small.jpg', 'https://scontent.cdninstagram.com/v/t51.82787-15/big.jpg']), { small: [120, 120], big: [1080, 1350] });
    expect(await captureSightPhoto({ BOTTLE_PHOTOS: b } as never, post)).toBe(true);
    expect(b.store.get('sight/link-ABC')?.meta).toEqual({ w: '1080', h: '1350' });
  });
  it('stores nothing when the post has no image (only the avatar)', async () => {
    const b = fakeBucket();
    stubFetch(embed([]), { '9_n': [150, 150] });
    expect(await captureSightPhoto({ BOTTLE_PHOTOS: b } as never, post)).toBe(false);
    expect(b.store.size).toBe(0);
  });
  it('drops an avatar stored by v1.930 and reads the post again', async () => {
    const b = fakeBucket();
    b.store.set('sight/link-ABC', { bytes: jpeg(150, 150) });
    b.store.set('sight/link-OLD', { bytes: jpeg(1080, 720) });
    const stmt = { bind: () => stmt, first: async () => post };
    const env = { BOTTLE_PHOTOS: b, DB: { prepare: () => stmt } } as never;
    stubFetch(embed(['https://scontent.cdninstagram.com/v/t51.82787-15/big.jpg']), { big: [1080, 1350] });
    const works: Array<Promise<unknown>> = [];
    expect((await sightPhoto(env, 'link-ABC', { later: (w) => works.push(w) })).status).toBe(404);
    await Promise.all(works);
    expect(b.store.get('sight/link-ABC')?.meta).toEqual({ w: '1080', h: '1350' });
    expect((await sightPhoto(env, 'link-ABC')).status).toBe(200);
    // 舊的但夠大：照樣給
    const old = await sightPhoto(env, 'link-OLD');
    expect(old.status).toBe(200);
    expect(imageSize(new Uint8Array(await old.arrayBuffer()))).toEqual({ w: 1080, h: 720 });
  });
});

describe('照片不對拿掉後（2026-12-02）', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('removed photos 404, are never read back, and the browser revalidates with ETag', async () => {
    const store = new Map<string, { bytes: Uint8Array; meta?: Record<string, string> }>();
    const bucket = {
      head: async (k: string) => (store.has(k) ? { customMetadata: store.get(k)?.meta ?? {} } : null),
      get: async (k: string, o2?: { onlyIf?: { etagDoesNotMatch?: string } }) => {
        const o = store.get(k);
        if (!o) return null;
        const etag = `e${o.bytes.byteLength}`;
        const head = { httpEtag: `"${etag}"`, httpMetadata: { contentType: 'image/jpeg' }, customMetadata: o.meta ?? {} };
        return o2?.onlyIf?.etagDoesNotMatch === etag ? head : { ...head, body: new Response(o.bytes).body };
      },
      put: async (k: string, bytes: Uint8Array, opts: { customMetadata?: Record<string, string> }) => void store.set(k, { bytes, meta: opts.customMetadata }),
      delete: async (k: string) => void store.delete(k),
    };
    const env = { BOTTLE_PHOTOS: bucket } as never;
    store.set('sight/link-AK', { bytes: jpeg(2040, 1536), meta: { w: '2040', h: '1536' } });
    const ok = await sightPhoto(env, 'link-AK');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('public, no-cache');
    const tag = ok.headers.get('etag');
    expect((await sightPhoto(env, 'link-AK', { ifNoneMatch: tag })).status).toBe(304);
    await removeSightPhoto(env, 'link-AK');
    expect((await sightPhoto(env, 'link-AK', { ifNoneMatch: tag })).status).toBe(404);
    expect((await sightPhoto(env, 'link-AK')).status).toBe(404);
    // 景點再放上雷達（重新判讀、重新確認）也不會再讀回來
    vi.stubGlobal('fetch', async () => {
      throw new Error('should not fetch');
    });
    expect(await captureSightPhoto(env, { id: 'link-AK', permalink: 'https://www.threads.com/@jing_yu_0718_/post/DgaODLYHyR0' })).toBe(false);
    expect(store.get('sight/link-AK')?.meta).toEqual({ removed: '1' });
  });
});
