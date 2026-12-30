/**
 * 另外也補店家的關鍵字（fillStoreTags，2026-12-03 使用者說幫店家補 hashtag）：沒有關鍵字的店家問 AI 補看得出來的。
 *
 * 已經在雷達上的店家自動分細類（2026-12-03 使用者說餐廳、美容分細類，舊的店家選了「用 AI 分」）：
 * 不重新判讀整則貼文（店名、地點、營業時間可能會變），另外問 AI 一個小問題，只分細類（subtypes.ts），其他都不動。
 * - 排程每 10 分鐘挑最多 SUB_CLASSIFY_PER_RUN 家：台派雷達的餐廳、美容，寵物友善的餐廳，美食雷達的餐廳，
 *   還有台派雷達的咖啡（冰品、甜品、早午餐以前算咖啡，現在算餐廳：AI 說主要是冰店、豆花甜湯店、早午餐店的改成餐廳）；
 *   還沒有細類、也還沒看過（extra.sub_checked）的才挑
 * - 一家問一次：店名、類型、關鍵字、貼文節錄（名單、市民之夜、複製的店家只有店名、地址，也照問）
 * - 信心 SUB_MIN_CONFIDENCE 以上、是那個類型的細類才寫進 extra.sub；不管有沒有分出來都記 extra.sub_checked（分不出來的不會一直重問）
 * - 模型連不上、壞掉：這一家不記（下次再問），這一輪也停下來
 * - 回報的人、管理者改過類型的（manual_fixes kind 'topic'）：類型不動，只補那個類型的細類
 * 人改了類型、細類（events.ts setStoreType）也會記 sub_checked，這裡不再動
 */
import type { Env } from './env';
import { askModelJson, cleanTags, conf, ELECTION_TAG_RE } from './extract';
import { parseExtra, placeKeyOf } from './events';
import { moduleOf, type ModuleId } from './modules';
import { storeTypesOf } from './stores';
import { CUISINE_SUBS, subPromptList, subSchema, subTypesOf } from './subtypes';

/** 每一輪最多分幾家（排程每 10 分鐘一輪） */
export const SUB_CLASSIFY_PER_RUN = 20;
/** AI 的信心到這個才寫細類 */
export const SUB_MIN_CONFIDENCE = 0.5;
/** 貼文節錄最多幾個字 */
const EXCERPT_MAX = 500;

/** 問 AI 的方式（測試換成假的） */
export type AskJson = (env: Env, system: string, user: string, schema: object, maxTokens?: number) => Promise<{ value: Record<string, unknown>; model: string }>;

interface Row {
  id: number;
  post_id: string;
  title: string;
  place_text: string;
  extra: string | null;
  module: string | null;
  text: string | null;
}

export interface ClassifyResult {
  /** 問了幾家（寫了 sub_checked 的） */
  checked: number;
  /** 分出細類的 */
  set: number;
  /** 台派的咖啡改成餐廳的（冰品、甜品、早午餐） */
  moved: number;
  /** 模型連不上、壞掉時停在哪裡 */
  failed?: string;
}

/** 台派雷達的咖啡：冰店、早午餐店改算餐廳（2026-12-03）；豆花、甜湯店也是（2026-12-30） */
const CAFE_TO_EAT = ['c_ice', 'c_sweet', 'c_brunch'] as const;

const SYSTEM = `你是店家分類助手。你會收到一家實體店家的店名、現在的類型、關鍵字、介紹這家店的貼文節錄，和可以選的細類。
照店名、關鍵字、貼文看得出來的，選一個最符合的細類；看不出來、不確定就填 null，不要猜。貼文介紹好幾家店時，只看這一家。
只輸出 JSON：{"sub": 細類的代碼或 null, "confidence": 0 到 1 的信心分數}`;

/** 貼文節錄：找得到店名就從店名前面一點開始（清單貼文的那一家常在後面） */
export function excerptFor(text: string | null, name: string): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if ([...t].length <= EXCERPT_MAX) return t;
  const at = name ? t.indexOf(name) : -1;
  const from = at > 100 ? at - 100 : 0;
  return [...t.slice(from)].slice(0, EXCERPT_MAX).join('');
}

/** 問 AI 的內容：可以選的細類（台派的咖啡只問是不是冰店、豆花甜湯店、早午餐店） */
export function subQuestion(row: Pick<Row, 'title' | 'text'>, module: ModuleId, type: string, tags: string[], options: Record<string, string>, fromCafe: boolean): string {
  const typeName = storeTypesOf(module)[type] ?? type;
  const choose = fromCafe
    ? `這家現在算「咖啡」（咖啡廳、甜點、麵包）。主要是冰店（刨冰、冰品）、豆花甜湯店或早午餐店才選：${subPromptList(options)}；咖啡廳、甜點店兼賣冰品、豆花、早午餐的不算，填 null`
    : `可以選的細類：${subPromptList(options)}`;
  return `店名：${row.title}
類型：${typeName}
${tags.length > 0 ? `關鍵字：${tags.map((t) => `#${t}`).join(' ')}\n` : ''}${choose}

貼文節錄：
"""
${excerptFor(row.text, row.title)}
"""`;
}

