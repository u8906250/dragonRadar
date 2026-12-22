/**
 * 市政小幫手的建議（2026-12-22 使用者說「可以詢問 市政小幫手 有什麼建議」，選了：自己打問題、大家都看得到、一次 1 枚順幣）：
 * 對公民雷達的一則市政問題打字問，Claude 讀過問題、原貼文、後續進度後用文字回答 2～3 個建議（行政流程、法規這種蓋不出來的也能問）。
 * 問題先審核（Workers AI，跟市政提案一樣），回答好就公開；大家 1～5 顆星評分（自己問的不能評），管理員最後決定採用、不採用，
 * 採用別人問的給那個人 ADOPT_COINS 枚順幣。跟建造小幫手共用每個月的額度（woof_spend、MONTH_CAP），管理員問不用順幣
 */
import Anthropic from '@anthropic-ai/sdk';
import { classify, MODERATION_LABEL } from './bottles';
import { ADOPT_COINS, grantAdopted, parseDecision, type Decision } from './civicProposals';
import type { Env } from './env';
import { claudeDownReason, noteClaude } from './extract';
import { pushAdmins } from './push';
import { ReportError } from './reports';
import { costOf, monthOf, NO_PLACE_LATER, PRICE, reserve, spend } from './woofBuilder';
import type { Who } from './woofbuilds';

const MODEL = 'claude-opus-5-5';
/** 問一次幾枚順幣（使用者選的） */
export const ADVICE_COINS = 1;
const MAX_TOKENS = 8000;
export const QUESTION_MAX = 300;
/** 一台一天最多問幾次（順幣夠也一樣，免得把大家共用的額度用掉）、一則市政問題最多幾個回答 */
export const ADVICE_PER_DAY = 10;
export const ADVICE_PER_ISSUE = 40;
/** 想多久沒回來算中斷（秒）：順幣退回 */
const STALE = 5 * 60;

export interface AdviceItem {
  title: string;
  detail: string;
  /** 是不是能在 3D 街道上蓋出來看的東西（可以接著請他蓋提案） */
  build: boolean;
}
export interface CivicAdvice {
  id: number;
  issue: number;
  question: string;
  status: 'think' | 'done';
  items: AdviceItem[];
  /** 整體的一句話（沒有建議時說為什麼） */
  note: string;
  public: boolean;
  decision: Decision | null;
  stars: number;
  votes: number;
  myStars?: number;
  /** 自己問的（管理員：管理員問的） */
  mine?: true;
  /** 只有管理員看得到：別人用順幣問的 */
  asked?: true;
  /** 只有管理員看得到：這次花了多少美元 */
  usd?: number;
  at: number;
}

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, detail: { type: 'string' }, build: { type: 'boolean' } },
        required: ['title', 'detail', 'build'],
        additionalProperties: false,
      },
    },
    note: { type: 'string' },
  },
  required: ['items', 'note'],
  additionalProperties: false,
};

const SYSTEM = `你是「活動雷達」公民雷達的市政小幫手。市民在公民雷達回報台北市的市政問題（某個地點的設施、交通、環境，也有社會福利、行政流程這類沒有具體地點的），會打字問你有什麼解決的建議。你的回答會公開給大家看、評分，管理員最後決定採不採用。

怎麼回答：
- 用繁體中文（台灣用語），口氣友善、就事論事。
- 給 2～3 個建議，照最可行的排在前面。每個建議一個短標題（20 字以內）和說明（150 字以內）：誰（哪個局處、區公所、里辦公處、議員服務處、民眾自己）可以做什麼、怎麼做，台北市或台灣現在就做得到的事。
- 回答市民問的那件事；問的跟這則市政問題無關、或不是在問建議的，items 給空陣列，note 用一句話說明。
- 只根據市民的回報、後續進度和一般常識。不確定的法規條號、金額、統計數字、單位名稱不要寫，改寫「可以向某某確認」；不要編造新聞、官員說法、已經有的政策。
- 不評論政黨、選舉、政治人物，不怪罪個人（承辦人員也不點名、不猜是誰）。
- 回報裡有個人遭遇的（例如過世、生病、受傷的人），不寫出他們的姓名或認得出是誰的細節，語氣尊重。
- build：這個建議是不是能在 3D 的街道上蓋出來看的實體東西（設施、植栽、座椅、遮蔭、照明、標線、無障礙坡道…）；行政流程、法規、宣導、人力這種填 false。
- note：一句話總結（40 字以內），可以留空字串。`;

const today = (now: number): string => new Date((now + 8 * 3600) * 1000).toISOString().slice(0, 10);
const cut = (s: string, n: number): string => [...s.replace(/\s+/g, ' ').trim()].slice(0, n).join('');

