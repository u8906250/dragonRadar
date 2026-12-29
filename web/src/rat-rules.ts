/**
 * 小遊戲「滅鼠行動」的規則（2026-12-28 使用者說「幫我想一個解決台北鼠患的遊戲 例如在3D地圖裡面到鼠患的地放 類似CS的方式消滅老鼠」、
 * 「幫我提供順幣獎勵 但盡量避免刷順幣 並提供排行榜」）。伺服器（worker/src/rat.ts）和網頁（rat-sim.ts、rat-game3d.ts）用同一份：
 * 這裡沒有 DOM、three.js。
 * - 一場 3 回合：把這一回合的鼠洞全部封起來、老鼠剩不到兩成就過關；光打老鼠不會贏（洞沒封會一直跑出來）
 * - 分數由伺服器照網頁送來的紀錄（幾秒的時候抓到什麼、封了哪個洞）重算，合不合理也在這裡檢查：洞的位置是伺服器給的種子決定的，
 *   從上一個洞跑過去要多久、封要多久算得出來，太快的不算
 */

/** 大家都能玩了嗎（2026-12-29 使用者說「可以開放遊戲」；關掉的話只有管理者看得到、玩得到） */
export const RAT_OPEN = true;

export type RatStageId = 'minquan60';
export const RAT_STAGES: Record<RatStageId, { name: string; issue: number }> = {
  // issue：公民雷達上的那則市政問題
  minquan60: { name: '民權東路三段60巷', issue: 2673 },
};
export const isRatStage = (s: unknown): s is RatStageId => typeof s === 'string' && Object.prototype.hasOwnProperty.call(RAT_STAGES, s);

/** web/src/rat-stages/<關>.json（gen-rat-stage.py）；座標是公尺 [往東, 往北]，跟 3D 街道同一個原點 */
export interface RatStage {
  v: number;
  /** 關卡中間 */
  c: number[];
  /** 走得到的方框：西、南、東、北 */
  box: number[];
  /** 一開始站哪、面向哪（度） */
  start: number[];
  /** 圍欄：東1,北1,東2,北2 */
  fence: number[][];
  /** 走得到的格子：幾格寬、幾格高（1 公尺一格），一格一個位元（base64，從西南角一列一列往北） */
  size: number[];
  walk: string;
  /** 鼠洞、垃圾可以放的地方：東,北,牆往外的方向 */
  holes: number[][];
  trash: number[][];
  /** 牆上的水管：兩頭、牆往外的方向 */
  pipes: number[][];
}

export const ROUNDS = 3;
/** 一回合幾秒 */
export const ROUND_S = 120;
/** 每一回合幾個鼠洞、幾堆垃圾、一開始幾隻老鼠、一個洞幾秒跑出一隻 */
export const ROUND_HOLES = [2, 3, 4] as const;
export const ROUND_TRASH = [2, 2, 3] as const;
export const ROUND_RATS = [4, 6, 8] as const;
export const ROUND_EVERY = [9, 8, 7] as const;
/** 附近有垃圾的洞跑出來的速度（秒數乘這個） */
export const TRASH_RUSH = 0.6;
/** 封一個洞、收一堆垃圾要按幾秒；買了快手鐵網封洞的秒數 */
export const SEAL_S = 4;
export const SEAL_FAST_S = 3;
export const BAG_S = 2;
/** 跑多快（公尺／秒）；買了跑鞋快幾倍 */
export const RUN_MPS = 5.2;
export const SHOES = 1.15;
/** 站在洞、垃圾多近可以動手（公尺） */
export const REACH_M = 2.2;
/** 老鼠同時最多幾隻 */
export const MAX_RATS = 22;
/** 剩這個比例以下（跟這回合最多的時候比）才算過關 */
export const LEFT_SHARE = 0.2;

/** 分數：抓一隻溝鼠、屋頂鼠（一回合只算前 RATS_COUNTED 隻，不能放著洞不封一直打），封洞、收垃圾，過關、剩下的每一秒 */
export const POINTS = { sewer: 5, roof: 8, hole: 100, trash: 40, clear: 200, second: 10 } as const;
export const RATS_COUNTED = 30;

