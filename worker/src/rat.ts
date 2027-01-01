/**
 * 小遊戲的成績、順幣、排行榜：「滅鼠行動」（rat-rules.ts）、「守住果菜市場」（2027-01-01，td-sim.ts）同一套，一關一個 stage（GAMES）。
 * 「滅鼠行動」（2026-12-28 使用者說「幫我提供順幣獎勵 但盡量避免刷順幣 並提供排行榜」）。
 * 規則、分數在 web/src/rat-rules.ts、td-sim.ts（網頁和這裡同一份）。
 *
 * 避免刷順幣：
 * - 開始的時候跟伺服器要一場（鼠洞在哪是伺服器的種子決定的），結束送來「幾秒的時候做了什麼」，分數由這裡重算；
 *   跑太快、老鼠太多、從開始到現在還沒過那麼久的都不算，一場只能送一次
 * - 順幣只給過關的：每人每關第一次 FIRST_COINS 枚，之後每週第一次 WEEK_COINS 枚；重玩只比分數
 * - 同一個網路一天最多 COINS_PER_IP_DAY 次拿得到（一直清掉瀏覽器資料重玩），全部的人一週最多 COINS_PER_WEEK 枚
 * - 每週前三名星期一結算：這週至少 PRIZE_PLAYERS 個人玩過才發、要登入帳號（一個人開好幾個瀏覽器佔不滿前三名）
 */
import type { Env } from './env';
import { ReportError } from './reports';
import { giveCard, taipeiDayStart } from './cards';
import minquan60 from '../../web/src/rat-stages/minquan60.json';
import market from '../../web/src/td-stages/market.json';
import { TD_OPEN, TD_TITLE } from '../../web/src/td-rules';
import { FASTEST, judgeTd, WAVES } from '../../web/src/td-sim';
import {
  COINS_PER_IP_DAY,
  COINS_PER_WEEK,
  FIRST_COINS,
  type GamePrize,
  judgeRun,
  PRIZE_PLAYERS,
  PRIZES,
  RAT_OPEN,
  RAT_STAGES,
  type RatBoard,
  type RatRow,
  type RatStage,
  type RatStageId,
  WEEK_COINS,
  weekOf,
  weekStart,
} from '../../web/src/rat-rules';

export const STAGE_DATA: Record<RatStageId, RatStage> = { minquan60 };

/** 重算出來的成績：分數、過關了嗎、遊戲裡幾秒 */
interface GameResult {
  score: number;
  clear: boolean;
  sec: number;
}
interface Game {
  title: string;
  open: boolean;
  /** 照紀錄重算；不合理的是原因（字串） */
  judge: (seed: number, log: unknown) => GameResult | string;
  /** 抓到幾隻、打掉幾個（只是記著） */
  count: (r: GameResult) => number;
  /** 可以開幾倍速：遊戲裡的時間最快是真的時間的幾倍 */
  speed: number;
  /** 沒過關的說明 */
  miss: string;
  /** 第一次過關的收集卡、寫在哪裡拿到的 */
  card?: { id: 'rat'; place: string };
}
export const GAMES: Readonly<Record<string, Game>> = {
  ...Object.fromEntries(
    (Object.keys(RAT_STAGES) as RatStageId[]).map((id): [string, Game] => [
      id,
      { title: '滅鼠行動', open: RAT_OPEN, judge: (seed, log) => judgeRun(STAGE_DATA[id], seed, log), count: (r) => (r as { rats?: number }).rats ?? 0, speed: 1, miss: '三回合都過關才有順幣', card: { id: 'rat', place: RAT_STAGES[id].name } },
    ]),
  ),
  market: { title: TD_TITLE, open: TD_OPEN, judge: (seed, log) => judgeTd(market, seed, log), count: (r) => (r as { kills?: number }).kills ?? 0, speed: FASTEST, miss: `${WAVES} 波都守住才有順幣` },
};
/** 一台、同一個網路一小時最多開幾場（2026-12-29 開放給大家，換裝置代碼一直開也擋得住），一場多久以內要送成績（秒） */
export const RUNS_PER_HOUR = 40;
export const RUNS_PER_IP_HOUR = 200;
export const RUN_TTL = 3600;
/** 排行榜列幾名 */
export const BOARD_ROWS = 20;