// ---- 問 Claude（測試換成假的）
export type AdviceAsk = (env: Env, system: string, user: string) => Promise<Pick<Anthropic.Message, 'content' | 'stop_reason' | 'usage'>>;
const askClaude: AdviceAsk = async (env, system, user) => {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set');
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 3 * 60_000 });
  return client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system,
    messages: [{ role: 'user', content: user }],
  });
};

/** 問的問題先審核（只用 Workers AI）：回傳為什麼不行，null 是可以 */
const CHECK_PROMPT = `你是「活動雷達」公民雷達的內容審核員。訪客會針對台北市的某一個市政問題（人行道、交通、環境、社會福利、行政流程等），打字問市政小幫手有什麼解決的建議，問題和回答會公開給大家看。判斷訪客的問題能不能公開。

大部分都應該允許，category 填 none：各種解決方法的問題、批評現在做法或政府的、問怎麼申請怎麼陳情的、寫得不清楚或很短的。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- attack：用來嘲諷、辱罵、詛咒真實的某個人或團體的
- sexual：性器官、性行為、性暗示
- hate：仇恨、歧視、血腥殘忍
- privacy：寫了某個具體個人的電話、帳號、住家地址、身分證字號

拿不準就填 none。

只輸出 JSON：{"category": "none" 或 "attack" 或 "sexual" 或 "hate" 或 "privacy", "reason": "不是 none 時用一句話說明；none 時空字串"}`;
export type AdviceCheck = (env: Env, text: string) => Promise<string | null>;
export const checkQuestion: AdviceCheck = async (env, text) => {
  const v = await classify(env, CHECK_PROMPT, `訪客問：「${text}」`, ['none', 'attack', 'sexual', 'hate', 'privacy']);
  if (!v) throw new ReportError(503, '暫時沒辦法確認能不能問，請稍後再試');
  return v.allowed ? null : v.category === 'sexual' ? '色情' : (MODERATION_LABEL[v.category] ?? '內容不適合');
};