/** 這一輪要分的店家（同一則貼文同一個地點只算一家） */
async function pickRows(env: Env, limit: number): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.post_id, e.title, e.place_text, e.extra, p.module, p.text FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.kind = 'store' AND e.status IN ('upcoming', 'active') AND json_valid(e.extra)
        AND json_extract(e.extra, '$.sub') IS NULL AND json_extract(e.extra, '$.sub_checked') IS NULL
        AND ((p.module = 'taipai' AND json_extract(e.extra, '$.type') IN ('eat', 'beauty', 'cafe'))
          OR (p.module = 'dog' AND json_extract(e.extra, '$.type') = 'eat')
          OR (p.module = 'food' AND json_extract(e.extra, '$.type') = 'restaurant'))
      ORDER BY e.id LIMIT ?`,
  )
    .bind(limit * 2)
    .all<Row>();
  const seen = new Set<string>();
  return results
    .filter((r) => {
      const k = `${r.post_id}|${r.place_text}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}

/** 回報的人、管理者改過類型的店家（貼文 id|地點） */
async function typeFixed(env: Env, postIds: string[]): Promise<Set<string>> {
  if (postIds.length === 0) return new Set();
  const { results } = await env.DB.prepare(`SELECT post_id, place_key FROM manual_fixes WHERE kind = 'topic' AND post_id IN (${postIds.map(() => '?').join(', ')})`)
    .bind(...postIds)
    .all<{ post_id: string; place_key: string }>();
  return new Set(results.map((r) => `${r.post_id}|${r.place_key}`));
}

/** 排程的一輪：limit 是最多分幾家；ask 是問 AI 的方式（預設照判讀的模型） */
export async function classifyStoreSubs(env: Env, now: number, limit = SUB_CLASSIFY_PER_RUN, ask: AskJson = askModelJson): Promise<ClassifyResult> {
  const out: ClassifyResult = { checked: 0, set: 0, moved: 0 };
  const rows = await pickRows(env, limit);
  if (rows.length === 0) return out;
  const fixed = await typeFixed(env, [...new Set(rows.map((r) => r.post_id))]);
  for (const row of rows) {
    const extra = parseExtra(row.extra) ?? {};
    const module = moduleOf(row.module);
    const type = typeof extra.type === 'string' ? extra.type : 'other';
    const manual = fixed.has(`${row.post_id}|${placeKeyOf(row.place_text)}`);
    const fromCafe = module === 'taipai' && type === 'cafe';
    const options = fromCafe ? Object.fromEntries(CAFE_TO_EAT.map((k) => [k, CUISINE_SUBS[k]])) : subTypesOf(module, type);
    let sub: string | null = null;
    // 人改成咖啡的不動（咖啡沒有細類）；其他照問
    if (options && !(fromCafe && manual)) {
      const tags = Array.isArray(extra.tags) ? extra.tags.filter((t): t is string => typeof t === 'string') : [];
      try {
        const { value } = await ask(env, SYSTEM, subQuestion(row, module, type, tags, options, fromCafe), { type: 'object', properties: { sub: subSchema(Object.keys(options)), confidence: { type: 'number' } }, required: ['sub', 'confidence'] }, 100);
        const v = typeof value.sub === 'string' ? value.sub.trim().toLowerCase() : null;
        if (v && Object.prototype.hasOwnProperty.call(options, v) && conf(value.confidence) >= SUB_MIN_CONFIDENCE) sub = v;
      } catch (e) {
        // 模型連不上、壞掉：這一家下次再問，這一輪先停
        out.failed = String(e).slice(0, 200);
        break;
      }
    }
    const newType = fromCafe && sub ? 'eat' : type;
    // 同一則貼文同一個地點、還是這個類型的一起改；只記看過的不動 updated_at（雷達上看起來沒變）
    const sets = [`'$.sub_checked', ?`, ...(sub ? [`'$.sub', ?`] : []), ...(newType !== type ? [`'$.type', ?`] : [])];
    const binds: unknown[] = [now, ...(sub ? [sub] : []), ...(newType !== type ? [newType] : [])];
    await env.DB.prepare(
      `UPDATE events SET extra = json_set(extra, ${sets.join(', ')})${sub ? ', updated_at = ?' : ''}
        WHERE post_id = ? AND place_text = ? AND kind = 'store' AND status IN ('upcoming', 'active', 'unlocated') AND json_valid(extra) AND json_extract(extra, '$.type') = ?`,
    )
      .bind(...binds, ...(sub ? [now] : []), row.post_id, row.place_text, type)
      .run();
    out.checked++;
    if (sub) out.set++;
    if (newType !== type) out.moved++;
  }
  return out;
}