export interface RatPlayer {
  dev: string | null;
  ip: string;
  admin: boolean;
}
const stageOf = (raw: unknown, p: { admin: boolean }): string => {
  if (typeof raw !== 'string' || !Object.prototype.hasOwnProperty.call(GAMES, raw)) throw new ReportError(404, '沒有這一關');
  if (!GAMES[raw].open && !p.admin) throw new ReportError(403, `「${GAMES[raw].title}」還沒開放`);
  return raw;
};
const need = (dev: string | null): string => {
  if (!dev) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  return dev;
};

/** 開始一場 */
export async function startRat(env: Env, body: unknown, p: RatPlayer, now: number): Promise<{ run: string; seed: number }> {
  const stage = stageOf((body as { stage?: unknown } | null)?.stage, p);
  const dev = need(p.dev);
  const [n, ip] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM rat_runs WHERE device_id = ? AND created_at > ?').bind(dev, now - 3600).first<{ n: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM rat_runs WHERE ip_hash = ? AND created_at > ?').bind(p.ip, now - 3600).first<{ n: number }>(),
  ]);
  if ((n?.n ?? 0) >= RUNS_PER_HOUR || (ip?.n ?? 0) >= RUNS_PER_IP_HOUR) throw new ReportError(429, '玩太多場了，休息一下再來');
  const run = crypto.randomUUID();
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
  await env.DB.prepare('INSERT INTO rat_runs (id, device_id, ip_hash, stage, seed, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(run, dev, p.ip, stage, seed, now).run();
  return { run, seed };
}

/** 每個人最好的一場（同分的先達到的在前面）；week 是 null 的是全部 */
const best = (week: number | null): string => `SELECT device_id, MAX(score) AS score, MAX(clear) AS clear, MIN(ended_at) AS at FROM rat_runs r
  WHERE stage = ?1 AND score > 0 ${week === null ? '' : 'AND week = ?2'}
    AND NOT EXISTS (SELECT 1 FROM rat_runs o WHERE o.device_id = r.device_id AND o.stage = r.stage AND o.score > r.score ${week === null ? '' : 'AND o.week = r.week'})
  GROUP BY device_id`;

async function rowsOf(env: Env, stage: string, week: number | null, dev: string | null): Promise<RatRow[]> {
  const r = await env.DB.prepare(
    `SELECT b.device_id AS dev, b.score, b.clear, a.nickname AS name FROM (${best(week)}) b LEFT JOIN accounts a ON a.id = b.device_id AND a.nickname_checked = 1 ORDER BY b.score DESC, b.at LIMIT ${BOARD_ROWS}`,
  )
    .bind(...(week === null ? [stage] : [stage, week]))
    .all<{ dev: string; score: number; clear: number; name: string | null }>();
  return r.results.map((x, i) => ({ rank: i + 1, name: x.name, score: x.score, clear: !!x.clear, me: x.dev === dev }));
}

/** 拿過第一次過關、這週過關的順幣了嗎 */
async function gotCoins(env: Env, stage: string, dev: string, week: number): Promise<{ first: boolean; week: boolean }> {
  const r = await env.DB.prepare("SELECT reason FROM item_grants WHERE device_id = ? AND item = 'coin' AND reason IN (?, ?)").bind(dev, `rat:${stage}:first`, `rat:${stage}:w${week}`).all<{ reason: string }>();
  const has = (s: string): boolean => r.results.some((x) => x.reason === s);
  // 第一次過關的那週不另外給
  const first = has(`rat:${stage}:first`);
  const firstWeek = first ? await env.DB.prepare('SELECT 1 AS n FROM rat_runs WHERE device_id = ? AND stage = ? AND week = ? AND coins >= ?').bind(dev, stage, week, FIRST_COINS).first<{ n: number }>() : null;
  return { first, week: has(`rat:${stage}:w${week}`) || !!firstWeek };
}

