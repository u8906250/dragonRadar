/**
 * 台派雷達的補充貼文（2026-12-13 使用者說「台派雷達新增補充貼文可增加信心分數」「回報的時候如果重複但不同貼文，就可以補充進去並增加台派分數」；
 * 選了不限帳號、台派分數算貼文則數、管理者以外的人補充要先給管理者審核）：
 * 回報的貼文讀出來的店家雷達上已經有了（findSameStore），回報的人可以把這則補充到那家店
 * （2026-12-16 使用者說判斷出重複就要提供，AI 看不出是台派的也可以，記在 unsure 給管理者看）：
 * 管理者補充的直接算，其他人的推給管理者，管理頁審核通過才算。卡片寫「台派分數 N」（原本那則算 1，每一則補充的貼文 +1）和補充的貼文。
 * 照店家那則貼文＋地點記（post_id、place_key，跟市政問題的後續進度一樣），重新判讀、卡片編號換了照樣對得到；店家的貼文刪了一起刪。
 * 不 import events.ts、reports.ts（events.ts 讀卡片要用這裡的 approvedSupports，免得互相 import）
 */
import type { Env } from './env';
import { placeKeyOfIssue, updateKey } from './issueUpdates';
import { PushError, pushAdmins } from './push';

/** 存給管理者審核看的貼文內文最多幾個字 */
const TEXT_MAX = 1000;
/** 一般人補充：同一個瀏覽器、同一個網路一小時最多幾則；全站等審核的最多幾則 */
const PER_DEVICE_PER_HOUR = 10;
const PER_IP_PER_HOUR = 20;
const PER_IP_NO_DEVICE_PER_HOUR = 5;
const MAX_PENDING = 100;

/** 卡片上的一則補充貼文 */
export interface TaipaiSupport {
  id: number;
  permalink: string;
  username: string | null;
  postedAt: number;
  /** AI 判成台派的依據（「飄帶」「台派」） */
  word: string | null;
}

/** 回報結果：這則貼文可以補充到雷達上已經有的哪幾家店、現在的狀態（new 還沒補充、pending 等審核、approved 已經算進去、rejected 沒通過） */
export interface SupportOffer {
  eventId: number;
  status: 'new' | 'pending' | 'approved' | 'rejected';
  /** 店名（送審核後的結果不附 events） */
  title?: string;
  /** AI 看不出這則寫了是台派（2026-12-16）：一樣可以補充，由管理者決定 */
  unsure?: true;
  /** 還沒補充的：這則讀到、會一起補到這家店的新標籤（回報的人可以拿掉不適合的） */
  tags?: string[];
}

/** 雷達上的那家店（回報結果的 events） */
export interface SupportTarget {
  id: number;
  post: { id: string };
  placeText: string;
}

/** 補充的那則回報（posts 的一列） */
export interface SupportPost {
  id: string;
  permalink: string | null;
  username: string | null;
  posted_at: number;
  text: string;
  /** 這則貼文讀到的這家店的標籤（審核通過時沒有的補到店家上，2026-12-14） */
  tags?: string[];
  /** AI 看不出是台派的：AI 寫的原因（沒寫是空字串）；判成台派的不給 */
  unsure?: string | null;
}