// ---- 店家的關鍵字（hashtag）補上（2026-12-03 使用者說幫店家補 hashtag，選了 AI 補特色關鍵字）----
/** 每一輪最多補幾家 */
export const TAGS_FILL_PER_RUN = 20;
/** 補幾個 */
const TAGS_FILL_MAX = 5;

const TAGS_SYSTEM = `你是店家關鍵字助手。你會收到一家實體店家的店名、類型、細類和介紹這家店的貼文節錄，幫它挑 0～${TAGS_FILL_MAX} 個關鍵字（像 hashtag），讓人搜尋得到。
規則：
- 只寫從店名、貼文看得出來的：賣什麼、做什麼、主打什麼、有什麼服務，例如店名「笑貓咖哩」寫「咖哩」、「DollyNails」寫「美甲」，貼文寫了「手沖」「不限時」「可以帶狗」就寫「手沖」「不限時」「寵物友善」
- 看不出來的不要猜（不要自己編氣氛、裝潢、價位、有沒有插座）；什麼都看不出來就給空陣列
- 每個 2～4 個字、不含 #；不要寫店名、地名、路名、人名、日期、電話；不要寫「台派」「選舉」、政黨、政治人物這類的字
只輸出 JSON：{"tags": [關鍵字…]}`;

export interface TagFillResult {
  /** 問了幾家（寫了 tags_checked 的） */
  checked: number;
  /** 補上關鍵字的 */
  set: number;
  failed?: string;
}

/** 店家雷達（台派、書店、景點、寵物友善、美食）還沒有關鍵字、也還沒問過（extra.tags_checked）的店家 */
async function pickUntagged(env: Env, limit: number): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.post_id, e.title, e.place_text, e.extra, p.module, p.text FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.kind = 'store' AND e.status IN ('upcoming', 'active') AND json_valid(e.extra)
        AND p.module IN ('taipai', 'books', 'sights', 'dog', 'food')
        AND COALESCE(json_array_length(json_extract(e.extra, '$.tags')), 0) = 0 AND json_extract(e.extra, '$.tags_checked') IS NULL
      ORDER BY e.id LIMIT ?`,
  )
    .bind(limit)
    .all<Row>();
  return results;
}

/** 問 AI 的內容 */
export function tagsQuestion(row: Pick<Row, 'title' | 'text'>, typeName: string, subName: string | null): string {
  return `店名：${row.title}
類型：${typeName}${subName ? `｜${subName}` : ''}

貼文節錄：
"""
${excerptFor(row.text, row.title)}
"""`;
}

/**
 * 排程的一輪：沒有關鍵字的店家（多半是名單上只有店名、地址的）問 AI 補 0～5 個看得出來的關鍵字；
 * 不管有沒有補到都記 extra.tags_checked（不會一直重問）；模型連不上這一家不記、這一輪停下來。台派用詞、選舉字照判讀的規則拿掉
 */
export async function fillStoreTags(env: Env, now: number, limit = TAGS_FILL_PER_RUN, ask: AskJson = askModelJson, banned: string[] = []): Promise<TagFillResult> {
  const out: TagFillResult = { checked: 0, set: 0 };
  const rows = await pickUntagged(env, limit);
  for (const row of rows) {
    const extra = parseExtra(row.extra) ?? {};
    const module = moduleOf(row.module);
    const type = typeof extra.type === 'string' ? extra.type : 'other';
    const sub = typeof extra.sub === 'string' ? extra.sub : null;
    const subName = sub ? (subTypesOf(module, type)?.[sub] ?? null) : null;
    let tags: string[] = [];
    try {
      const { value } = await ask(env, TAGS_SYSTEM, tagsQuestion(row, storeTypesOf(module)[type] ?? type, subName && !/^其他$/.test(subName) ? subName : null), { type: 'object', properties: { tags: { type: 'array', items: { type: 'string' }, maxItems: TAGS_FILL_MAX } }, required: ['tags'] }, 120);
      const raw = Array.isArray(value.tags) ? value.tags : [];
      tags = cleanTags(raw)
        .filter((t) => t !== row.title && !t.includes(row.title) && !ELECTION_TAG_RE.test(t) && !banned.some((w) => t === w || (w.length >= 2 && t.includes(w))))
        .slice(0, TAGS_FILL_MAX);
    } catch (e) {
      out.failed = String(e).slice(0, 200);
      break;
    }
    await env.DB.prepare(
      `UPDATE events SET extra = json_set(extra, '$.tags_checked', ?${tags.length > 0 ? `, '$.tags', json(?)` : ''})${tags.length > 0 ? ', updated_at = ?' : ''} WHERE id = ? AND json_valid(extra)`,
    )
      .bind(now, ...(tags.length > 0 ? [JSON.stringify(tags), now] : []), row.id)
      .run();
    out.checked++;
    if (tags.length > 0) out.set++;
  }
  return out;
}