/** 排行榜：這週、全部，各前 BOARD_ROWS 名 */
export async function ratBoard(env: Env, rawStage: unknown, p: RatPlayer & { account?: boolean }, now: number): Promise<RatBoard> {
  const stage = stageOf(rawStage, p);
  const week = weekOf(now);
  const [w, all, n, got] = await Promise.all([
    rowsOf(env, stage, week, p.dev),
    rowsOf(env, stage, null, p.dev),
    env.DB.prepare('SELECT COUNT(DISTINCT device_id) AS n FROM rat_runs WHERE stage = ? AND week = ? AND score > 0').bind(stage, week).first<{ n: number }>(),
    p.dev ? gotCoins(env, stage, p.dev, week) : { first: false, week: false },
  ]);
  return { week: w, all, players: n?.n ?? 0, ends: weekStart(week + 1), got, account: !!p.account };
}

/** 給 n 枚順幣（一枚一筆，reason 第二枚起加 :2、:3…；同一個原因只給一次）；回傳這次給了幾枚 */
async function grant(env: Env, dev: string, reason: string, n: number, now: number): Promise<number> {
  const r = await env.DB.prepare(
    `WITH RECURSIVE n(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < ?1)
     INSERT OR IGNORE INTO item_grants (device_id, item, reason, created_at) SELECT ?2, 'coin', ?3 || CASE WHEN k = 1 THEN '' ELSE ':' || k END, ?4 FROM n
      WHERE NOT EXISTS (SELECT 1 FROM item_grants i WHERE i.device_id = ?2 AND i.item = 'coin' AND i.reason = ?3)`,
  )
    .bind(n, dev, reason, now)
    .run();
  return r.meta?.changes ?? 0;
}

const coinsOf = async (env: Env, dev: string): Promise<number> =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL").bind(dev).first<{ n: number }>())?.n ?? 0;

/** 送成績：重算分數、照規則給順幣，回傳這週第幾名 */
export async function finishRat(env: Env, body: unknown, p: RatPlayer & { account?: boolean }, now: number): Promise<GameResult & GamePrize> {
  const dev = need(p.dev);
  const b = (body ?? {}) as { run?: unknown; log?: unknown };
  if (typeof b.run !== 'string' || !/^[0-9a-f-]{36}$/.test(b.run)) throw new ReportError(400, '沒有這一場');
  const run = await env.DB.prepare('SELECT device_id, stage, seed, created_at, ended_at FROM rat_runs WHERE id = ?').bind(b.run).first<{ device_id: string; stage: string; seed: number; created_at: number; ended_at: number | null }>();
  if (!run || run.device_id !== dev) throw new ReportError(400, '沒有這一場');
  const stage = stageOf(run.stage, p);
  if (run.ended_at) throw new ReportError(400, '這一場的成績已經送過了');
  if (now - run.created_at > RUN_TTL) throw new ReportError(400, '這一場放太久了，成績不算');
  const game = GAMES[stage];
  const r = game.judge(run.seed, b.log);
  if (typeof r === 'string') throw new ReportError(400, `這一場的成績不算：${r}`);
  // 遊戲裡的時間不會比真的時間長（伺服器只記到秒，多給 2 秒）
  if (r.sec / game.speed > now - run.created_at + 2) throw new ReportError(400, '這一場的成績不算：時間不對');
  const week = weekOf(now);
  const before = await env.DB.prepare('SELECT MAX(score) AS n FROM rat_runs WHERE device_id = ? AND stage = ? AND week = ?').bind(dev, stage, week).first<{ n: number | null }>();
  // 先標成送過了（同時送兩次只有一次算）
  const done = await env.DB.prepare('UPDATE rat_runs SET ended_at = ?, week = ?, score = ?, clear = ?, rats = ?, sec = ? WHERE id = ? AND ended_at IS NULL').bind(now, week, r.score, r.clear ? 1 : 0, game.count(r), r.sec, b.run).run();
  if (!done.meta.changes) throw new ReportError(400, '這一場的成績已經送過了');
  let [coins, why]: [number, string | undefined] = [0, undefined];
  const got = await gotCoins(env, stage, dev, week);
  if (!r.clear) why = game.miss;
  else if (got.week) why = '這週過關的順幣已經拿過了，下星期一再來';
  else {
    const want = got.first ? WEEK_COINS : FIRST_COINS;
    const [ip, sum] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n FROM rat_runs WHERE ip_hash = ? AND ended_at >= ? AND coins > 0').bind(p.ip, taipeiDayStart(now)).first<{ n: number }>(),
      env.DB.prepare('SELECT COALESCE(SUM(coins), 0) AS n FROM rat_runs WHERE stage = ? AND week = ? AND coins > 0').bind(stage, week).first<{ n: number }>(),
    ]);
    if ((ip?.n ?? 0) >= COINS_PER_IP_DAY) why = `同一個網路一天最多 ${COINS_PER_IP_DAY} 次拿得到順幣，明天再來`;
    else if ((sum?.n ?? 0) + want > COINS_PER_WEEK) why = '這週的順幣發完了，下星期一再來';
    else {
      coins = await grant(env, dev, `rat:${stage}:${got.first ? `w${week}` : 'first'}`, want, now);
      if (coins) await env.DB.prepare('UPDATE rat_runs SET coins = ? WHERE id = ?').bind(coins, b.run).run();
    }
  }
  // 第一次過關有一張收集卡（No.004；順幣發完了、同一個網路拿太多次的照樣有）
  const card = r.clear && game.card ? await giveCard(env, dev, game.card.id, game.card.place, now) : undefined;
  const board = await ratBoard(env, stage, p, now);
  const mine = Math.max(r.score, before?.n ?? 0);
  const above = await env.DB.prepare('SELECT COUNT(DISTINCT device_id) AS n FROM rat_runs WHERE stage = ? AND week = ? AND score > ? AND device_id <> ?').bind(stage, week, mine, dev).first<{ n: number }>();
  return { ...r, coins, why, card, have: await coinsOf(env, dev), rank: board.week.find((x) => x.me)?.rank ?? (above?.n ?? 0) + 1, best: r.score > (before?.n ?? 0), board };
}