/** 一則市政問題（公民雷達上還在的、沒併進別則的） */
interface IssueRow {
  id: number;
  title: string;
  place_text: string;
  extra: string | null;
  post_id: string;
  text: string;
}
async function issueOf(env: Env, id: number): Promise<IssueRow | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return env.DB.prepare(
    "SELECT e.id, e.title, e.place_text, e.extra, e.post_id, p.text FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id = ? AND e.kind = 'store' AND e.merged_into IS NULL AND e.status IN ('upcoming', 'active') AND p.module = 'party'",
  )
    .bind(id)
    .first<IssueRow>();
}
const extraOf = (s: string | null): Record<string, unknown> => {
  try {
    const v = s ? (JSON.parse(s) as unknown) : null;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** 給 Claude 看的：問題、原貼文、後續進度、3D 裡的提案、之前回答過的、這次問的 */
async function promptOf(env: Env, e: IssueRow, question: string, now: number): Promise<string> {
  const x = extraOf(e.extra);
  const [updates, builds, before] = await Promise.all([
    env.DB.prepare("SELECT title, posted_at FROM issue_updates WHERE status = 'approved' AND (event_id = ? OR (post_id = ? AND place_key = ?)) ORDER BY posted_at DESC LIMIT 5")
      .bind(e.id, e.post_id, e.place_text.replace(/\s+/g, ''))
      .all<{ title: string; posted_at: number }>(),
    env.DB.prepare("SELECT name, note FROM woof_builds WHERE removed = 0 AND world = 'earth' AND issue_id = ? AND public = 1 AND (decision IS NULL OR decision != 'rejected') ORDER BY id DESC LIMIT 5")
      .bind(e.id)
      .all<{ name: string; note: string }>(),
    env.DB.prepare("SELECT question, answer FROM civic_advice WHERE issue_id = ? AND removed = 0 AND status = 'done' AND public = 1 AND (decision IS NULL OR decision != 'rejected') ORDER BY id DESC LIMIT 6")
      .bind(e.id)
      .all<{ question: string; answer: string | null }>(),
  ]);
  const noPlace = x.no_place === true;
  const titles = (a: string | null): string => {
    try {
      return ((JSON.parse(a ?? '{}') as { items?: Array<{ title?: unknown }> }).items ?? []).map((i) => String(i.title ?? '')).filter(Boolean).join('、');
    } catch {
      return '';
    }
  };
  return [
    `今天是 ${today(now)}。`,
    `市政問題 #${e.id}：「${e.title}」\n地點：${noPlace ? '貼文沒寫具體地點' : e.place_text}`,
    `市民回報的貼文（原文）：「${cut(e.text, 1500)}」`,
    updates.results?.length ? `後續進度（新的在前）：\n${updates.results.map((u) => `- ${today(u.posted_at)} ${u.title}`).join('\n')}` : '還沒有後續進度。',
    builds.results?.length ? `大家在 3D 裡請小幫手蓋過的提案：\n${builds.results.map((b) => `- ${b.name}：${cut(b.note, 80)}`).join('\n')}` : '',
    before.results?.length ? `之前有人問過、你回答過的（可以參考，不要只是重複）：\n${before.results.map((b) => `- 「${cut(b.question, 60)}」→ ${titles(b.answer)}`).join('\n')}` : '',
    `市民問：「${question}」`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** 回答讀成建議（太長的切掉、最多 3 個）；讀不出來回傳 null */
function parseAnswer(res: Pick<Anthropic.Message, 'content'>): { items: AdviceItem[]; note: string } | null {
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  try {
    const v = JSON.parse(text) as { items?: unknown; note?: unknown };
    if (!Array.isArray(v.items)) return null;
    const items = v.items
      .flatMap((i: { title?: unknown; detail?: unknown; build?: unknown }) =>
        typeof i?.title === 'string' && typeof i.detail === 'string' && i.title.trim() ? [{ title: cut(i.title, 30), detail: cut(i.detail, 240), build: i.build === true }] : [],
      )
      .slice(0, 3);
    return { items, note: typeof v.note === 'string' ? cut(v.note, 120) : '' };
  } catch {
    return null;
  }
}

/** 想太久沒回來的（伺服器中斷）：當作沒問成，順幣退回 */
async function sweep(env: Env, now: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("UPDATE item_grants SET used_at = NULL, used_for = NULL WHERE used_for IN (SELECT 'advice:' || id FROM civic_advice WHERE status = 'think' AND updated_at < ?)").bind(now - STALE),
    env.DB.prepare("UPDATE civic_advice SET status = 'failed', reply = '中間斷掉了', updated_at = ? WHERE status = 'think' AND updated_at < ?").bind(now, now - STALE),
  ]);
}
/** 沒問成：記下原因、順幣退回 */
async function fail(env: Env, id: number, reply: string, now: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("UPDATE civic_advice SET status = 'failed', reply = ?, updated_at = ? WHERE id = ?").bind(reply, now, id),
    env.DB.prepare('UPDATE item_grants SET used_at = NULL, used_for = NULL WHERE used_for = ?').bind(`advice:${id}`),
  ]);
}
const coinsOf = async (env: Env, device: string): Promise<number> =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL").bind(device).first<{ n: number }>())?.n ?? 0;

/**
 * 問市政小幫手：{ issue, question }。who 是 null 的是管理員（不用順幣、不審核）；其他人一次 ADVICE_COINS 枚，先暫扣，沒問成退回。
 * 一直等到他回答完（網頁關掉也會做完，index.ts 用 waitUntil）；回傳回答好的建議
 */