/** 用種子洗牌出來的亂數（mulberry32），伺服器和網頁算出來一樣 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 這一場第 round 回合（0 起）用哪幾個洞、哪幾堆垃圾（candidates 的第幾個）：照種子洗牌，靠得太近的跳過 */
export function roundSpots(stage: Pick<RatStage, 'holes' | 'trash'>, seed: number, round: number): { holes: number[]; trash: number[] } {
  const rand = rng(seed + round * 7919);
  const pick = (list: number[][], n: number, avoid: number[][], gap: number): number[] => {
    const order = list.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const out: number[] = [];
    // 先挑離得開的，不夠再放寬
    for (const g of [gap, gap / 2, 0])
      for (const i of order) {
        if (out.length >= n) break;
        if (out.includes(i)) continue;
        const far = (q: number[], m: number): boolean => Math.hypot(q[0] - list[i][0], q[1] - list[i][1]) >= m;
        if (out.every((k) => far(list[k], g)) && avoid.every((q) => far(q, g ? 3 : 0))) out.push(i);
      }
    return out;
  };
  const holes = pick(stage.holes, ROUND_HOLES[round], [], 24);
  return { holes, trash: pick(stage.trash, ROUND_TRASH[round], holes.map((i) => stage.holes[i]), 18) };
}

/** 一回合的紀錄：t 用了幾個 0.1 秒、ok 過關了嗎、e 發生的事「0.1 秒數+代號[第幾個]」用逗號隔開（s 溝鼠、r 屋頂鼠、h 封洞、g 收垃圾） */
export interface RoundLog {
  t: number;
  ok: 0 | 1;
  e: string;
}
export interface RatResult {
  score: number;
  /** 三回合都過關 */
  clear: boolean;
  /** 過了幾回合 */
  rounds: number;
  rats: number;
  holes: number;
  trash: number;
  /** 用了幾秒 */
  sec: number;
}

/** 這一回合到 sec 秒為止，最多可能出現過幾隻老鼠（檢查用，寬一點） */
export const mostRats = (round: number, sec: number): number => ROUND_RATS[round] + ROUND_HOLES[round] * (1 + Math.ceil(sec / (ROUND_EVERY[round] * TRASH_RUSH * 0.75)));

/** 一回合幾分（剩幾秒照 t 算） */
export function roundScore(r: { rats: { sewer: number; roof: number }; holes: number; trash: number; ok: boolean; t: number }): number {
  // 一回合只算前 RATS_COUNTED 隻：屋頂鼠分數高，先算屋頂鼠
  const roof = Math.min(r.rats.roof, RATS_COUNTED);
  const sewer = Math.min(r.rats.sewer, RATS_COUNTED - roof);
  const left = Math.max(0, Math.floor(ROUND_S - r.t / 10));
  return roof * POINTS.roof + sewer * POINTS.sewer + r.holes * POINTS.hole + r.trash * POINTS.trash + (r.ok ? POINTS.clear + left * POINTS.second : 0);
}

