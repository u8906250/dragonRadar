/**
 * 自己排的規劃，每一站的照片（2026-12-23 使用者說支援照片）：選了就上傳（瀏覽器先縮小、拿掉拍攝地點），存在 R2 的 plan/<id>。
 * 上傳時 AI 看一次：色情、暴力的不收；看得到個資（訂房單、證件）、醜化人的可以放在不公開的規劃裡，公開時不顯示。
 * 看照片只認代碼：id（猜不到，只有拿到規劃連結的人知道）、pub_id（公開的那份用，關掉公開就拿不到）。
 * 規劃拿掉的照片、刪掉的規劃馬上刪；上傳了沒存進規劃的留 30 天（草稿還在瀏覽器裡）
 */
import { moderatePhoto, parsePhoto, stripJpegMeta } from './bottles';
import type { Env } from './env';
import { ReportError } from './reports';

/** 一站最多幾張 */
export const STOP_PHOTOS_MAX = 3;
/** 一個人一天最多上傳幾張、總共最多留幾張；同一個網路一小時最多幾張 */
export const PHOTOS_PER_DAY = 100;
const PHOTOS_TOTAL = 600;
const PHOTOS_PER_IP_HOUR = 100;
const ORPHAN_SEC = 30 * 86400;
export const PHOTO_ID_RE = /^[a-z0-9]{24}$/;
const PUB_RE = /^[a-z0-9]{20}$/;
const keyOf = (id: string): string => `plan/${id}`;

const PROMPT = `你是旅遊網站「景點雷達」的照片審核員。使用者排旅遊規劃，替每一站放照片。

大部分照片都應該允許，category 填 none：風景、街景、寺廟、佛像、建築、食物、菜單、價目表、房間、交通工具、時刻表、地圖、自拍、合照、泳池和海邊穿泳裝的照片、路過的人、店家的招牌和 QR code。

只有明確屬於下面幾類才填對應的代號：
- sexual：色情、裸露、性暗示（穿泳裝、藝術品和雕像不算）
- violence：暴力、血腥、自殘、令人不舒服的畫面
- privacy：看得清楚某個人的個資：護照、證件、機票或訂房單上的姓名、訂位代號、電話、帳號
- attack：醜化、惡搞、辱罵某個人或團體的圖文

拿不準就填 none。

只輸出 JSON：{"category": "none" 或 "sexual" 或 "violence" 或 "privacy" 或 "attack", "reason": "不是 none 時用一句話說明；none 時空字串"}`;

const randomId = (n: number): string => {
  let out = '';
  // 252 = 36 的 7 倍：每個字的機率一樣
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 252 && out.length < n) out += (b % 36).toString(36);
  return out;
};

/** 照片來源：開放授權的照片要寫作者、授權；網址是照片原本的頁面（維基共享資源） */
export interface PhotoCredit {
  text: string;
  url: string;
}
const CREDIT_URL_RE = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^\s"'<>]{1,900}$/;
function readCredit(v: unknown): PhotoCredit | null {
  const c = v as { text?: unknown; url?: unknown } | null | undefined;
  const text = typeof c?.text === 'string' ? c.text.replace(/\s+/g, ' ').trim() : '';
  if (v === undefined || v === null) return null;
  // 默默不存的話，照片會沒有標作者就放出去
  if (!text || typeof c?.url !== 'string' || !CREDIT_URL_RE.test(c.url)) throw new ReportError(400, '照片來源要有作者、授權和 Wikimedia Commons 的檔案頁');
  return { text: [...text].slice(0, 200).join(''), url: c.url };
}