export async function askAdvice(env: Env, raw: unknown, now: number, who: Who = null, ask: AdviceAsk = askClaude, check: AdviceCheck = checkQuestion): Promise<CivicAdvice> {
  const b = (raw ?? {}) as { issue?: unknown; question?: unknown };
  const question = typeof b.question === 'string' ? cut(b.question, QUESTION_MAX) : '';
  if (question.length < 2) throw new ReportError(400, '想問他什麼？');
  const e = await issueOf(env, Number(b.issue));
  if (!e) throw new ReportError(404, '找不到這則市政問題');
  if (typeof extraOf(e.extra).closed_at === 'number') throw new ReportError(400, '這則已經結案了');
  if (extraOf(e.extra).no_place === true) throw new ReportError(400, NO_PLACE_LATER);
  await sweep(env, now);
  if (who !== null) {
    const [mine, issueN] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n, SUM(status = 'think') AS busy FROM civic_advice WHERE device_id = ? AND created_at > ? AND status != 'failed'").bind(who, now - 86_400).first<{ n: number; busy: number | null }>(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM civic_advice WHERE issue_id = ? AND removed = 0 AND status != 'failed'").bind(e.id).first<{ n: number }>(),
    ]);
    if ((mine?.busy ?? 0) > 0) throw new ReportError(409, '他還在想你上一個問題');
    if ((mine?.n ?? 0) >= ADVICE_PER_DAY) throw new ReportError(429, `一天最多問 ${ADVICE_PER_DAY} 次，明天再來`);
    if ((issueN?.n ?? 0) >= ADVICE_PER_ISSUE) throw new ReportError(429, '這則已經有很多建議了，先看看大家問過的');
    const n = await coinsOf(env, who);
    if (n < ADVICE_COINS) throw new ReportError(400, `順幣不夠：問一次要 ${ADVICE_COINS} 枚，你現在有 ${n} 枚`);
    const bad = await check(env, question);
    if (bad) throw new ReportError(422, `這個問題不能問：${bad}`);
  }
  const user = await promptOf(env, e, question, now);
  // 最多會花多少：說明加問的，中文一個字大約一個 token（一定算多），輸出寫到上限
  const worst = Math.ceil((SYSTEM.length + user.length) * 1.3 * PRICE.input + MAX_TOKENS * PRICE.output);
  const month = monthOf(now);
  if (!(await reserve(env, month, worst))) throw new ReportError(402, '這個月的額度用完了，下個月再問');
  const cost = who === null ? 0 : ADVICE_COINS;
  const token = crypto.randomUUID();
  const enough = "(SELECT COUNT(*) FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL) >= ?";
  const [res] = await env.DB.batch<{ id: number }>([
    env.DB.prepare(
      `INSERT INTO civic_advice (issue_id, device_id, question, status, coins, micro, token, created_at, updated_at) SELECT ?, ?, ?, 'think', ?, ?, ?, ?, ?${cost ? ` WHERE ${enough}` : ''} RETURNING id`,
    ).bind(e.id, who, question, cost, worst, token, now, now, ...(cost ? [who, cost] : [])),
    ...(cost
      ? [
          env.DB.prepare(
            `UPDATE item_grants SET used_at = ?, used_for = 'advice:' || (SELECT id FROM civic_advice WHERE token = ?)
              WHERE id IN (SELECT id FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL ORDER BY id LIMIT ?) AND EXISTS (SELECT 1 FROM civic_advice WHERE token = ?)`,
          ).bind(now, token, who, cost, token),
        ]
      : []),
  ]);
  const id = res.results?.[0]?.id;
  if (!id) {
    await spend(env, month, -worst);
    throw new ReportError(400, `順幣不夠：問一次要 ${ADVICE_COINS} 枚`);
  }
  let answer: Pick<Anthropic.Message, 'content' | 'stop_reason' | 'usage'>;
  try {
    answer = await ask(env, SYSTEM, user);
  } catch (err) {
    console.warn('civic advice: claude failed', err);
    const credit = claudeDownReason(err) === 'credit';
    if (credit) await noteClaude(env, 'credit');
    await spend(env, month, -worst);
    await fail(env, id, credit ? '額度用完了' : '連不上', now);
    throw new ReportError(503, `小幫手${credit ? '的 Claude 額度用完了' : '現在連不上'}，${cost ? '順幣退回了，' : ''}晚一點再問`);
  }
  const used = costOf(answer.usage);
  await spend(env, month, used - worst);
  const got = answer.stop_reason === 'refusal' ? null : parseAnswer(answer);
  if (!got) {
    await fail(env, id, answer.stop_reason === 'refusal' ? '不能回答' : '回答讀不出來', now);
    throw new ReportError(422, `他沒辦法回答這個問題${cost ? '，順幣退回了' : ''}`);
  }
  // 有建議的就公開；沒有的（問的跟這則無關）只有問的人看得到
  const open = got.items.length > 0;
  await env.DB.prepare("UPDATE civic_advice SET status = 'done', answer = ?, public = ?, micro = ?, token = NULL, updated_at = ? WHERE id = ?").bind(JSON.stringify(got), open ? 1 : 0, used, now, id).run();
  await noteClaude(env, null);
  if (who !== null && open)
    await pushAdmins(env, { title: `有人問市政小幫手：「${cut(e.title, 20)}」`, body: `「${cut(question, 50)}」→ ${got.items.map((i) => i.title).join('、')}（在公民雷達的卡片看，最後由你決定採不採用）`, tag: 'civic-advice', url: './', renotify: true }, now).catch((err) =>
      console.warn('civic advice: push failed', err),
    );
  const [mine] = (await listAdvice(env, who, e.id, now)).filter((a) => a.id === id);
  return mine;
}

type Row = { id: number; issue_id: number; question: string; answer: string | null; status: 'think' | 'done'; public: number; decision: Decision | null; micro: number; created_at: number; own: number | null; asked: number; avg: number | null; n: number; my: number | null };
/**
 * 建議（issue：只要這一則的；新的在前）：管理員（who = null）全部都有（連沒公開的、不採用的）；其他人看得到公開、沒被說不採用的，和自己問的。
 * 都帶評分：平均幾顆星、幾個人評、你給幾顆。沒問成的不列
 */