const EVENT = /^(\d{1,4})([srhg])(\d{1,2})?$/;
/** 檢查一場的紀錄、算分數；不合理的回傳原因（字串） */
export function judgeRun(stage: Pick<RatStage, 'holes' | 'trash' | 'start'>, seed: number, log: unknown): RatResult | string {
  if (!Array.isArray(log) || log.length < 1 || log.length > ROUNDS) return '回合數不對';
  const out: RatResult = { score: 0, clear: false, rounds: 0, rats: 0, holes: 0, trash: 0, sec: 0 };
  for (let k = 0; k < log.length; k++) {
    const r = log[k] as Partial<RoundLog> | null;
    if (!r || typeof r.t !== 'number' || !Number.isInteger(r.t) || r.t < 0 || r.t > ROUND_S * 10 + 5 || (r.ok !== 0 && r.ok !== 1) || typeof r.e !== 'string' || r.e.length > 1500) return '紀錄的格式不對';
    // 沒過關就結束了，後面不會再有回合
    if (k > 0 && out.rounds < k) return '前一回合沒過關';
    const spots = roundSpots(stage, seed, k);
    const done = { h: new Set<number>(), g: new Set<number>() };
    const rats = { sewer: 0, roof: 0 };
    let last = 0;
    // 上一次動手在哪、什麼時候做完（第一回合從起點開始；之後的回合從哪裡開始不知道，不檢查第一個）
    let at: { p: number[]; t: number } | null = k === 0 ? { p: stage.start, t: 0 } : null;
    for (const s of r.e ? r.e.split(',') : []) {
      const m = EVENT.exec(s);
      if (!m) return '紀錄的格式不對';
      const t = Number(m[1]);
      if (t < last || t > r.t) return '時間順序不對';
      last = t;
      if (m[2] === 's' || m[2] === 'r') {
        if (m[3] !== undefined) return '紀錄的格式不對';
        rats[m[2] === 's' ? 'sewer' : 'roof']++;
        if (rats.sewer + rats.roof > mostRats(k, t / 10)) return '老鼠太多了';
        continue;
      }
      const kind = m[2] as 'h' | 'g';
      const i = Number(m[3]);
      if (m[3] === undefined || !(kind === 'h' ? spots.holes : spots.trash).includes(i) || done[kind].has(i)) return kind === 'h' ? '沒有這個鼠洞' : '沒有這堆垃圾';
      done[kind].add(i);
      const p = (kind === 'h' ? stage.holes : stage.trash)[i];
      const work = kind === 'h' ? SEAL_FAST_S : BAG_S;
      // 離得到就能動手（兩邊各 REACH_M），直線最快跑過去要幾秒
      const run = at ? Math.max(0, Math.hypot(p[0] - at.p[0], p[1] - at.p[1]) - 2 * REACH_M) / (RUN_MPS * SHOES) : 0;
      if (t / 10 < (at?.t ?? 0) + run + work - 0.35) return '動作太快了';
      at = { p, t: t / 10 };
    }
    if (r.ok && done.h.size < ROUND_HOLES[k]) return '鼠洞還沒封完';
    out.score += roundScore({ rats, holes: done.h.size, trash: done.g.size, ok: !!r.ok, t: r.t });
    out.rats += rats.sewer + rats.roof;
    out.holes += done.h.size;
    out.trash += done.g.size;
    out.sec += r.t / 10;
    if (r.ok) out.rounds++;
  }
  out.sec = Math.round(out.sec * 10) / 10;
  out.clear = out.rounds === ROUNDS;
  return out;
}

// ---- 順幣（2026-12-28 使用者說「幫我提供順幣獎勵 但盡量避免刷順幣」）----

/** 第一次過關、之後每週第一次過關，給幾枚順幣 */
export const FIRST_COINS = 3;
export const WEEK_COINS = 1;
/** 每週排行榜前三名（星期一 0 點結算）；這週至少幾個人玩過才發，要有登入帳號才拿得到 */
export const PRIZES = [5, 3, 2] as const;
export const PRIZE_PLAYERS = 5;
/** 同一個網路一天最多幾次過關拿得到順幣、全部的人一週最多發幾枚（不含前三名） */
export const COINS_PER_IP_DAY = 3;
export const COINS_PER_WEEK = 300;

/** 台灣時間的第幾週（星期一 0 點換週）、那一週開始的時間（秒） */
export const weekOf = (sec: number): number => Math.floor((Math.floor((sec + 8 * 3600) / 86400) + 3) / 7);
export const weekStart = (week: number): number => (week * 7 - 3) * 86400 - 8 * 3600;

export interface RatRow {
  rank: number;
  name: string | null;
  score: number;
  clear: boolean;
  /** 你自己 */
  me: boolean;
}
export interface RatBoard {
  week: RatRow[];
  all: RatRow[];
  /** 這週幾個人玩過 */
  players: number;
  /** 這週什麼時候結算（秒） */
  ends: number;
  /** 這週的過關順幣拿過了嗎、第一次過關的拿過了嗎 */
  got: { first: boolean; week: boolean };
  /** 登入帳號了嗎（前三名的獎勵要帳號） */
  account: boolean;
}
export interface RatFinish extends RatResult {
  /** 這次拿到幾枚順幣；沒拿到的原因 */
  coins: number;
  why?: string;
  /** 這次第一次過關拿到的收集卡（No.004，cards.ts） */
  card?: { card: string; place: string; at: number; serial: number };
  /** 現在總共幾枚 */
  have: number;
  /** 這週第幾名；破了自己這週的紀錄嗎 */
  rank: number;
  best: boolean;
  board: RatBoard;
}