/** 存的標籤（JSON 陣列）讀出來；NULL、壞掉的是空的 */
export function parseSupportTags(v: string | null | undefined): string[] {
  try {
    const x = v ? (JSON.parse(v) as unknown) : [];
    return Array.isArray(x) ? x.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

/** 審核通過時把補充貼文讀到的標籤補到店家上（events.ts mergeStoreTags；這裡不 import events.ts），回傳補了哪些 */
export type MergeTags = (postId: string, placeKey: string, tags: string[]) => Promise<string[]>;
/** 管理者審核時勾掉不適合的標籤（reports.ts keepChosenTags） */
export type ChooseTags = (tags: string[], chosen: unknown) => string[];

/** 通過時給補充的人一枚順幣（cards.ts creditReport；這裡不 import 免得互相 import） */
export type CreditSupport = (device: string, supportId: string) => Promise<unknown>;

/** 卡片上的台派分數：原本那則算 1，每一則審核通過的補充貼文 +1 */
export const taipaiScore = (supports: readonly unknown[] | undefined): number => 1 + (supports?.length ?? 0);

/**
 * 這則回報可以補充到哪幾家店、現在的狀態（同一則貼文補充過的照記錄的狀態）；
 * 店家的那則貼文就是這一則的不算（不會發生，findSameStore 不比自己）
 */
export async function supportOffers(env: Env, supportId: string, targets: SupportTarget[]): Promise<SupportOffer[]> {
  const list = targets.filter((t) => t.post.id !== supportId);
  if (list.length === 0) return [];
  const { results } = await env.DB.prepare('SELECT post_id, place_key, status FROM taipai_supports WHERE support_id = ? ORDER BY id DESC')
    .bind(supportId)
    .all<{ post_id: string; place_key: string; status: string }>();
  return list.map((t) => {
    const row = results.find((r) => r.post_id === t.post.id && r.place_key === placeKeyOfIssue(t.placeText));
    const status = row && (row.status === 'pending' || row.status === 'approved' || row.status === 'rejected') ? row.status : 'new';
    return { eventId: t.id, status };
  });
}

interface StoreRow {
  id: number;
  post_id: string;
  kind: string;
  title: string;
  place_text: string;
  module: string | null;
}

async function countSince(env: Env, col: 'device' | 'ip', value: string, since: number): Promise<number> {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM taipai_supports WHERE ${col} = ? AND created_at > ?`).bind(value, since).first<{ n: number }>();
  return r?.n ?? 0;
}

/** 店家那一則的事件有變：網頁、其他 isolate 的事件暫存照 events 的 updated_at 重讀 */
async function touchStore(env: Env, postId: string, now: number): Promise<void> {
  await env.DB.prepare("UPDATE events SET updated_at = ? WHERE post_id = ? AND status IN ('upcoming', 'active')").bind(now, postId).run();
}

export interface AddSupportResult {
  ok: true;
  /** approved 已經算進台派分數（管理者補充的），pending 等管理者審核 */
  status: 'approved' | 'pending';
  eventId: number;
  storeTitle: string;
  /** 管理者補充的：這則貼文讀到、店家原本沒有，補上去的標籤 */
  tagsAdded?: string[];
}

/**
 * 把這則回報補充到雷達上的那家店（呼叫的人要先確認這則判成台派、讀出來的店家就是這一家）：
 * 管理者補充的直接算（approved），其他人的等審核（pending）。同一家店同一則貼文（還在等、已經算的）只收一次；沒通過的不能再送
 */
export async function addSupport(
  env: Env,
  eventId: number,
  sp: SupportPost,
  word: string | null,
  admin: boolean,
  device: string | null,
  /** 管理者通過回報時補充的沒有（不限次數） */
  ip: string | null,
  now: number,
  mergeTags?: MergeTags,
): Promise<AddSupportResult> {
  const ev = await env.DB.prepare(
    "SELECT e.id, e.post_id, e.kind, e.title, e.place_text, p.module FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id = ? AND e.status IN ('upcoming', 'active')",
  )
    .bind(eventId)
    .first<StoreRow>();
  if (!ev) throw new PushError(404, '找不到這家店，可能已經下架了');
  if (ev.module !== 'taipai' || ev.kind !== 'store') throw new PushError(400, '只有台派雷達的店家可以補充貼文');
  if (ev.post_id === sp.id) throw new PushError(400, '這則就是這家店原本的貼文');
  const placeKey = placeKeyOfIssue(ev.place_text);
  const had = await env.DB.prepare('SELECT status FROM taipai_supports WHERE post_id = ? AND place_key = ? AND support_id = ? ORDER BY id DESC LIMIT 1')
    .bind(ev.post_id, placeKey, sp.id)
    .first<{ status: string }>();
  if (had?.status === 'pending') throw new PushError(409, '這則貼文已經送出了，等管理者審核');
  if (had?.status === 'approved') throw new PushError(409, '這則貼文已經補充到這家店了');
  if (had?.status === 'rejected' && !admin) throw new PushError(409, '管理者審核沒有通過這則補充');

  if (!admin) {
    const hour = now - 3600;
    const tooMany = '補充太頻繁了，請過一陣子再試';
    if (device && (await countSince(env, 'device', device, hour)) >= PER_DEVICE_PER_HOUR) throw new PushError(429, tooMany);
    if (ip && (await countSince(env, 'ip', ip, hour)) >= (device ? PER_IP_PER_HOUR : PER_IP_NO_DEVICE_PER_HOUR)) throw new PushError(429, tooMany);
    const waiting = await env.DB.prepare("SELECT COUNT(*) AS n FROM taipai_supports WHERE status = 'pending'").first<{ n: number }>();
    if ((waiting?.n ?? 0) >= MAX_PENDING) throw new PushError(429, '等審核的補充貼文太多了，請過幾天再試');
  }
  const status = admin ? 'approved' : 'pending';
  const permalink = sp.permalink ?? '';
  if (!permalink) throw new PushError(400, '這則回報沒有原文連結，不能補充');
  await env.DB.prepare(
    `INSERT INTO taipai_supports (post_id, place_key, event_id, store_title, support_id, permalink, username, text, word, posted_at, status, device, ip, created_at, reviewed_at, tags, unsure)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(ev.post_id, placeKey, ev.id, ev.title, sp.id, permalink, sp.username, [...sp.text].slice(0, TEXT_MAX).join('') || null, word, sp.posted_at, status, device, ip, now, admin ? now : null, JSON.stringify(sp.tags ?? []), sp.unsure ?? null)
    .run();
  if (!admin) return { ok: true, status, eventId: ev.id, storeTitle: ev.title };
  // 管理者補充的直接算：讀到的新標籤一起補到店家上（2026-12-14）
  const tagsAdded = mergeTags && sp.tags?.length ? await mergeTags(ev.post_id, placeKey, sp.tags) : [];
  await touchStore(env, ev.post_id, now);
  return { ok: true, status, eventId: ev.id, storeTitle: ev.title, tagsAdded };
}

/** 有人補充、等審核：推到管理者的手機（跟回報問題、許願同一組訂閱） */
export async function notifyPendingSupport(env: Env, storeTitle: string, now: number): Promise<number> {
  const waiting = (await env.DB.prepare("SELECT COUNT(*) AS n FROM taipai_supports WHERE status = 'pending'").first<{ n: number }>())?.n ?? 1;
  return pushAdmins(
    env,
    {
      title: `台派店家的補充貼文等你審核${waiting > 1 ? `（${waiting} 則）` : ''}`,
      body: storeTitle.replace(/\s+/g, ' ').slice(0, 100),
      tag: 'taipai-support',
      url: './admin.html#taipai-supports',
      renotify: true,
    },
    now,
  );
}

type SupportRow = { id: number; post_id: string; place_key: string; permalink: string; username: string | null; posted_at: number; word: string | null };
const toSupport = (r: SupportRow): TaipaiSupport => ({ id: r.id, permalink: r.permalink, username: r.username, postedAt: r.posted_at, word: r.word });

function groupSupports(rows: SupportRow[]): Map<string, TaipaiSupport[]> {
  const map = new Map<string, TaipaiSupport[]>();
  for (const r of rows) {
    const key = `${r.post_id}|${r.place_key}`;
    map.set(key, [...(map.get(key) ?? []), toSupport(r)]);
  }
  return map;
}

/** 台派雷達全部審核通過的補充貼文（雷達的暫存一次讀；不多），key 是 updateKey；照貼文時間由舊到新 */
export async function approvedSupports(env: Env): Promise<Map<string, TaipaiSupport[]>> {
  const { results } = await env.DB.prepare(
    "SELECT id, post_id, place_key, permalink, username, posted_at, word FROM taipai_supports WHERE status = 'approved' ORDER BY posted_at, id",
  ).all<SupportRow>();
  return groupSupports(results);
}

/** 一家店審核通過的補充貼文（讀一張卡片） */
export async function supportsOf(env: Env, postId: string, placeText: string): Promise<TaipaiSupport[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, post_id, place_key, permalink, username, posted_at, word FROM taipai_supports WHERE status = 'approved' AND post_id = ? AND place_key = ? ORDER BY posted_at, id",
  )
    .bind(postId, placeKeyOfIssue(placeText))
    .all<SupportRow>();
  return groupSupports(results).get(updateKey(postId, placeText)) ?? [];
}

/** 管理頁：等審核的（全部，舊的在前）、處理過的（最近 50 則）。貼文內文是任何人都能寫的，只當參考 */
export interface AdminSupport {
  id: number;
  status: string;
  storeTitle: string;
  eventId: number | null;
  permalink: string;
  username: string | null;
  text: string | null;
  word: string | null;
  postedAt: number;
  createdAt: number;
  reviewedAt: number | null;
  /** 這則貼文讀到的標籤（通過時店家沒有的會補上） */
  tags: string[];
  /** AI 看不出是台派的：AI 寫的原因（可能是空字串）；判成台派的是 null */
  unsure: string | null;
}

export async function adminListSupports(env: Env, scope: string | null): Promise<AdminSupport[]> {
  const done = scope === 'done';
  const { results } = await env.DB.prepare(
    `SELECT id, status, store_title, event_id, permalink, username, text, word, posted_at, created_at, reviewed_at, tags, unsure FROM taipai_supports
      WHERE ${done ? "status IN ('approved', 'rejected') ORDER BY COALESCE(reviewed_at, created_at) DESC LIMIT 50" : "status = 'pending' ORDER BY created_at LIMIT 100"}`,
  ).all<{
    id: number;
    status: string;
    store_title: string;
    event_id: number | null;
    permalink: string;
    username: string | null;
    text: string | null;
    word: string | null;
    posted_at: number;
    created_at: number;
    reviewed_at: number | null;
    tags: string | null;
    unsure: string | null;
  }>();
  return results.map((r) => ({
    id: r.id,
    status: r.status,
    storeTitle: r.store_title,
    eventId: r.event_id,
    permalink: r.permalink,
    username: r.username,
    text: r.text,
    word: r.word,
    postedAt: r.posted_at,
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at,
    tags: parseSupportTags(r.tags),
    unsure: r.unsure ?? null,
  }));
}

/**
 * 管理者處理：{ action: approve（通過，算進台派分數）| reject（不通過）| delete（刪掉，算進去的也拿掉） }。
 * 通過時這則讀到、店家沒有的標籤補到店家上（mergeTags，2026-12-14）；刪掉、改成不通過時補上的標籤不拿掉（要拿掉在店家的回報問題改）。
 * 通過時補充的人拿到一枚順幣（credit，2026-12-17 使用者說的；之後刪掉不收回，30 天後清掉裝置的就給不了）
 */
export async function adminDecideSupport(
  env: Env,
  id: number,
  body: unknown,
  now: number,
  mergeTags?: MergeTags,
  chooseTags?: ChooseTags,
  credit?: CreditSupport,
): Promise<{ ok: true; id: number; status: string | null; tagsAdded: string[] }> {
  const b = (body ?? {}) as { action?: unknown; tags?: unknown };
  const row = await env.DB.prepare('SELECT post_id, place_key, status, tags, support_id, device FROM taipai_supports WHERE id = ?')
    .bind(id)
    .first<{ post_id: string; place_key: string; status: string; tags: string | null; support_id: string; device: string | null }>();
  if (!row) throw new PushError(404, '找不到這則補充貼文，可能已經刪掉了');
  let status: string | null = row.status;
  if (b.action === 'approve' || b.action === 'reject') {
    status = b.action === 'approve' ? 'approved' : 'rejected';
    await env.DB.prepare('UPDATE taipai_supports SET status = ?, reviewed_at = ? WHERE id = ?').bind(status, now, id).run();
  } else if (b.action === 'delete') {
    status = null;
    await env.DB.prepare('DELETE FROM taipai_supports WHERE id = ?').bind(id).run();
  } else throw new PushError(400, 'action 要是 approve、reject 或 delete');
  let tags = parseSupportTags(row.tags);
  // 通過時管理者勾掉的標籤不補，記下留下的（2026-12-14）
  if (status === 'approved' && b.tags !== undefined && chooseTags) {
    tags = chooseTags(tags, b.tags);
    await env.DB.prepare('UPDATE taipai_supports SET tags = ? WHERE id = ?').bind(JSON.stringify(tags), id).run();
  }
  const tagsAdded = status === 'approved' && row.status !== 'approved' && mergeTags && tags.length ? await mergeTags(row.post_id, row.place_key, tags) : [];
  // 卡片上的台派分數有變（通過、拿掉算進去的）
  if (status === 'approved' || row.status === 'approved') await touchStore(env, row.post_id, now);
  // 給順幣失敗不影響審核
  if (status === 'approved' && row.status !== 'approved' && row.device && credit) await credit(row.device, row.support_id).catch((e) => console.warn('support credit failed', e));
  return { ok: true, id, status, tagsAdded };
}

/** 每天清：沒通過的 30 天後刪、30 天前補充的清掉裝置和網路的雜湊、店家的貼文已經不在的刪掉 */
export async function purgeTaipaiSupports(env: Env, cutoff: number): Promise<number> {
  const r = await env.DB.batch([
    env.DB.prepare("DELETE FROM taipai_supports WHERE status = 'rejected' AND COALESCE(reviewed_at, created_at) < ?").bind(cutoff),
    env.DB.prepare('UPDATE taipai_supports SET device = NULL, ip = NULL WHERE created_at < ? AND (device IS NOT NULL OR ip IS NOT NULL)').bind(cutoff),
    env.DB.prepare('DELETE FROM taipai_supports WHERE post_id NOT IN (SELECT id FROM posts)'),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}