/** 上傳一張：回傳代碼，存規劃時放進那一站的 photos */
export async function addPlanPhoto(env: Env, body: unknown, ip: string, device: string | null, admin: boolean, now: number): Promise<{ id: string }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  if (!env.BOTTLE_PHOTOS) throw new ReportError(503, '照片暫時不能放');
  const photo = parsePhoto((body as { photo?: unknown } | null)?.photo);
  if (!photo) throw new ReportError(400, '沒有收到照片');
  if (!admin) {
    const n = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM plan_photos WHERE device_id = ?1 AND created_at > ?2) AS day,
              (SELECT COUNT(*) FROM plan_photos WHERE device_id = ?1) AS total,
              (SELECT COUNT(*) FROM plan_photos WHERE ip_hash = ?3 AND created_at > ?4) AS net`,
    )
      .bind(device, now - 86400, ip, now - 3600)
      .first<{ day: number; total: number; net: number }>();
    if ((n?.day ?? 0) >= PHOTOS_PER_DAY || (n?.net ?? 0) >= PHOTOS_PER_IP_HOUR) throw new ReportError(429, '今天放太多照片了，晚一點再放');
    if ((n?.total ?? 0) >= PHOTOS_TOTAL) throw new ReportError(429, `照片最多留 ${PHOTOS_TOTAL} 張，先拿掉不要的再放`);
  }
  // 只有管理者能寫來源（會顯示給看得到的人）
  const credit = admin ? readCredit((body as { credit?: unknown }).credit) : null;
  const bytes = stripJpegMeta(photo.bytes);
  const v = await moderatePhoto(env, photo.dataUrl, now, PROMPT).catch(() => {
    throw new ReportError(503, '照片暫時沒辦法檢查，請稍後再放');
  });
  if (v.category === 'sexual' || v.category === 'violence' || v.category === 'unknown') throw new ReportError(422, `這張照片不能放：${v.reason}`);
  const id = randomId(24);
  await env.BOTTLE_PHOTOS.put(keyOf(id), bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  try {
    await env.DB.prepare('INSERT INTO plan_photos (id, pub_id, device_id, ip_hash, category, created_at, credit) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, randomId(20), device, ip, v.category, now, credit && JSON.stringify(credit)).run();
  } catch (e) {
    await env.BOTTLE_PHOTOS.delete(keyOf(id));
    throw e;
  }
  return { id };
}

/** 看照片 */
export async function planPhoto(env: Env, code: string): Promise<Response> {
  const none = new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (!env.BOTTLE_PHOTOS) return none;
  const pub = PUB_RE.test(code);
  const id = pub ? (await env.DB.prepare('SELECT id FROM plan_photos WHERE pub_id = ? AND public = 1').bind(code).first<{ id: string }>())?.id : PHOTO_ID_RE.test(code) ? code : null;
  const obj = id ? await env.BOTTLE_PHOTOS.get(keyOf(id)) : null;
  if (!obj) return none;
  // 公開的關掉後很快就看不到；不公開的只留在看的人自己的瀏覽器
  return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': `private, max-age=${pub ? 600 : 86400}`, 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' } });
}

interface PhotoRow {
  id: string;
  pub_id: string;
  device_id: string;
  plan_id: string | null;
  category: string;
  credit: string | null;
}
/** D1 一次最多綁 100 個值 */
async function rowsOf(env: Env, ids: string[]): Promise<PhotoRow[]> {
  const out: PhotoRow[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const some = ids.slice(i, i + 90);
    out.push(...(await env.DB.prepare(`SELECT id, pub_id, device_id, plan_id, category, credit FROM plan_photos WHERE id IN (${some.map(() => '?').join(',')})`).bind(...some).all<PhotoRow>()).results);
  }
  return out;
}

/** 存規劃前：只留真的有、是自己上傳的（或本來就在這個規劃裡的）照片；別的規劃的照片不能拿來用 */
export async function ownPhotos<T extends { photos: string[] }>(env: Env, stops: T[], device: string | null, planId: string | null): Promise<T[]> {
  const ids = stops.flatMap((s) => s.photos);
  if (ids.length === 0) return stops;
  const ok = new Set((await rowsOf(env, ids)).filter((r) => (r.plan_id ? r.plan_id === planId : r.device_id === device)).map((r) => r.id));
  return stops.map((s) => ({ ...s, photos: s.photos.filter((x) => ok.has(x)) }));
}

/** 規劃存好後：照片記在這個規劃上（跟著規劃的主人），規劃裡已經拿掉的刪掉 */
export async function linkPhotos(env: Env, planId: string, owner: string, ids: string[]): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id FROM plan_photos WHERE plan_id = ?').bind(planId).all<{ id: string }>();
  const had = new Set(results.map((r) => r.id));
  const add = ids.filter((id) => !had.has(id));
  if (add.length > 0) await env.DB.batch(add.map((id) => env.DB.prepare('UPDATE plan_photos SET plan_id = ?, device_id = ? WHERE id = ?').bind(planId, owner, id)));
  await dropPhotos(env, results.map((r) => r.id).filter((id) => !ids.includes(id)));
}

/** 這個規劃有寫來源的照片：id → 來源 */
export async function creditsOf(env: Env, planId: string): Promise<Record<string, PhotoCredit>> {
  const { results } = await env.DB.prepare('SELECT id, credit FROM plan_photos WHERE plan_id = ? AND credit IS NOT NULL').bind(planId).all<{ id: string; credit: string }>();
  return Object.fromEntries(results.map((r) => [r.id, JSON.parse(r.credit) as PhotoCredit]));
}

/** 公開的照片：id → 公開的代碼和來源；不適合公開的不在裡面。同時把這個規劃的照片標成公開、不公開 */
export async function publicPhotos(env: Env, planId: string, ids: string[]): Promise<Map<string, { code: string; credit: PhotoCredit | null }>> {
  if (ids.length === 0) return new Map();
  const out = new Map((await rowsOf(env, ids)).filter((r) => r.category === 'none').map((r) => [r.id, { code: r.pub_id, credit: r.credit ? (JSON.parse(r.credit) as PhotoCredit) : null }]));
  await env.DB.prepare("UPDATE plan_photos SET public = (category = 'none') WHERE plan_id = ?").bind(planId).run();
  return out;
}
export const hidePhotos = (env: Env, planId: string): D1PreparedStatement => env.DB.prepare('UPDATE plan_photos SET public = 0 WHERE plan_id = ?').bind(planId);

async function dropPhotos(env: Env, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  // 先刪檔案：刪不掉的，紀錄還在，排程會再刪一次
  for (let i = 0; i < ids.length; i += 90) {
    const some = ids.slice(i, i + 90);
    await env.BOTTLE_PHOTOS?.delete(some.map(keyOf));
    await env.DB.prepare(`DELETE FROM plan_photos WHERE id IN (${some.map(() => '?').join(',')})`).bind(...some).run();
  }
}

export async function deletePlanPhotos(env: Env, planId: string): Promise<void> {
  await dropPhotos(env, (await env.DB.prepare('SELECT id FROM plan_photos WHERE plan_id = ?').bind(planId).all<{ id: string }>()).results.map((r) => r.id));
}

/** 排程清理：規劃已經刪掉的、上傳了一直沒存進規劃的；IP 的雜湊過了保存期限清掉 */
export async function purgePlanPhotos(env: Env, now: number, cutoff: number): Promise<number> {
  const { results } = await env.DB.prepare(
    'SELECT id FROM plan_photos WHERE (plan_id IS NULL AND created_at < ?) OR (plan_id IS NOT NULL AND plan_id NOT IN (SELECT id FROM sight_plans)) LIMIT 1000',
  )
    .bind(now - ORPHAN_SEC)
    .all<{ id: string }>();
  await dropPhotos(env, results.map((r) => r.id));
  await env.DB.prepare('UPDATE plan_photos SET ip_hash = NULL WHERE created_at < ? AND ip_hash IS NOT NULL').bind(cutoff).run();
  return results.length;
}