/** 上一週的前三名發順幣（每小時的排程）：一關一週只發一次；有登入帳號的才發，人太少的那週不發 */
export async function settleRat(env: Env, now: number): Promise<number> {
  const week = weekOf(now) - 1;
  let gave = 0;
  for (const stage of Object.keys(GAMES).filter((k) => GAMES[k].open)) {
    const n = (await env.DB.prepare('SELECT COUNT(DISTINCT device_id) AS n FROM rat_runs WHERE stage = ? AND week = ? AND score > 0').bind(stage, week).first<{ n: number }>())?.n ?? 0;
    const first = await env.DB.prepare('INSERT OR IGNORE INTO rat_weeks (stage, week, settled_at, players) VALUES (?, ?, ?, ?)').bind(stage, week, now, n).run();
    if (!first.meta.changes || n < PRIZE_PLAYERS) continue;
    const top = await env.DB.prepare(`SELECT b.device_id AS dev, a.id AS account FROM (${best(week)}) b LEFT JOIN accounts a ON a.id = b.device_id ORDER BY b.score DESC, b.at LIMIT ${PRIZES.length}`).bind(stage, week).all<{ dev: string; account: string | null }>();
    for (const [i, x] of top.results.entries()) if (x.account) gave += await grant(env, x.dev, `rat:${stage}:w${week}:top${i + 1}`, PRIZES[i], now);
  }
  return gave;
}

/** IP 的雜湊超過保存期限的清掉；沒玩完的一天後刪掉；30 天前的只留每個人最好的一場（排行榜「全部」要用） */
export async function purgeRat(env: Env, now: number, cutoff: number): Promise<number> {
  const r = await env.DB.batch([
    env.DB.prepare('UPDATE rat_runs SET ip_hash = NULL WHERE created_at < ? AND ip_hash IS NOT NULL').bind(cutoff),
    env.DB.prepare('DELETE FROM rat_runs WHERE created_at < ? AND ended_at IS NULL').bind(now - 86400),
    env.DB.prepare('DELETE FROM rat_runs WHERE ended_at < ? AND EXISTS (SELECT 1 FROM rat_runs o WHERE o.device_id = rat_runs.device_id AND o.stage = rat_runs.stage AND (o.score > rat_runs.score OR (o.score = rat_runs.score AND o.rowid < rat_runs.rowid)))').bind(cutoff),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}
