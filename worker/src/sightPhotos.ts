/**
 * 景點雷達的照片（2026-12-02 使用者選「用回報貼文的第一張圖」）：景點放上雷達時（回報的人確認、管理者通過）再讀一次那則
 * Threads 貼文，把貼文的第一張圖存到我們的空間（R2 的 BOTTLE_PHOTOS，sight/貼文代碼），卡片從 /api/sight-photo/貼文代碼 拿；
 * Threads 的圖片網址有簽章、過幾天就失效，不能直接連。JPEG 的中繼資料（拍攝地點、相機）拿掉。
 * 貼文的景點都不在雷達上了（貼文刪了、下架、過期）每天清掉（purgeSightPhotos）。
 * 不要帳號的大頭貼（2026-12-02 使用者說的；v1.930 存到的都是 150×150 的大頭貼）：網址先過濾（postImages），抓下來再看寬高，
 * 太小的（短邊不到 200、長邊不到 400）不算；貼文沒有圖就不放照片
 */
import type { Env } from './env';
import { stripJpegMeta } from './bottles';
import { fetchThreadsPost, parseThreadsUrl } from './sources/link';

const PREFIX = 'sight/';
/** 圖太大不存（Threads 的圖多半幾百 KB） */
const MAX_BYTES = 4_000_000;
const TYPES = /^image\/(jpeg|png|webp)$/;
/** 貼文代碼（posts.id，例如 link-ABC123.sights） */
const POST_ID_RE = /^[A-Za-z0-9_.-]{4,80}$/;

export const sightPhotoKey = (postId: string): string => `${PREFIX}${postId}`;

/** 圖的寬高（JPEG、PNG、WebP 檔頭）；讀不出來是 null */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const tag = (at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));
  if (b.length >= 24 && tag(1, 3) === 'PNG') {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { w: v.getUint32(16), h: v.getUint32(20) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) {
        i += 2;
        continue;
      }
      // SOF（C0–CF，不含 C4 DHT、C8、CC DAC）：高、寬
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }
  if (b.length >= 30 && tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP') {
    const chunk = tag(12, 4);
    if (chunk === 'VP8 ') return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  }
  return null;
}
/** 夠大才當景點照片（大頭貼 150×150、320×320 都不算） */
export const photoSized = (s: { w: number; h: number } | null): s is { w: number; h: number } => !!s && Math.min(s.w, s.h) >= 200 && Math.max(s.w, s.h) >= 400;

/** 存這則貼文的第一張圖（前面的太小就看下一張，最多看 3 張）；已經有了、沒有圖、抓不到就算了（回傳有沒有照片） */
export async function captureSightPhoto(env: Env, post: { id: string; permalink: string | null }): Promise<boolean> {
  const bucket = env.BOTTLE_PHOTOS;
  if (!bucket || !POST_ID_RE.test(post.id)) return false;
  const key = sightPhotoKey(post.id);
  if (await bucket.head(key)) return true;
  const link = parseThreadsUrl(post.permalink ?? '');
  if (!link) return false;
  const embed = await fetchThreadsPost(link.code);
  for (const url of embed.status === 'ok' ? (embed.images ?? []).slice(0, 3) : []) {
    const got = await download(url);
    if (!got) continue;
    await bucket.put(key, got.bytes, { httpMetadata: { contentType: got.type }, customMetadata: { w: String(got.size.w), h: String(got.size.h) } });
    return true;
  }
  return false;
}

/** 抓一張圖：JPEG、PNG、WebP，夠大（photoSized），JPEG 拿掉中繼資料；不合的是 null */
async function download(url: string): Promise<{ bytes: Uint8Array; type: string; size: { w: number; h: number } } | null> {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)' } });
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!res.ok || !TYPES.test(type)) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength < 500 || buf.byteLength > MAX_BYTES) return null;
  const size = imageSize(buf);
  if (!photoSized(size)) return null;
  let bytes: Uint8Array = buf;
  if (type === 'image/jpeg') {
    try {
      bytes = stripJpegMeta(buf);
    } catch {
      return null;
    }
  }
  return { bytes, type, size };
}

/**
 * 卡片上的照片：GET /api/sight-photo/貼文代碼（公開的，跟貼文一樣）。
 * v1.930 存的（沒記寬高）先看寬高：是大頭貼這種小圖就刪掉、回 404，背景照新的規則重讀一次貼文（later，ctx.waitUntil）
 */
export async function sightPhoto(env: Env, postId: string, later: (work: Promise<unknown>) => void = () => {}): Promise<Response> {
  const notFound = new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (!env.BOTTLE_PHOTOS || !POST_ID_RE.test(postId)) return notFound;
  const obj = await env.BOTTLE_PHOTOS.get(sightPhotoKey(postId));
  if (!obj) return notFound;
  let body: ReadableStream | Uint8Array = obj.body;
  if (!obj.customMetadata?.w) {
    const bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
    if (!photoSized(imageSize(bytes))) {
      await env.BOTTLE_PHOTOS.delete(sightPhotoKey(postId));
      later(recapture(env, postId).catch((e) => console.warn('sight photo recapture failed', e)));
      return notFound;
    }
    body = bytes;
  }
  return new Response(body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'image/jpeg',
      // 同一則貼文的圖不會變；下架了每天清掉，瀏覽器最多留一天
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  });
}

/** 景點還在雷達上的貼文重讀一次照片 */
async function recapture(env: Env, postId: string): Promise<void> {
  const post = await env.DB.prepare(`SELECT id, permalink FROM posts WHERE id = ? AND EXISTS (SELECT 1 FROM events WHERE post_id = posts.id AND status IN ('upcoming', 'active', 'unlocated'))`)
    .bind(postId)
    .first<{ id: string; permalink: string | null }>();
  if (post) await captureSightPhoto(env, post);
}

/** 每天清：貼文的景點都不在雷達上了的照片（一次最多看 1000 張） */
export async function purgeSightPhotos(env: Env): Promise<number> {
  const bucket = env.BOTTLE_PHOTOS;
  if (!bucket) return 0;
  const listed = await bucket.list({ prefix: PREFIX, limit: 1000 });
  const ids = listed.objects.map((o) => o.key.slice(PREFIX.length));
  if (ids.length === 0) return 0;
  const live = new Set<string>();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const rows = await env.DB.prepare(`SELECT DISTINCT post_id FROM events WHERE post_id IN (${part.map(() => '?').join(', ')}) AND status IN ('upcoming', 'active', 'unlocated')`)
      .bind(...part)
      .all<{ post_id: string }>();
    for (const r of rows.results) live.add(r.post_id);
  }
  const gone = ids.filter((id) => !live.has(id));
  if (gone.length > 0) await bucket.delete(gone.map(sightPhotoKey));
  return gone.length;
}