export async function listAdvice(env: Env, who: Who, issue: number | undefined, now: number): Promise<CivicAdvice[]> {
  const admin = who === null;
  await sweep(env, now);
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.issue_id, a.question, a.answer, a.status, a.public, a.decision, a.micro, a.created_at,
      ${admin ? 'a.device_id IS NULL' : 'a.device_id = ?1'} AS own, a.device_id IS NOT NULL AS asked,
      (SELECT AVG(stars) FROM civic_advice_ratings r WHERE r.advice_id = a.id) AS avg,
      (SELECT COUNT(*) FROM civic_advice_ratings r WHERE r.advice_id = a.id) AS n,
      (SELECT stars FROM civic_advice_ratings r WHERE r.advice_id = a.id AND r.who = ?1) AS my
    FROM civic_advice a WHERE a.removed = 0 AND a.status IN ('think', 'done') AND (?2 IS NULL OR a.issue_id = ?2)
      AND (?3 = 1 OR (a.public = 1 AND a.status = 'done' AND (a.decision IS NULL OR a.decision != 'rejected')) OR a.device_id = ?1)
    ORDER BY a.id DESC LIMIT 100`,
  )
    .bind(who, issue ?? null, admin ? 1 : 0)
    .all<Row>();
  return (results ?? []).map((r) => {
    let ans: { items?: AdviceItem[]; note?: string } = {};
    try {
      ans = r.answer ? (JSON.parse(r.answer) as typeof ans) : {};
    } catch {
      /* 讀不出來的當作沒有 */
    }
    return {
      id: r.id,
      issue: r.issue_id,
      question: r.question,
      status: r.status,
      items: ans.items ?? [],
      note: ans.note ?? '',
      public: r.public === 1,
      decision: r.decision,
      stars: r.avg === null ? 0 : Math.round(r.avg * 10) / 10,
      votes: r.n,
      ...(r.my !== null ? { myStars: r.my } : {}),
      ...(r.own === 1 ? { mine: true as const } : {}),
      ...(admin && r.asked === 1 ? { asked: true as const } : {}),
      ...(admin ? { usd: Math.round(r.micro / 10_000) / 100 } : {}),
      at: r.created_at,
    };
  });
}

/** 評分（1～5 顆星，同一個人再評是改）：公開、管理員沒說不採用的才能評，自己問的不能評；回傳評完的樣子 */
export async function rateAdvice(env: Env, id: number, who: string, raw: unknown, now: number): Promise<CivicAdvice> {
  const stars = Number((raw as { stars?: unknown } | null)?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new ReportError(400, '評分是 1 到 5 顆星');
  const a = await env.DB.prepare("SELECT issue_id, device_id FROM civic_advice WHERE id = ? AND removed = 0 AND status = 'done' AND public = 1 AND (decision IS NULL OR decision != 'rejected')")
    .bind(id)
    .first<{ issue_id: number; device_id: Who }>();
  if (!a) throw new ReportError(404, '找不到這個建議');
  if (a.device_id === who) throw new ReportError(400, '自己問的不能評分');
  await env.DB.prepare('INSERT INTO civic_advice_ratings (advice_id, who, stars, at) VALUES (?, ?, ?, ?) ON CONFLICT (advice_id, who) DO UPDATE SET stars = excluded.stars, at = excluded.at').bind(id, who, stars, now).run();
  const [x] = (await listAdvice(env, who, a.issue_id, now)).filter((v) => v.id === id);
  return x;
}

/** 管理員決定：採用、不採用，null 是改回還沒決定；採用別人問的給那個人 ADOPT_COINS 枚順幣（只給一次）。找不到回傳 null */
export async function decideAdvice(env: Env, id: number, raw: unknown, now: number): Promise<{ reward: number } | null> {
  const d = parseDecision(raw);
  const r = await env.DB.prepare("UPDATE civic_advice SET decision = ?, updated_at = ? WHERE id = ? AND removed = 0 AND status = 'done' RETURNING device_id").bind(d, now, id).first<{ device_id: Who }>();
  if (!r) return null;
  return { reward: d === 'adopted' && r.device_id ? await grantAdopted(env, r.device_id, `advice:${id}`, now) : 0 };
}

/** 管理員刪掉一個建議（不退順幣） */
export async function removeAdvice(env: Env, id: number, now: number): Promise<boolean> {
  const r = await env.DB.prepare('UPDATE civic_advice SET removed = 1, updated_at = ? WHERE id = ? AND removed = 0').bind(now, id).run();
  return (r.meta?.changes ?? 0) > 0;
}

export { ADOPT_COINS };
