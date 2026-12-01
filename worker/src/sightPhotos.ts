/**
 * 景點雷達的照片（2026-12-02 使用者選「用回報貼文的第一張圖」）：景點放上雷達時（回報的人確認、管理者通過）再讀一次那則
 * Threads 貼文，把貼文的第一張圖存到我們的空間（R2 的 BOTTLE_PHOTOS，sight/貼文代碼），卡片從 /api/sight-photo/貼文代碼 拿；
 * Threads 的圖片網址有簽章、過幾天就失效，不能直接連。JPEG 的中繼資料（拍攝地點、相機）拿掉。
 * 貼文的景點都不在雷達上了（貼文刪了、下架、過期）每天清掉（purgeSightPhotos）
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

/** 存這則貼文的第一張圖；已經有了、沒有圖、抓不到就算了（回傳有沒有照片） */
export async function captureSightPhoto(env: Env, post: { id: string; permalink: string | null }): Promise<boolean> {
  const bucket = env.BOTTLE_PHOTOS;
  if (!bucket || !POST_ID_RE.test(post.id)) return false;
  const key = sightPhotoKey(post.id);
  if (await bucket.head(key)) return true;
  const link = parseThreadsUrl(post.permalink ?? '');
  if (!link) return false;
  const embed = await fetchThreadsPost(link.code);
  const url = embed.status === 'ok' ? embed.images?.[0] : undefined;
  if (!url) return false;
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)' } });
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!res.ok || !TYPES.test(type)) return false;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength < 500 || buf.byteLength > MAX_BYTES) return false;
  let bytes: Uint8Array = buf;
  if (type === 'image/jpeg') {
    try {
      bytes = stripJpegMeta(buf);
    } catch {
      return false;
    }
  }
  await bucket.put(key, bytes, { httpMetadata: { contentType: type } });
  return true;
}

/** 卡片上的照片：GET /api/sight-photo/貼文代碼（公開的，跟貼文一樣） */
export async function sightPhoto(env: Env, postId: string): Promise<Response> {
  const notFound = new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (!env.BOTTLE_PHOTOS || !POST_ID_RE.test(postId)) return notFound;
  const obj = await env.BOTTLE_PHOTOS.get(sightPhotoKey(postId));
  if (!obj) return notFound;
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'image/jpeg',
      // 同一則貼文的圖不會變；下架了每天清掉，瀏覽器最多留一天
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  });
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
