/**
 * 搬家（2026-12-21 使用者說雷達首頁改成 current.taipeiopen.com，選了「舊網址自動搬到新網址」）：
 * 瀏覽器存的東西照網址分開，舊網址（current-radar.pages.dev）的頁面把這台存的設定（含裝置代碼，卡片、順幣、道具跟著裝置走）
 * 在瀏覽器裡加密後放在這裡，轉到新網址時鑰匙放在網址 # 後面（不會送到伺服器）；新網址拿一次就清掉。這裡只看得到加密過的東西。
 * 網頁那邊是 web/src/site-move.ts、web/functions/_middleware.ts
 */
import type { Env } from './env';
import { ReportError } from './reports';

/** 幾秒內要拿走 */
export const MOVE_TTL_SEC = 600;
/** 加密後最多幾個字（瀏覽器存的設定很小，幾 KB；放寬到 700 KB） */
export const MOVE_MAX_CHARS = 700_000;
/** 同一個 IP 一小時最多搬幾次（同一個網路裡好幾個人一起搬也夠） */
export const MOVES_PER_HOUR = 60;

const ID_RE = /^[0-9a-f]{32}$/;
const DATA_RE = /^[A-Za-z0-9_-]+$/;

/** 送來的加密資料；不對的回錯誤訊息 */
export function parseMoveData(body: unknown): string | { error: string } {
  const data = (body as { data?: unknown } | null)?.data;
  if (typeof data !== 'string' || !data || !DATA_RE.test(data)) return { error: '搬家的資料格式不對' };
  if (data.length > MOVE_MAX_CHARS) return { error: '搬家的資料太大了' };
  return data;
}

/** 要拿的編號；不對的是 null */
export function parseMoveId(body: unknown): string | null {
  const id = (body as { id?: unknown } | null)?.id;
  return typeof id === 'string' && ID_RE.test(id) ? id : null;
}

const newId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** 舊網址：放進來，回編號 */
export async function putMove(env: Env, ip: string, body: unknown, now: number): Promise<{ id: string }> {
  const data = parseMoveData(body);
  if (typeof data !== 'string') throw new ReportError(400, data.error);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM site_moves WHERE ip_hash = ? AND created_at > ?').bind(ip, now - 3600).first<{ n: number }>();
  if ((n?.n ?? 0) >= MOVES_PER_HOUR) throw new ReportError(429, '搬家太多次了，請過一陣子再試');
  const id = newId();
  await env.DB.batch([
    // 一小時前的整筆清掉（還留著是為了算次數）、過期沒拿的先清掉內容
    env.DB.prepare('DELETE FROM site_moves WHERE created_at < ?').bind(now - 3600),
    env.DB.prepare("UPDATE site_moves SET data = '' WHERE created_at < ? AND data != ''").bind(now - MOVE_TTL_SEC),
    env.DB.prepare('INSERT INTO site_moves (id, data, ip_hash, created_at) VALUES (?, ?, ?, ?)').bind(id, data, ip, now),
  ]);
  return { id };
}

/** 新網址：拿走（只能拿一次、10 分鐘內）。DELETE … RETURNING 一次做完，兩邊同時拿只有一邊拿得到；拿完留一筆空的算次數 */
export async function takeMove(env: Env, body: unknown, now: number): Promise<{ data: string }> {
  const id = parseMoveId(body);
  if (!id) throw new ReportError(400, '搬家的編號不對');
  const row = await env.DB.prepare("DELETE FROM site_moves WHERE id = ? AND taken_at IS NULL AND created_at > ? AND data != '' RETURNING data, ip_hash, created_at")
    .bind(id, now - MOVE_TTL_SEC)
    .first<{ data: string; ip_hash: string; created_at: number }>();
  if (!row) throw new ReportError(404, '搬家的資料找不到或過期了');
  await env.DB.prepare("INSERT INTO site_moves (id, data, ip_hash, created_at, taken_at) VALUES (?, '', ?, ?, ?)").bind(id, row.ip_hash, row.created_at, now).run();
  return { data: row.data };
}

/** 排程每 10 分鐘：沒被拿走、過期的內容清掉，一小時前的整筆刪掉（隱私權政策寫的） */
export async function purgeMoves(env: Env, now: number): Promise<number> {
  const r = await env.DB.batch([
    env.DB.prepare("UPDATE site_moves SET data = '' WHERE created_at < ? AND data != ''").bind(now - MOVE_TTL_SEC),
    env.DB.prepare('DELETE FROM site_moves WHERE created_at < ?').bind(now - 3600),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}
