/**
 * 地球 3D 的市政提案（2026-12-22 使用者說「放個小幫手 用來解決市政問題 使用可以詢問 並 實作解決 在地圖上可檢視並評分 最後由管理員決定」）：
 * 建造小幫手替公民雷達的市政問題蓋的解決方案（woof_builds 的 world = 'earth'，woofBuilder.ts 蓋）。
 * 做好就公開（使用者選的），大家 1～5 顆星評分（一台裝置、登入的是帳號一票，可以改，自己請他蓋的不能評），
 * 管理員最後決定採用、不採用（不採用的只剩請他蓋的人和管理員看得到）
 */
import type { WoofBuild } from '../../web/src/woof-build';
import type { Env } from './env';
import { ReportError } from './reports';
import { BUILD_COLS, toBuild, type BuildRow, type Who } from './woofbuilds';

export type Decision = 'adopted' | 'rejected';
type ListRow = BuildRow & { own: number | null; made: number; asked: number; avg: number | null; n: number; my: number | null };

/**
 * 市政提案（issue：只要這一則的）：管理員（who = null）全部都有，連草稿、不採用的（asked 是別人用順幣請他蓋的）；
 * 其他人看得到公開、沒被管理員說不採用的，和自己請他蓋的（mine）。都帶評分：平均幾顆星、幾個人評、你給幾顆
 */
export async function listProposals(env: Env, who: Who, issue?: number): Promise<WoofBuild[]> {
  const admin = who === null;
  const { results } = await env.DB.prepare(
    `SELECT ${BUILD_COLS}, device_id = ?1 AS own, recipe IS NOT NULL AS made, device_id IS NOT NULL AS asked,
      (SELECT AVG(stars) FROM civic_ratings r WHERE r.build_id = woof_builds.id) AS avg,
      (SELECT COUNT(*) FROM civic_ratings r WHERE r.build_id = woof_builds.id) AS n,
      (SELECT stars FROM civic_ratings r WHERE r.build_id = woof_builds.id AND r.who = ?1) AS my
    FROM woof_builds WHERE removed = 0 AND world = 'earth' AND (?2 IS NULL OR issue_id = ?2)
      AND (?3 = 1 OR (public = 1 AND (decision IS NULL OR decision != 'rejected')) OR device_id = ?1)
    ORDER BY id`,
  )
    .bind(who, issue ?? null, admin ? 1 : 0)
    .all<ListRow>();
  return (results ?? []).map(({ own, made, asked, avg, n, my, ...r }) => ({
    ...toBuild(r),
    ...((admin ? made : own) === 1 ? { mine: true } : {}),
    ...(admin && asked === 1 ? { asked: true } : {}),
    stars: avg === null ? 0 : Math.round(avg * 10) / 10,
    votes: n,
    ...(my !== null ? { myStars: my } : {}),
  }));
}

/** 評分（1～5 顆星，同一個人再評是改）：公開的、管理員沒說不採用的才能評，自己請他蓋的不能評；回傳評完的樣子 */
export async function rateProposal(env: Env, id: number, who: string, raw: unknown, now: number): Promise<WoofBuild> {
  const stars = Number((raw as { stars?: unknown } | null)?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new ReportError(400, '評分是 1 到 5 顆星');
  const b = await env.DB.prepare("SELECT device_id FROM woof_builds WHERE id = ? AND removed = 0 AND world = 'earth' AND public = 1 AND (decision IS NULL OR decision != 'rejected')")
    .bind(id)
    .first<{ device_id: Who }>();
  if (!b) throw new ReportError(404, '找不到這個提案');
  if (b.device_id === who) throw new ReportError(400, '自己請小幫手提的不能評分');
  await env.DB.prepare('INSERT INTO civic_ratings (build_id, who, stars, at) VALUES (?, ?, ?, ?) ON CONFLICT (build_id, who) DO UPDATE SET stars = excluded.stars, at = excluded.at').bind(id, who, stars, now).run();
  const [p] = (await listProposals(env, who)).filter((x) => x.id === id);
  return p;
}

/** 管理員決定：採用、不採用，null 是改回還沒決定；找不到回傳 false */
export async function decideProposal(env: Env, id: number, raw: unknown, now: number): Promise<boolean> {
  const d = (raw as { decision?: unknown } | null)?.decision;
  if (d !== null && d !== 'adopted' && d !== 'rejected') throw new ReportError(400, 'decision 是 adopted、rejected 或 null');
  const r = await env.DB.prepare("UPDATE woof_builds SET decision = ?, updated_at = ? WHERE id = ? AND removed = 0 AND world = 'earth'").bind(d, now, id).run();
  return (r.meta?.changes ?? 0) > 0;
}
