/**
 * 管理者還沒處理的有哪些（2026-12-24 使用者說「管理回報如果有新的 請在管理員進到頁面時顯示有幾則新的」）：
 * 只給編號，網頁跟上次打開回報管理時看過的比，沒看過的就是新的（web/src/admin-news.ts）。
 * 退回後又送來審核的算新的一則，編號帶送來的時間
 */
import type { Env } from './env';

export interface AdminPending {
  /** 回報問題（地點錯誤、時間錯誤…） */
  feedback: string[];
  /** 回報待審核（台派店家、市政問題） */
  reviews: string[];
  /** 台派店家的補充貼文 */
  supports: string[];
  /** 市政問題的後續進度 */
  updates: string[];
  /** 許願、調整 */
  wishes: string[];
}

const SQL: Record<keyof AdminPending, string> = {
  feedback: "SELECT id AS k FROM event_feedback WHERE status = 'open' ORDER BY created_at DESC LIMIT 200",
  reviews: "SELECT id || '@' || fetched_at AS k FROM posts WHERE confirm_state = 'review' ORDER BY fetched_at DESC LIMIT 200",
  supports: "SELECT id AS k FROM taipai_supports WHERE status = 'pending' ORDER BY created_at DESC LIMIT 200",
  updates: "SELECT id AS k FROM issue_updates WHERE status = 'pending' ORDER BY created_at DESC LIMIT 200",
  wishes: "SELECT id AS k FROM wishes WHERE status = 'pending' ORDER BY created_at DESC LIMIT 200",
};

export async function adminPending(env: Env): Promise<AdminPending> {
  const kinds = Object.keys(SQL) as Array<keyof AdminPending>;
  const got = await env.DB.batch<{ k: string | number }>(kinds.map((kind) => env.DB.prepare(SQL[kind])));
  return Object.fromEntries(kinds.map((kind, i) => [kind, got[i].results.map((r) => String(r.k))])) as unknown as AdminPending;
}
