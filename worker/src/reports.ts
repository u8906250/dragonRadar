/**
 * 使用者回報：貼上 Threads 貼文連結、回報已發完。
 * 不需要登入，用加鹽的 IP 雜湊限制頻率。
 * 貼連結的流程：判讀、定位完先回傳預覽（outcome = 'preview'），回報的人按「對」（confirmLink）才寫進雷達，
 * 按「不對」（rejectLink）就不放，留給管理者看。
 * 台派雷達看不出是台派的店家（outcome = 'needs_review'）：回報的人按「送給管理者判斷」（requestReview），管理者通過才寫進雷達。
 */
import type { Env } from './env';
import { ADMIN_ONLY_MODULES, DEFAULT_MODULE, isModule, isStoreModule, MODULE_IDS, moduleOf, REVIEW_MODULES, STORE_MODULES, type ModuleId } from './modules';
import { captureSightPhoto } from './sightPhotos';
import { ADDRESS_BUDGET_MS, atLocalTimes, attachToPlan, commitPlan, detectEnded, farApart, findSameStore, findSameStoreByName, isPlanStop, mergeStoreTags, newStoreTags, placeKeyOf, PET_ENDED_RE, getEvent, getPost, isStorePost, locateTypedPlace, MAX_FUTURE_SEC, parseExtra, PLACE_MAX, placeKey, planEdited, planInfo, planManual, planPost, processPost, savedTagsOf, storePost, tagsOf, taipeiDayOf, topicOf, type EventOut, type FailedItem, type ManualActivity, type PlanInfo, type PlanItem, type PostRow } from './events';
import { ACTIVITY_SPEC, claudeDown, cleanTags, cleanTopic, extractFromPost, isClaude, modelLabel, MODULE_TAGS, ONLINE_PLACE, postTags, type ActivityPart, type ClaudeDown, type EventKind } from './extract';
import { adoptedTags } from './learnedTags';
import { accupassPermalink, fetchAccupass, parseAccupassUrl, type AccupassLink } from './sources/accupass';
import { eventPageText, pageTime, type EventPage, type PageFetch, type PageSession } from './sources/eventpage';
import { fetchOpentix, opentixPermalink, parseOpentixUrl, type OpentixLink } from './sources/opentix';
import { fetchPeatix, parsePeatixUrl, peatixPermalink, type PeatixLink } from './sources/peatix';
import { fetchLuma, lumaPermalink, parseLumaUrl, type LumaLink } from './sources/luma';
import { fetchKktix, isKktixMainUrl, kktixPermalink, parseKktixUrl, type KktixLink } from './sources/kktix';
import { distKm } from './push';
import { activityKey, expandDays, groupDays, MAX_DAYS, mergeDays } from '../../web/src/edit-days';
import { fetchThreadsPost, parseThreadsUrl, resolveThreadsLink, shortcodeToUnix, UNREADABLE_POST, withLocationTag, type EmbedResult } from './sources/link';
import { fetchProfilePage, parseThreadsProfileUrl, type ThreadsProfile } from './sources/profile';
import { fetchYoutubePost, parseYoutubePostUrl, youtubePermalink, type YoutubeLink } from './sources/youtube';
import { sha1Hex } from './sources/text';
import { coinsForNew, creditReport, uncreditReport, type ReportReward } from './cards';
import { cleanHours, NOT_TAIPAI } from './taipai';
import { addSupport, supportOffers, type AddSupportResult, type MergeTags, type SupportOffer, type SupportPost } from './taipaiSupports';
import { HOURS_TEXT_MAX } from './hours';
import { customTypesSig } from './customTypes';
import { isStoreTypeOf, storeTypeName } from './stores';
import { isSubOf, subTypeName } from './subtypes';
import { pushAdmins } from './push';
import { learnTags, manualTags } from './learnedTags';
import { adoptTaipaiWord, cleanTaipaiWord, recordTaipaiWord, taipaiWordStatuses, type TaipaiWordStatus } from './taipaiWords';

/** 只收這麼新的貼文，太舊的公告通常已經過期（v1.696 使用者說 7 天改成 30 天：大型活動常常一個月前就公告；資料也是留 30 天） */
export const MAX_LINK_AGE_SEC = 30 * 86400;
/** 台派雷達、書店雷達的店家不是活動：一年內的貼文都收 */
export const STORE_LINK_AGE_SEC = 365 * 86400;
/** 寵物友善（2026-12-03 起收寵物友善店家）也收一年內的：店家以外的（活動、照顧寵物、協尋送養）太舊的排的時候自己會說已經結束 */
const linkAgeOf = (module: ModuleId): number => (isStoreModule(module) || module === 'dog' ? STORE_LINK_AGE_SEC : MAX_LINK_AGE_SEC);
/** 貼文太舊的說明 */
const tooOldText = (module: ModuleId): string =>
  linkAgeOf(module) === STORE_LINK_AGE_SEC
    ? `這則貼文發布超過 ${STORE_LINK_AGE_SEC / 86400} 天，請找最近的介紹（店家可能已經搬家或歇業）`
    : `這則貼文發布超過 ${MAX_LINK_AGE_SEC / 86400} 天，雷達只收最近的發放和活動`;
/** 同一個瀏覽器（裝置代碼）每小時最多回報幾則；補充資料不算 */
const SUBMIT_PER_DEVICE_PER_HOUR = 20;
/** 管理者（回報時帶管理 token）每小時最多回報幾則（v1.833 使用者說管理員的回報上限調高到 50） */
export const SUBMIT_ADMIN_PER_HOUR = 50;
/** 同一個 IP 每小時：手機網路、同一個 Wi-Fi 常很多人共用一個 IP，放寬，只用來擋清掉瀏覽器資料一直灌的 */
const SUBMIT_PER_IP_PER_HOUR = 60;
/** 沒帶裝置代碼（舊版網頁）時照以前：同一個 IP 每小時 10 則 */
const SUBMIT_PER_IP_NO_DEVICE = 10;
/** 全站每小時上限，避免被灌爆 Workers AI 用量 */
const SUBMIT_GLOBAL_PER_HOUR = 200;
/** 補充資料的紀錄 result 是 "supplement"，不算回報次數 */
const NOT_SUPPLEMENT = `(result IS NULL OR result != '"supplement"')`;
const ENDED_PER_IP_PER_HOUR = 20;
/** 幾個不同的人回報已發完，事件才提早下架 */
export const ENDED_REPORTS_NEEDED = 2;
const RECHECK_LINK_SEC = 30 * 60;
const RECHECK_LINK_BATCH = 10;
/** 台派雷達、書店雷達的店家放一年：原貼文一天看一次就好，不要擠掉活動的（活動 30 分鐘看一次） */
const RECHECK_STORE_SEC = 86400;

export class ReportError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * 哪些模組收回報（wrangler.toml 的 REPORTS_ENABLED）：沒設或 "true" 全部收、"false" 全部不收，
 * 也可以列出模組，例如 "current" 只收洋流、"current,food"。
 */
export function reportModules(v: string | undefined): ModuleId[] {
  const s = (v ?? 'true').trim().toLowerCase();
  if (s === 'true') return [...MODULE_IDS];
  return s.split(',').map((x) => x.trim()).filter(isModule);
}

export const REPORTS_LOCKED = '回報功能改版中，暫時關閉';
/** 只有管理者能回報的雷達（ADMIN_ONLY_MODULES，2026-12-11 起沒有）：一般人送出時 */
export const ADMIN_ONLY_TEXT = '這個雷達只開放管理者回報';

/** 這個模組的回報鎖住了：貼連結、確認、補充、說判讀錯、回報已發完、意見回饋都不收 */
export function assertReportsOpen(env: Env, module: unknown): void {
  if (!reportModules(env.REPORTS_ENABLED).includes(moduleOf(module))) throw new ReportError(503, REPORTS_LOCKED);
}

/** 回報已發完、意見回饋：看那一場是哪個模組的 */
export async function assertEventReportsOpen(env: Env, eventId: number): Promise<void> {
  const r = await env.DB.prepare('SELECT p.module FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id = ?').bind(eventId).first<{ module: string | null }>();
  assertReportsOpen(env, r?.module);
}

let saltCache: string | null = null;

/**
 * 裝置代碼、IP、確認代碼雜湊用的鹽。以前直接用 ADMIN_TOKEN，第一次用到時把當時的 ADMIN_TOKEN 存進 settings，
 * 之後都讀 settings：換 ADMIN_TOKEN 不會讓大家的「我的回報」、漂流瓶、還沒確認的預覽對不上。
 */
export async function hashSalt(env: Env): Promise<string> {
  if (saltCache) return saltCache;
  const read = async (): Promise<string | null> =>
    (await env.DB.prepare("SELECT value FROM settings WHERE key = 'hash_salt'").first<{ value: string }>())?.value ?? null;
  let salt = await read();
  if (!salt) {
    await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('hash_salt', ?, ?)")
      .bind(env.ADMIN_TOKEN ?? 'current-radar', Math.floor(Date.now() / 1000))
      .run();
    salt = (await read()) ?? env.ADMIN_TOKEN ?? 'current-radar';
  }
  saltCache = salt;
  return salt;
}

export async function ipHash(env: Env, req: Request): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  return sha1Hex(`${ip}|${await hashSalt(env)}`);
}

export type LinkOutcome =
  /** 判讀好了，等回報的人確認 */
  | 'preview'
  /** 已在雷達上 */
  | 'added'
  /** 跟已經在雷達上的事件重複 */
  | 'duplicate'
  /** 雷達上已經有這個固定據點（別人發的），這則附在它的詳細資料 */
  | 'attached'
  /** 判讀成發放或活動，但找不到地點 */
  | 'no_place'
  /** 判讀成發放或活動，但缺時間、已結束或太遠 */
  | 'not_listed'
  /** 不是發放或活動 */
  | 'not_event'
  /** 台派雷達：是店家，但看不出是台派；可以送給管理者判斷（preview 是讀出來的店家） */
  | 'needs_review'
  /** 台派雷達：已經送給管理者判斷，還沒處理 */
  | 'in_review'
  /** 台派雷達：管理者審核沒通過（reviewNote 是原因） */
  | 'refused'
  | 'failed';

/** 預覽：一個地點或時段（固定據點的好幾天合成一筆） */
export interface PreviewItem {
  kind: EventKind;
  /** 地點是從這些帳號的名稱、簡介推的（「@luguocafe」） */
  profileHint?: string;
  title: string;
  item: string | null;
  placeText: string;
  /** null：找不到地點，確認了也不會出現在雷達上 */
  lat: number | null;
  lng: number | null;
  /** 只定位到鄉鎮區（約略位置） */
  approxArea: string | null;
  spot: boolean;
  startAt: number;
  endAt: number;
  allDay: boolean;
  endOpen: boolean;
  untilOpen: boolean;
  /** 固定據點排了幾天、最後一天的開始時間 */
  days: number;
  lastStartAt: number;
  /** 固定據點每週幾開（1–7），每天則 null */
  weekdays: number[] | null;
  /** 國外活動的當地時區（IANA），預覽用當地時間顯示；台灣是 null */
  tz?: string | null;
  /** 模組自己的欄位，例如職缺的工作期間、薪資、防詐提醒 */
  extra?: Record<string, unknown> | null;
  /** 雷達上已經有這個據點：replace 同一個帳號，確認後以這則為準；attach 別人發的，確認後只附上去 */
  update?: { mode: 'replace' | 'attach'; title: string };
  /** 同一個地點一天有好幾個時段（例如中午、晚上）：每個時段第一次的開始、結束時間，照時間排 */
  slots?: Array<{ startAt: number; endAt: number; endOpen?: boolean }>;
}

export interface SubmitResult {
  /** 這則貼文之前已經有人回報過 */
  existed: boolean;
  outcome: LinkOutcome;
  reasons: string[];
  /** 已經在雷達上的（包括重複的那一場） */
  events: EventOut[];
  permalink: string;
  /** outcome = 'preview' 時：判讀結果 */
  preview?: PreviewItem[];
  /** 還沒放上雷達的回報：確認、說判讀錯了、補充資料都用這組代碼 */
  confirm?: { postId: string; token: string };
  /** 回報的人補充過的資料 */
  supplement?: string | null;
  /** outcome = 'not_listed' 而且原因確定時：直接講是哪個原因（已經結束、太久以後才開始、判讀不出時間） */
  why?: NotListedWhy;
  /** 洋流的活動：沒放上雷達的每一場和原因 */
  failures?: FailedItem[];
  /** 判讀成不是活動（台派雷達：看不出是台派）時，AI 說的理由 */
  note?: string;
  /** 管理者審核沒通過的原因（沒寫就沒有） */
  reviewNote?: string;
  /**
   * outcome = 'preview' 時：按確認是送給管理者審核，通過才放上雷達（台派雷達，2026-12-11 使用者說非管理員的回報一律先給管理員審核）。
   * 管理者看的（adminView）沒有
   */
  reviewFirst?: boolean;
  /** 洋流的活動：補充資料表單預先填好的每一場（判讀出來的、沒放上雷達的），回報的人直接改 */
  edit?: EditItem[];
  /** 車掃、掃街、車隊：合成路線的（每一站的時間、會不會放上雷達），這些站不在 preview、failures 裡 */
  routes?: RoutePreview[];
  /** 確認後放上雷達了：回報的累計（滿 5 則拿到肉乾卡、每一則一枚順幣；今天算滿了 capped） */
  reward?: ReportReward;
  /** 用哪個模型判讀、花了幾秒（v1.831；活動頁、舊的回報沒記的沒有） */
  judge?: JudgeInfo;
  /**
   * 台派雷達：讀出來的店家雷達上已經有了（不同貼文），可以補充到那家店、台派分數 +1（2026-12-13，taipaiSupports.ts；
   * 2026-12-16 起 AI 看不出是台派的、確認和送審核之後的結果也有）；
   * 每一家現在的狀態（還沒補充、等審核、已經算進去、沒通過）
   */
  supports?: SupportOffer[];
  /**
   * 台派雷達 outcome = 'duplicate' 時：店名一樣、地點離得遠（超過約 150 m）。網頁附上修改表單：
   * 真的是另一家分店的話，回報的人把店名加上分店名就放得上去（2026-12-16）
   */
  elsewhere?: boolean;
}

export interface JudgeInfo {
  /** 「Claude Haiku 4.5」 */
  model: string;
  /** 花了幾秒（沒記的是 null） */
  seconds: number | null;
  /** Claude 不能用、改用備用模型判讀的原因（額度用完、連不上） */
  backup?: ClaudeDown;
}

/** 這則用哪個模型判讀、花了幾秒：模型從存的判讀結果（posts.extraction 的 model）讀 */
export function judgeOf(post: Pick<PostRow, 'extraction' | 'judge_ms'>): JudgeInfo | null {
  let model: unknown = null;
  let backup: unknown = null;
  try {
    const x = post.extraction ? (JSON.parse(post.extraction) as { model?: unknown; backup?: unknown } | null) : null;
    model = x?.model;
    backup = x?.backup;
  } catch {
    return null;
  }
  if (typeof model !== 'string' || !model) return null;
  return { model: modelLabel(model), seconds: typeof post.judge_ms === 'number' ? Math.max(1, Math.round(post.judge_ms / 1000)) : null, ...(backup === 'credit' || backup === 'error' ? { backup } : {}) };
}

/** 判讀中的提示預估幾秒：沒有紀錄時用這個；看最近幾次 */
export const JUDGE_DEFAULT_SEC = 10;
/** 備用模型比較慢（2026-12-17～20 多半 20～50 秒） */
const JUDGE_BACKUP_SEC = 35;
const JUDGE_SAMPLE = 30;
const JUDGE_MIN_SAMPLE = 5;

/** 中位數換成秒（無條件進位，至少 1 秒）；樣本太少回 null */
export function estimateSeconds(ms: number[]): number | null {
  if (ms.length < JUDGE_MIN_SAMPLE) return null;
  const s = [...ms].sort((a, b) => a - b);
  const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return Math.max(1, Math.ceil(mid / 1000));
}

/**
 * 判讀中的提示（v1.831 使用者說寫上用哪個 AI 模型、預估秒數）：現在用的模型，秒數照這個雷達最近 JUDGE_SAMPLE 次、同一個模型判讀的中位數
 * （這個雷達還沒幾次就看全部的，再沒有就 JUDGE_DEFAULT_SEC）。Claude 不能用（額度用完、連不上）就寫備用模型，backup 是原因
 * （2026-12-20 使用者說的；備用模型慢很多，秒數不分開算的話兩種都不準）
 */
export async function judgeEstimate(env: Env, module: ModuleId, now: number): Promise<{ model: string; seconds: number; backup?: ClaudeDown }> {
  const down = isClaude(env.AI_MODEL ?? '') && env.AI_MODEL_FALLBACK ? await claudeDown(env, now) : null;
  const model = (down ? env.AI_MODEL_FALLBACK : env.AI_MODEL) ?? '';
  // 判讀結果存的時候 model 一定寫在最前面（extractFromPost）
  const head = `{"model":${JSON.stringify(model)}`;
  const recent = async (mod: ModuleId | null): Promise<number[]> =>
    (
      await env.DB.prepare(`SELECT judge_ms FROM posts WHERE judge_ms IS NOT NULL AND substr(extraction, 1, ?) = ?${mod ? ' AND module = ?' : ''} ORDER BY checked_at DESC LIMIT ${JUDGE_SAMPLE}`)
        .bind(head.length, head, ...(mod ? [mod] : []))
        .all<{ judge_ms: number }>()
    ).results.map((r) => r.judge_ms);
  const seconds = estimateSeconds(await recent(module)) ?? estimateSeconds(await recent(null)) ?? (down ? JUDGE_BACKUP_SEC : JUDGE_DEFAULT_SEC);
  return { model: modelLabel(model), seconds, ...(down ? { backup: down } : {}) };
}

/** 預覽上的一條車掃路線 */
export interface RoutePreview {
  title: string;
  stops: Array<{
    kind: 'start' | 'cheer' | 'end';
    name: string;
    /** 地點（地址），跟站名不一樣時才有 */
    place?: string;
    at: number;
    lat: number | null;
    lng: number | null;
    /** listed 會放上雷達；approximate 只定位到鄉鎮區、路；unlocated 查不到；passed 車隊已經經過 */
    status: 'listed' | 'approximate' | 'unlocated' | 'passed';
    area?: string;
    /** 跟這一站定位在同一點（可能查錯了） */
    sameAs?: string;
  }>;
}

/** 判讀結果裡的車掃路線，一條一條列出每一站 */
export function routePreviews(items: PlanItem[]): RoutePreview[] {
  const byKey = new Map<string, PlanItem[]>();
  for (const it of items) if (it.route) byKey.set(it.route.key, [...(byKey.get(it.route.key) ?? []), it]);
  return [...byKey.values()].map((list) => {
    const sorted = [...list].sort((a, b) => (a.route?.seq ?? 0) - (b.route?.seq ?? 0));
    return {
      title: sorted[0].route?.title ?? '',
      stops: sorted.map((it) => {
        const r = it.route as NonNullable<PlanItem['route']>;
        const status = it.plan ? 'listed' : it.reason === 'approximate' ? 'approximate' : it.reason === 'unlocated' ? 'unlocated' : 'passed';
        return { kind: r.kind, name: r.name, ...(r.place ? { place: r.place } : {}), at: r.at, lat: it.plan?.lat ?? r.lat, lng: it.plan?.lng ?? r.lng, status, ...(it.fail?.area ? { area: it.fail.area } : {}), ...(it.fail?.sameAs ? { sameAs: it.fail.sameAs } : {}) };
      }),
    };
  });
}

/** 補充資料表單的一場：時間是 unix 秒；endAt null 是沒寫結束；dateOnly 只知道哪天、不知道幾點 */
export interface EditItem {
  title: string;
  /** 主題（「遊行」「講座」）；判讀不出來是 null */
  topic?: string | null;
  /** 關鍵字（#洋流 #飄帶，不含 #）；沒有就不帶 */
  tags?: string[];
  startAt: number | null;
  dateOnly?: boolean;
  endAt: number | null;
  /** 好幾天合成一場的（editSummary 比對用，送給網頁的還是一天一筆）：最後一天那一場的開始 */
  lastAt?: number | null;
  place: string;
  lat: number | null;
  lng: number | null;
  /** 只定位到鄉鎮區、路（約略位置） */
  approxArea?: string | null;
  /** 國外活動的當地時區：表單的時間照當地時間顯示 */
  tz?: string | null;
  /** 判讀結果的第幾筆（送回來時照這一筆的種類、費用、薪資這些欄位排；洋流用不到） */
  ref?: number;
  /** 找工作、寵物友善的照顧寵物：時間是工作期間的第一天、最後一天（只有日期，endAt 是最後一天，同一天是 null） */
  days?: boolean;
  /** 寵物友善的走失協尋、撿到、送養（2026-12-03）：沒有時間（startAt、endAt 是 null），地點只填到區、不標位置 */
  notice?: boolean;
  /** 台派雷達的店家：營業時間（沒寫是 null）、店家類型；沒有時間（startAt、endAt 是 null） */
  hours?: string | null;
  storeType?: string;
  /** 店家的細類（2026-12-03 使用者說餐廳、美容分細類，例如 c_italian）；沒有細類、不分是 null */
  storeSub?: string | null;
}

/**
 * 洋流以外的雷達：判讀出來、有資料的每一筆（v1.715 比照洋流直接修改）。找工作、寵物友善的照顧寵物是工作日期；
 * 約好時間的找臨打、揪團吃飯是約的時段（不是刊登的時間）；店家、寵物友善的走失協尋送養沒有時間
 */
function otherEditItems(items: PlanItem[], module: ModuleId): EditItem[] {
  // 一筆都沒排出來、貼文缺地點或時間（2026-12-17）：讀到的先填好，缺的空著。有排出來的照舊只列那幾筆，不用為了沒寫清楚的擋著
  const none = items.every((it) => !it.plan);
  return items.flatMap((it, ref): EditItem[] => {
    const p = it.plan;
    const d = p || !none ? undefined : it.draft;
    if (!p && !d) return [];
    const ex = (p ? parseExtra(p.extra) : d!.extra) ?? {};
    const saved = savedTagsOf(ex);
    const kind = p?.kind ?? d!.kind;
    const common = {
      ref,
      title: p?.title ?? d!.title,
      ...(saved && saved.length > 0 ? { tags: saved } : {}),
      place: p?.place_text ?? d!.place,
      lat: p?.lat ?? null,
      lng: p?.lng ?? null,
      approxArea: p?.approx_area ?? null,
    };
    if (kind === 'store') {
      const type = isStoreTypeOf(module, ex.type) ? ex.type : 'other';
      return [{ ...common, startAt: null, endAt: null, hours: typeof ex.hours === 'string' ? ex.hours : null, storeType: type, storeSub: isSubOf(module, type, ex.sub) ? ex.sub : null }];
    }
    if (kind === 'notice') return [{ ...common, startAt: null, endAt: null, notice: true }];
    if (kind === 'job') {
      const from = taipeiDayOf(typeof ex.work_from === 'string' ? ex.work_from : null) ?? p?.start_at ?? null;
      const to = taipeiDayOf(typeof ex.work_to === 'string' ? ex.work_to : null);
      return [{ ...common, startAt: from, endAt: from !== null && to !== null && to > from ? to : null, days: true }];
    }
    if (typeof ex.play_at === 'number') return [{ ...common, startAt: ex.play_at, endAt: typeof ex.play_end === 'number' ? ex.play_end : null }];
    if (!p) return [{ ...common, startAt: d!.startAt, endAt: d!.startAt !== null ? d!.endAt : null }];
    return [{ ...common, startAt: p.start_at, endAt: p.end_open ? null : p.end_at, ...(p.tz ? { tz: p.tz } : {}) }];
  });
}

/** 判讀結果換成表單的每一場；重複的（雷達上已經有）不列 */
export function editItemsOf(items: PlanItem[], module: ModuleId = 'current'): EditItem[] {
  if (module !== 'current') return otherEditItems(items, module);
  // 每一場自己記的關鍵字；沒記的（車掃的站、舊的判讀結果）用這則貼文的
  const own = (it: PlanItem): string[] | null => (it.plan ? savedTagsOf(it.plan.extra) : (it.fail?.tags ?? null));
  const common = items.map(own).find((t) => t && t.length > 0) ?? [];
  return items.flatMap((it): EditItem[] => {
    const t = own(it) ?? common;
    const tags = t.length > 0 ? { tags: t } : {};
    const p = it.plan;
    // 車掃的站：時間是預計經過的時間，沒有結束
    const r = it.route;
    if (p) return [{ title: p.title, topic: topicOf(p.extra), ...tags, startAt: r?.at ?? p.start_at, endAt: r || p.end_open ? null : p.end_at, place: p.place_text, lat: p.lat, lng: p.lng, approxArea: p.approx_area, ...(p.tz ? { tz: p.tz } : {}) }];
    const f = it.fail;
    // 車隊已經經過的站
    if (!f) return r ? [{ title: r.stopTitle, ...tags, startAt: r.at, endAt: null, place: r.name, lat: r.lat, lng: r.lng }] : [];
    return [
      {
        title: f.title ?? '',
        topic: f.topic ?? null,
        ...tags,
        startAt: r?.at ?? f.startAt ?? f.dateOnly ?? null,
        ...(f.dateOnly && f.startAt === undefined ? { dateOnly: true } : {}),
        endAt: !r && f.endOpen === false ? (f.endAt ?? null) : null,
        // 只寫「本店」的留空，讓回報的人填店名
        place: f.selfPlace ? '' : (f.place ?? ''),
        lat: f.lat ?? null,
        lng: f.lng ?? null,
        ...(f.area ? { approxArea: f.area } : {}),
        ...(f.tz ? { tz: f.tz } : {}),
      },
    ];
  });
}

export interface NotListedWhy {
  reason: 'already_over' | 'too_far_in_future' | 'no_start_time' | 'incomplete' | 'long_term' | 'low_confidence';
  /** reason = 'incomplete'（洋流的活動）：缺了哪些，照 內容、地點、開始 的順序 */
  missing?: ActivityPart[];
  /** 那一場的時間（已經結束的取最晚的一場，太久以後的取最早的一場） */
  startAt?: number;
  endAt?: number;
  /** 國外活動的當地時區 */
  tz?: string | null;
  /** 太久以後才開始的：這天之後再貼就收得到 */
  reportFrom?: number;
}

const INCOMPLETE = 'incomplete:';
const ACTIVITY_PARTS: ActivityPart[] = ['content', 'place', 'start'];

/** 沒放上雷達的原因只有一種、而且是這幾種之一才講；好幾種原因混在一起就照舊用籠統的說法 */
export function notListedWhy(items: PlanItem[]): NotListedWhy | undefined {
  const failed = items.filter((it) => !it.plan);
  // 洋流的活動缺內容、地點或開始時間：好幾場缺的不一樣也合起來講
  if (failed.length > 0 && failed.every((it) => it.reason.startsWith(INCOMPLETE))) {
    const missing = new Set(failed.flatMap((it) => it.reason.slice(INCOMPLETE.length).split(',')));
    const parts = ACTIVITY_PARTS.filter((p) => missing.has(p));
    // 舊規則的原因（例如以前要寫結束時間）現在已經不算缺：講不出來就不講
    return parts.length > 0 ? { reason: 'incomplete', missing: parts } : undefined;
  }
  const reasons = new Set(failed.map((it) => it.reason));
  if (failed.length === 0 || reasons.size !== 1) return undefined;
  const reason = failed[0].reason;
  // low_confidence：模型不確定（店家貼文沒寫店名、地點常這樣），網頁照雷達講要補什麼（2026-12-09）
  if (reason === 'no_start_time' || reason === 'long_term' || reason === 'low_confidence') return { reason };
  if (reason !== 'already_over' && reason !== 'too_far_in_future') return undefined;
  const timed = failed.filter((it): it is PlanItem & { start: number; end: number } => typeof it.start === 'number' && typeof it.end === 'number');
  // 固定據點的時段都過了：沒有單一時間，只說已經結束
  if (timed.length === 0) return reason === 'already_over' ? { reason } : undefined;
  const pick = timed.reduce((a, b) => (reason === 'already_over' ? (b.start > a.start ? b : a) : b.start < a.start ? b : a));
  return {
    reason,
    startAt: pick.start,
    endAt: pick.end,
    tz: pick.tz ?? null,
    ...(reason === 'too_far_in_future' ? { reportFrom: pick.start - MAX_FUTURE_SEC } : {}),
  };
}

/**
 * 判讀規則的版本：規則改了（例如結束時間改成不用寫）就加一。
 * 還沒確認的回報再貼一次時，存的是舊版的判讀結果就重新判讀，不沿用（舊的原因可能已經不成立，畫面也講不出原因）
 */
// 11：其他雷達（找工作…）也抽關鍵字（2026-11-03，之前回報、還沒確認的再貼一次要重新判讀才有）
// 12：騎車（順騎、單車）、健走也算路線，各站沒寫時間的填出發時間、程式照距離推算（2026-11-05）
// 13：連續幾天、每天幾點到幾點的活動（市集、祭典）拆成每天一場，不再一整段連到半夜（2026-11-06）
// 14：其他雷達也只收單次的：每週固定場、固定攤位、沒約時間的刊登、沒寫哪天或超過 7 天的職缺不放上雷達（2026-11-10）
// 15：活動頁的地址最多 200 字（以前 80，國外的地址切掉國名就認不出國家、時區）（2026-11-16）
// 16：每週固定幾天開的（「週一至週五 13:00-20:00」）拆成接下來一週有開的每一天（2026-11-16）
// 17：台派雷達參考店家帳號的簡介（台派、營業時間、地址），記下哪些是從簡介讀的（2026-11-19）
// 18：台派雷達：店家在店裡發飄帶也算台派（2026-11-19）
// 19：「士林捷運站旁」查成永和的「捷運頂溪站」：修好車站名的查法，還沒確認的回報再貼一次重新判讀、重新定位（2026-11-19）
// 20：台派雷達看不出是台派的店家照樣讀出資料，可以送給管理者判斷（2026-11-20）
// 21：台派雷達記下判成台派的依據（台派用詞），算不算台派照管理者在管理頁決定的（2026-11-21）
// 22：台派雷達看不出是台派的，AI 抓可能是台派的說法給管理者判斷；店家自己帳號的表態貼文（回家投票、放小卡）也算介紹這家店（2026-11-22）
// 26：寫了縣市卻查到別縣市同名的路（「台北市 仁愛路大道」對到桃園大溪）不收、括號裡的地標也拿來查：還沒確認的回報再貼一次重新定位（2026-11-24）
// 41：台派雷達、書店雷達、美食品味收 Threads 個人頁，判讀說明多一條「【Threads 個人頁】」；美食品味的個人頁判斷是不是吃的店家（2026-11-30）
// 42：店家的營業時間看得懂每個月幾號、每月第幾個星期幾（「每個月10號20號30號」以前讀成每天）：還沒確認的回報再貼一次重新讀（2026-12-01）
// 43：台派雷達的標籤只放店家的特色（判讀說明改了；台派用詞、選舉表態的字、貼文的 hashtag 不直接收）（2026-12-01）
// 44：店名用帳號簡介、個人頁的時候先用帳號的名稱（顯示名稱），不要用 @ 後面的英文帳號（2026-12-01 使用者說的）
// 45：Threads 中文的帳號頁標題改用全形括號，帳號的名稱一直讀不到（店名只好用帳號）：修好了，還沒確認的回報再貼一次重新讀（2026-12-01）
// 46：新增景點雷達（sights）的判讀（2026-12-02）
// 47：狗狗陪伴改成寵物友善：收寵物友善店家、寵物活動、照顧寵物、走失協尋與送養（2026-12-03）
// 48：店家的餐廳、美容分細類（extra.sub，例如義式、美甲），台派雷達的冰品、早午餐改算餐廳（2026-12-03 使用者說餐廳、美容分細類）
// 49：政黨雷達收市政問題的回報（只有管理者，2026-12-06）
// 50：景點雷達收景點規劃（照順序的好幾站，咖啡、餐廳也算一站，extra.plan；2026-12-08）
// 51：景點規劃可以加同一個帳號的後續貼文（posts.plan_of、extra.plan.of，判讀時告訴 AI 是哪個規劃的後續；2026-12-08）
// 52：活動雷達收線上活動（限時預購開賣、線上講座直播、線上連署徵件報名；extra.online，地點寫「線上」，2026-12-08）
// 53：線上活動標題的例子不寫真實的單位名稱（AI 把例子的「台灣民主基金會」抄進文總貼文的關鍵字，2026-12-08）
// 54：收 90 天內開始的（原本 60 天）；活動頁的線上場次收進「線上」一段、加 KKTIX（2026-12-09）
// 55：寵物友善收 Threads 個人頁，判讀說明多一條「【Threads 個人頁】」（只判斷店家，2026-12-09）
// 56：餐廳的細類「冰品」也包括豆花、甜湯（台派的豆花、剉冰類型併進餐廳的冰品，2026-12-09）
// 57：台派雷達的攤車、行動咖啡有寫固定落腳地點和營業時間的算實體店家（武喵咖啡「暫時落腳於大稻埕職人巷巷尾」被判成市集擺攤，2026-12-09）
// 58：店家雷達判讀很不確定（low_confidence）、沒有地點的，也看發文帳號的簡介再判讀一次（@namoh_haomi 的貼文只寫「本店」，2026-12-09）
// 59：帳號名稱只有一個英文名字或暱稱（例如人名）、簡介寫了店名的，用簡介的店名（@namoh_haomi 名稱「Namo」、簡介寫店名，2026-12-09）
// 60：店名是只有英文名字的帳號名稱、簡介第一行是店名的，換成簡介第一行（bioNameInsteadOfPlainName，2026-12-09）
// 61：線上活動的地點「線上」不再被當成亂碼（運動部抽籤直播判讀失敗，2026-12-11；之前判讀失敗的再貼會重新判讀）
// 62：公民雷達同一件事在好幾個地點合成一筆（other_places，2026-12-13 使用者說遮陽傘是同一個問題、合成一個點）
// 63：台派雷達沒寫地點的店家記下判讀出來的店名（PlanItem.storeTitle），比對雷達上有沒有同名的（2026-12-16 使用者說店名一樣應該可以直接判斷重複）
// 64：洋流以外的雷達，貼文缺地點或時間的那一筆把讀到的留下來（PlanItem.draft），直接進補充資料的表單（2026-12-17 使用者說的）
// 65：店家（台派、書店、美食…）的地點寫國外的地址在那個國家查、記當地時區；活動漏了國家的照地址補（2026-12-19 使用者說要判讀得出巴黎的地址）
// 66：店家判讀很不確定的也把讀到的留下來（PlanItem.draft），補充資料的表單先填好（2026-12-20 貼個人頁結果是空白的）
// 67：台派、書店、美食、景點、寵物友善的判讀說明寫清楚國外的也收（Claude 把巴黎的店判成不收，2026-12-20）
// 68：台派雷達的選物雜貨分細類（SHOP_SUBS：花藝、眼鏡鐘錶、文具…，2026-12-21 使用者說的）
// 69：沒寫地點的市政問題也收，放在台北市政府大樓裡面（2026-12-22 使用者說的）
// 70：台派雷達只寫「本店」的當成沒寫地點、內文沒寫地點時用貼文的地點標記（2026-12-23 使用者說的，跟活動雷達一樣）
// 71：台派雷達不知道店名的留空（不填「未知」「台派咖啡店」）、地點標記是店名的當店名（2026-12-23）
// 72：餐廳的料理「台式小吃」改成「台式料理」，台菜餐廳、湯包分在這裡，不分到中式港式（2026-12-28 使用者說的）
// 73：公民雷達收在台灣某個地點辦的統戰活動，分到「統戰」類型（2026-12-29 使用者說的；只是談論、沒寫地點的評論照舊不收）
// 74：公民雷達的判讀說明開頭改寫成「市政問題、統戰活動兩種都收」（有地點的一國兩制論壇、沒寫地點的托育名額被擋掉）、貼文沒寫的區不要自己加（2026-12-29）
// 75：公民雷達寫清楚服務不夠、制度不好也是市政問題，沒有特定地點不是不收的理由（2026-12-29）
// 76：沒寫地點的市政問題真的放進市政府大樓（原本拿標題當地點去查、查不到就沒有位置，2026-12-29）
// 77：餐廳的料理多了「甜品」（豆花、甜湯、湯圓、仙草），原本豆花店有的分到咖啡、有的分到冰品（2026-12-30 使用者說的）
export const PLAN_VERSION = 78;

/** 判讀好、還沒寫進雷達的資料，存在 posts.confirm_plan */
interface StoredPlan {
  items: PlanItem[];
  early: string | null;
  /** 不是活動時 AI 說的理由 */
  note?: string | null;
  /** 用哪一版規則判讀的（PLAN_VERSION），舊資料沒有 */
  v?: number | string;
  /** 判讀出來的關鍵字（回報的人直接修改過才記）：放上雷達時跟最後的比，多出來的是手動加的（learnedTags.ts 記成候選） */
  judgedTags?: string[];
  /** 台派雷達：判成台派的依據，放上雷達後記下來（taipaiWords.ts，管理者決定算不算台派） */
  taipaiWord?: string;
  /** 台派雷達看不出是台派：AI 抓的可能是台派的說法（管理者判斷時採用或不算） */
  taipaiHints?: string[];
}

/** 存進 posts.confirm_plan：記下判讀規則的版本 */
/** 判讀規則的版本：管理者新增了類型，判讀說明跟著變，版本也跟著變（之前判讀、還沒確認的再貼會重新判讀） */
const planVersion = (): number | string => {
  const sig = customTypesSig();
  return sig ? `${PLAN_VERSION}.${sig}` : PLAN_VERSION;
};
const storePlan = (plan: StoredPlan): string => JSON.stringify({ ...plan, v: planVersion() });

/** 確認用的代碼：拿得到預覽的人才能確認（貼文 id 加鹽雜湊，不用另外存） */
const confirmToken = async (env: Env, postId: string): Promise<string> => sha1Hex(`confirm|${postId}|${await hashSalt(env)}`, 20);

/** 同一個地點、時段（固定據點的每一天）合成一筆預覽 */
export function previewOf(items: PlanItem[], now: number): PreviewItem[] {
  const groups = new Map<number, NonNullable<PlanItem['plan']>[]>();
  const merges = new Map<number, PlanItem['merge']>();
  const hints = new Map<number, string>();
  for (const it of items) {
    if (!it.plan || it.plan.end_at <= now) continue;
    groups.set(it.group, [...(groups.get(it.group) ?? []), it.plan]);
    if (it.merge) merges.set(it.group, it.merge);
    if (it.profileHint) hints.set(it.group, it.profileHint);
  }
  const out = [...groups.entries()].map(([group, plans]): PreviewItem => {
    const p = plans[0];
    const m = merges.get(group);
    const last = plans[plans.length - 1];
    return {
      kind: p.kind,
      title: p.title,
      item: p.item,
      placeText: p.place_text,
      lat: p.lat,
      lng: p.lng,
      approxArea: p.approx_area,
      spot: p.spot,
      startAt: p.start_at,
      endAt: p.end_at,
      allDay: p.all_day,
      endOpen: p.end_open,
      untilOpen: p.until_open,
      days: plans.length,
      lastStartAt: last.start_at,
      weekdays: p.weekdays ?? null,
      tz: p.tz ?? null,
      extra: p.extra ? (JSON.parse(p.extra) as Record<string, unknown>) : null,
      ...(m ? { update: { mode: m.mode, title: m.title } } : {}),
      ...(hints.has(group) ? { profileHint: hints.get(group) } : {}),
    };
  });
  return mergeSlots(out);
}

/** 同一個地點、同一種（固定據點或單次）的好幾個時段合成一筆，回報的人看到的是一個地點 */
function mergeSlots(items: PreviewItem[]): PreviewItem[] {
  const merged: PreviewItem[] = [];
  for (const p of items) {
    // 寵物友善的走失協尋、送養（2026-12-03）只標到區：同一區的兩隻是兩筆，不合在一起
    const same = p.kind === 'notice' ? undefined : merged.find((q) => q.placeText === p.placeText && q.spot === p.spot && q.kind === p.kind && (p.spot || sameDay(q.startAt, p.startAt)));
    if (!same) {
      merged.push(p);
      continue;
    }
    const slots = [...(same.slots ?? [{ startAt: same.startAt, endAt: same.endAt, endOpen: same.endOpen }]), { startAt: p.startAt, endAt: p.endAt, endOpen: p.endOpen }].sort((a, b) => a.startAt - b.startAt);
    Object.assign(same, {
      slots,
      endOpen: same.endOpen && p.endOpen,
      startAt: Math.min(same.startAt, p.startAt),
      endAt: Math.max(same.endAt, p.endAt),
      lastStartAt: Math.max(same.lastStartAt, p.lastStartAt),
      days: Math.max(same.days, p.days),
    });
  }
  return merged;
}

const sameDay = (a: number, b: number): boolean => Math.floor((a + 8 * 3600) / 86400) === Math.floor((b + 8 * 3600) / 86400);

/**
 * 店家那套（台派、書店、美食、寵物友善、景點、市政問題）判讀完就比對雷達上有沒有同一家
 * （2026-12-10 使用者說判讀後就判斷出已經在地圖上，選了直接說已經有，跟活動一樣）：
 * 同一個雷達、約 150 m 內、店名有包含關係（findSameStore，跟確認時寫進雷達的檢查一樣），有的話這一筆當成重複，不列在預覽、不用確認。
 * 只改這次回給回報的人的結果，存的判讀結果不動（確認時照樣再查一次）；景點規劃的一站不比（確認時也不比）。
 * 沒有位置、只有約略位置的（貼文沒寫地址）只比店名，同一個雷達上剛好一家同名的才算（findSameStoreByName，2026-12-14）；
 * 附近店名對不上的，貼文標了那家店自己的帳號、或位置幾乎一樣店名只差一個字也算（findSameStore，2026-12-14 Miss Mini）。
 * 台派雷達店名一樣就算，不管多遠、貼文有沒有寫地點（2026-12-16 使用者說店名一樣應該可以直接判斷重複）
 */
export async function markKnownStores(env: Env, post: Pick<PostRow, 'id' | 'module'>, items: PlanItem[]): Promise<PlanItem[]> {
  const module = moduleOf(post.module);
  return Promise.all(
    items.map(async (it) => {
      const p = it.plan;
      // 台派雷達：貼文沒寫地點的也比店名（2026-12-16；以前沒有地點就不比）
      if (!p && it.storeTitle && module === 'taipai') {
        const dup = await findSameStoreByName(env, it.storeTitle, post.id, module);
        return dup === null ? it : { ...it, reason: `duplicate_of_${dup}` };
      }
      if (!p || p.kind !== 'store' || isPlanStop(p.extra)) return it;
      const located = p.lat !== null && p.lng !== null && !p.approx_area;
      // 公民雷達的標題是問題的描述（「民生東路三段人行道坑洞」），不是店名，不只比名稱
      if (!located && module === 'party') return it;
      const dup = located ? await findSameStore(env, p.title, p.lat!, p.lng!, post.id, module) : await findSameStoreByName(env, p.title, post.id, module);
      return dup === null ? it : { ...it, plan: null, reason: `duplicate_of_${dup}` };
    }),
  );
}

/**
 * 有預覽就請回報的人確認；什麼都放不上去（找不到地點、不是發放、已結束）就直接回傳原因。
 * 兩種都附確認代碼：貼文沒寫地點或時間時，回報的人可以補充資料再判讀一次。
 */
export async function previewResult(env: Env, post: PostRow, plan: StoredPlan, existed: boolean, now: number): Promise<SubmitResult> {
  // 補充資料是一場一場的欄位（標題、時間、地點、地圖位置），先填好判讀出來的（v1.715 起每個雷達都有）
  const edit = { edit: editItemsOf(plan.items, moduleOf(post.module)) };
  const judge = judgeOf(post);
  const base = {
    existed,
    permalink: post.permalink ?? '',
    confirm: { postId: post.id, token: await confirmToken(env, post.id) },
    supplement: post.supplement ?? null,
    ...edit,
    ...(judge ? { judge } : {}),
  };
  const note = plan.note ? { note: plan.note } : {};
  if (plan.early && plan.early !== NOT_TAIPAI) return { ...base, outcome: summarize([plan.early]), reasons: [plan.early], events: [], ...note };
  // 雷達上已經有的店家當成重複
  const items = await markKnownStores(env, post, plan.items);
  const known = items.filter((it) => !it.plan && it.reason.startsWith('duplicate_of_'));
  // 台派雷達看不出是台派：讀出來的店家照預覽列出來，回報的人可以改、送給管理者判斷；
  // 讀出來的店家都已經在台派雷達上了（別人回報過、名單匯入的）：直接說已經有，不用送管理者
  // 一家都排不出來、也沒有已經在雷達上的（沒寫地點、不確定是哪一家）：沒有東西可以確認或送審，照下面一般的說缺什麼、補充資料
  // （2026-12-20 以前回一個空白的預覽）；補完還是 NOT_TAIPAI，照樣送管理者判斷
  if (plan.early === NOT_TAIPAI && (known.length > 0 || previewOf(items, now).length > 0)) {
    if (known.length > 0 && items.every((it) => !it.plan)) {
      const reasons = known.map((it) => it.reason);
      const events = await eventsForResult(env, post.id, reasons, now);
      return { ...base, outcome: 'duplicate', reasons, events, ...elsewhere(plan, items, events), ...(await supportsFor(env, post, plan, items, events)), ...note };
    }
    const failures = items.flatMap((it) => (!it.plan && it.fail ? [it.fail] : []));
    const events = known.length > 0 ? await eventsForResult(env, post.id, known.map((it) => it.reason), now) : [];
    return { ...base, outcome: 'needs_review', reasons: [NOT_TAIPAI], events, preview: previewOf(items, now), ...(failures.length > 0 ? { failures } : {}), ...(await supportsFor(env, post, plan, items, events)), ...note };
  }
  const reasons = items.filter((it) => !it.plan).map((it) => it.reason);
  const events = await eventsForResult(env, post.id, reasons, now);
  // 台派雷達上已經有這家店（不同貼文）：可以補充到那家店，台派分數 +1（2026-12-13）
  const supports = await supportsFor(env, post, plan, items, events);
  // 車掃路線的站另外列（一條路線一塊），不在一般的預覽、沒放上雷達的清單裡
  const single = items.filter((it) => !it.route);
  const preview = previewOf(single, now);
  const routes = routePreviews(items);
  const failures = single.flatMap((it) => (!it.plan && it.fail ? [it.fail] : []));
  const fails = { ...(failures.length > 0 ? { failures } : {}), ...(routes.length > 0 ? { routes } : {}) };
  if (preview.length === 0 && !routes.some((r) => r.stops.some((st) => st.status === 'listed'))) {
    const outcome = summarize(reasons);
    const why = outcome === 'not_listed' ? notListedWhy(items) : undefined;
    return { ...base, outcome, reasons, events, ...(why ? { why } : {}), ...fails, ...supports, ...(outcome === 'duplicate' ? elsewhere(plan, items, events) : {}) };
  }
  return { ...base, outcome: 'preview', reasons, events, preview, ...fails, ...(reviewsReports(post) ? { reviewFirst: true } : {}), ...supports };
}

/** 當成重複的店家裡，有沒有判讀出來的位置離雷達上那一家很遠的（SubmitResult.elsewhere） */
export function elsewhere(plan: Pick<StoredPlan, 'items'>, marked: PlanItem[], events: Array<Pick<EventOut, 'id' | 'lat' | 'lng'>>): { elsewhere?: true } {
  const far = marked.some((it, i) => {
    const p = plan.items[i]?.plan;
    if (it.plan || !p || p.kind !== 'store' || p.lat === null || p.lng === null || p.approx_area) return false;
    const ev = events.find((x) => it.reason === `duplicate_of_${x.id}`);
    return !!ev && ev.lat !== null && ev.lng !== null && farApart({ lat: ev.lat, lng: ev.lng }, { lat: p.lat, lng: p.lng });
  });
  return far ? { elsewhere: true } : {};
}

/**
 * 台派雷達的補充貼文（2026-12-13 使用者說回報的時候如果重複但不同貼文，就可以補充進去並增加台派分數）：
 * 讀出來的店家雷達上已經有了，列出可以補充到哪幾家、現在的狀態。
 * AI 看不出是台派的也給（2026-12-16 使用者說店家判斷出重複也要提供加入台派分數；以前只說已經有了），標 unsure
 */
async function taipaiOffers(env: Env, post: PostRow, plan: StoredPlan, marked: PlanItem[], events: EventOut[]): Promise<SupportOffer[]> {
  const ids = new Set(knownStoreIds(marked));
  if (!canSupport(post, plan) || ids.size === 0) return [];
  const stores = events.filter((ev) => ids.has(ev.id) && ev.kind === 'store');
  const unsure = plan.early === NOT_TAIPAI ? { unsure: true as const } : {};
  const offers = (await supportOffers(env, post.id, stores)).map((o) => ({ ...o, title: stores.find((x) => x.id === o.eventId)?.title ?? '', ...unsure }));
  // 還沒補充的：列出會一起補上的新標籤，回報的人可以拿掉不適合的再送（2026-12-14）
  return Promise.all(
    offers.map(async (o) => {
      const ev = stores.find((x) => x.id === o.eventId);
      if (o.status !== 'new' || !ev) return o;
      const have = Array.isArray(ev.extra?.tags) ? ev.extra.tags.filter((t): t is string => typeof t === 'string') : [];
      const tags = await newStoreTags(env, have, ev.title, supportTagsOf(plan, marked, ev.id));
      return tags.length > 0 ? { ...o, tags } : o;
    }),
  );
}

/** 這則能不能補充到雷達上的店家：台派雷達、有原文連結，AI 讀得出店家（看不出是台派的也可以） */
const canSupport = (post: PostRow, plan: StoredPlan): boolean => moduleOf(post.module) === 'taipai' && !!post.permalink && (plan.early === null || plan.early === NOT_TAIPAI);
/** 標成重複的是雷達上的哪幾家（markKnownStores） */
const knownStoreIds = (marked: PlanItem[]): number[] => [...new Set(marked.filter((it) => !it.plan && it.reason.startsWith('duplicate_of_')).map((it) => Number(it.reason.slice('duplicate_of_'.length))))];
async function supportsFor(env: Env, post: PostRow, plan: StoredPlan, marked: PlanItem[], events: EventOut[]): Promise<{ supports?: SupportOffer[] }> {
  const offers = await taipaiOffers(env, post, plan, marked, events);
  return offers.length > 0 ? { supports: offers } : {};
}

/**
 * 確認、送審核之後（或再貼一次同一則）的結果也附上可以補充到哪幾家（2026-12-16；以前只有預覽有，按了確認就沒了）。
 * 這則自己沒有放上雷達的店家、雷達上有同一家時，結果改成「雷達上已經有」
 */
async function withSupports(env: Env, post: PostRow, plan: StoredPlan | null, r: SubmitResult, now: number): Promise<SubmitResult> {
  if (!plan || !canSupport(post, plan)) return r;
  const marked = await markKnownStores(env, post, plan.items);
  const events = (await Promise.all(knownStoreIds(marked).map((id) => getEvent(env, id, now)))).filter((ev): ev is EventOut => !!ev);
  const { supports } = await supportsFor(env, post, plan, marked, events);
  if (!supports) return r;
  const confirm = { postId: post.id, token: await confirmToken(env, post.id) };
  const dup = r.outcome === 'not_listed' || r.outcome === 'no_place' ? { outcome: 'duplicate' as const, events } : {};
  return { ...r, ...dup, confirm, supports };
}
/** 放進雷達的結果裡有沒有重複的店家（台派雷達）：有的話判讀結果留著，之後還補充得進去 */
const keepsPlan = (post: PostRow, reasons: string[]): boolean => moduleOf(post.module) === 'taipai' && reasons.some((r) => r.startsWith('duplicate_of_'));

/** 回報的人、管理者勾掉不適合的標籤：只留選了的（只能拿掉、不能多加）；沒給（舊的網頁）照全部 */
export function keepChosenTags(tags: string[], chosen: unknown): string[] {
  if (!Array.isArray(chosen)) return tags;
  const keep = new Set(cleanTags(chosen.slice(0, 20)));
  return cleanTags(tags).filter((t) => keep.has(t));
}

/**
 * 回報的人按「補充到這家店」{ postId, token, eventId }：讀出來的店家就是雷達上的這一家（跟預覽一樣再比對一次；AI 看不出是台派的也收）；
 * 管理者的直接算進台派分數，其他人的送給管理者審核（taipaiSupports.ts）。回傳那家店現在的樣子（卡片上的台派分數）
 */
export async function supportStore(
  env: Env,
  body: { postId?: unknown; token?: unknown; eventId?: unknown; tags?: unknown },
  ip: string,
  now: number,
  device: string | null,
  admin: boolean,
): Promise<AddSupportResult & { event: EventOut | null; reward?: ReportReward }> {
  const post = await checkConfirm(env, body);
  if (moduleOf(post.module) !== 'taipai') throw new ReportError(400, '只有台派雷達的店家可以補充貼文');
  const eventId = typeof body.eventId === 'number' && Number.isSafeInteger(body.eventId) && body.eventId > 0 ? body.eventId : 0;
  if (!eventId) throw new ReportError(400, '要補充到哪一家店？');
  const plan = readPlan(post);
  if (!plan) throw new ReportError(409, '找不到這則的判讀結果，請重新貼一次連結');
  if (!canSupport(post, plan)) throw new ReportError(409, '這則貼文讀不出店家，不能補充台派分數');
  const items = await markKnownStores(env, post, plan.items);
  if (!items.some((it) => !it.plan && it.reason === `duplicate_of_${eventId}`)) throw new ReportError(409, '這則貼文讀出來的店家不是這一家，請重新貼一次連結');
  // 標籤：回報結果列出的新標籤，回報的人拿掉不適合的（body.tags 是留下的）
  const sp = supportPostOf(post, plan, keepChosenTags(supportTagsOf(plan, items, eventId), body.tags));
  const r = await addSupport(env, eventId, sp, plan.taipaiWord ?? null, admin, device, ip, now, mergeTagsAt(env, now));
  // 直接算進去的（管理者補充的）當場拿到順幣；送審核的通過時才給（adminDecideSupport）
  const reward = r.status === 'approved' ? await creditSupport(env, device, post.id, now) : null;
  return { ...r, event: await getEvent(env, eventId, now), ...(reward ? { reward } : {}) };
}

/** 補充貼文算進台派分數了：補充的人記一則、拿到一枚順幣（2026-12-17；算失敗不影響補充） */
const creditSupport = (env: Env, device: string | null, postId: string, now: number): Promise<ReportReward | null> =>
  creditReport(env, device, postId, now).catch((e) => (console.warn('support credit failed', e), null));

/** 補充的那則回報要存的 */
const supportPostOf = (post: PostRow, plan: StoredPlan, tags: string[]): SupportPost => ({
  id: post.id,
  permalink: post.permalink,
  username: post.username,
  posted_at: post.posted_at,
  text: post.text,
  tags,
  unsure: plan.early === NOT_TAIPAI ? (plan.note ?? '') : null,
});

/** 補充貼文審核通過時把讀到的新標籤補到店家上（taipaiSupports.ts 不 import events.ts，從這裡帶進去） */
export const mergeTagsAt =
  (env: Env, now: number): MergeTags =>
  (postId, placeKey, tags) =>
    mergeStoreTags(env, postId, placeKey, tags, now);

/** 補充貼文讀到的那家店（markKnownStores 標成 duplicate_of_這家的那一筆）判讀出來的標籤 */
function supportTagsOf(plan: StoredPlan, marked: PlanItem[], eventId: number): string[] {
  const i = marked.findIndex((it) => !it.plan && it.reason === `duplicate_of_${eventId}`);
  return i >= 0 ? planItemTags(plan.items[i]) : [];
}
const planItemTags = (it: PlanItem | undefined): string[] => {
  const tags = parseExtra(it?.plan?.extra)?.tags;
  return Array.isArray(tags) ? tags.filter((t): t is string => typeof t === 'string') : [];
};

/**
 * 補充貼文記標籤（2026-12-14）之前就補充的（tags 是 NULL）：照補充那則存的判讀結果找出那家店讀到的標籤記下來，
 * 已經通過的補到店家上（管理者跑一次）。判讀結果對不到那家店、但只讀出一家店的用那一家；店家已經下架的記空的
 */
export async function fillSupportTags(env: Env, now: number): Promise<Array<{ id: number; storeTitle: string; tags: string[]; added: string[] }>> {
  const { results } = await env.DB.prepare(
    "SELECT id, post_id, place_key, support_id, store_title, status FROM taipai_supports WHERE tags IS NULL AND status IN ('approved', 'pending') ORDER BY id LIMIT 200",
  ).all<{ id: number; post_id: string; place_key: string; support_id: string; store_title: string; status: string }>();
  const out: Array<{ id: number; storeTitle: string; tags: string[]; added: string[] }> = [];
  for (const r of results) {
    const post = await getPost(env, r.support_id);
    const plan = post ? readPlan(post) : null;
    const stores = await env.DB.prepare("SELECT id, place_text FROM events WHERE post_id = ? AND kind = 'store' AND status IN ('upcoming', 'active')")
      .bind(r.post_id)
      .all<{ id: number; place_text: string }>();
    const ev = stores.results.find((e) => placeKeyOf(e.place_text) === r.place_key);
    let tags: string[] = [];
    if (post && plan && ev) {
      tags = supportTagsOf(plan, await markKnownStores(env, post, plan.items), ev.id);
      const only = plan.items.filter((it) => it.plan?.kind === 'store');
      if (tags.length === 0 && only.length === 1) tags = planItemTags(only[0]);
    }
    await env.DB.prepare('UPDATE taipai_supports SET tags = ? WHERE id = ?').bind(JSON.stringify(tags), r.id).run();
    const added = r.status === 'approved' && tags.length ? await mergeStoreTags(env, r.post_id, r.place_key, tags, now) : [];
    out.push({ id: r.id, storeTitle: r.store_title, tags, added });
  }
  return out;
}

/** 台派雷達：管理者以外的回報一律先送給管理者審核，通過才放上雷達（2026-12-11 使用者說的；管理者自己回報的直接放） */
const reviewsReports = (post: PostRow): boolean => REVIEW_MODULES.includes(moduleOf(post.module));

const readPlan = (post: PostRow): StoredPlan | null => {
  try {
    const p = post.confirm_plan ? (JSON.parse(post.confirm_plan) as StoredPlan) : null;
    return p && Array.isArray(p.items) ? p : null;
  } catch {
    return null;
  }
};

function summarize(reasons: string[]): LinkOutcome {
  if (reasons.some((r) => r === 'active' || r === 'upcoming')) return 'added';
  if (reasons.some((r) => r.startsWith('attached_to_'))) return 'attached';
  if (reasons.some((r) => r.startsWith('duplicate_of_'))) return 'duplicate';
  if (reasons.some((r) => r === 'unlocated' || r === 'no_place')) return 'no_place';
  if (reasons.some((r) => r === 'not_event' || r === 'no_events')) return 'not_event';
  if (reasons.some((r) => r === 'garbled' || r === 'extraction_failed')) return 'failed';
  return 'not_listed';
}

/**
 * 之前回報過的貼文：以現在雷達上有沒有為準，不只看當時的判讀結果。
 * 當時的結果可能沒記到（管理者重跑、舊資料），或後來改過（補上位置、下架），
 * 所以雷達上有就是「已在雷達上」（重複的那一場算「雷達上已經有」），沒有就不說在雷達上。
 */
export function existedOutcome(reasons: string[], eventsOnRadar: number): LinkOutcome {
  const outcome = summarize(reasons);
  if (eventsOnRadar > 0) return outcome === 'duplicate' || outcome === 'attached' ? outcome : 'added';
  return outcome === 'added' || outcome === 'duplicate' || outcome === 'attached' ? 'not_listed' : outcome;
}

async function eventsForResult(env: Env, postId: string, reasons: string[], now: number): Promise<EventOut[]> {
  const ids = new Set<number>();
  const own = await env.DB.prepare("SELECT id FROM events WHERE post_id = ? AND status IN ('upcoming', 'active')").bind(postId).all<{ id: number }>();
  for (const r of own.results) ids.add(r.id);
  for (const r of reasons) {
    const m = /^(?:duplicate_of|attached_to)_(\d+)$/.exec(r);
    if (m) ids.add(Number(m[1]));
  }
  const out: EventOut[] = [];
  for (const id of ids) {
    const ev = await getEvent(env, id, now);
    if (ev && ev.endAt > now) out.push(ev);
  }
  return out.sort((a, b) => a.startAt - b.startAt);
}

async function countSince(env: Env, sql: string, binds: unknown[]): Promise<number> {
  return (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? 0;
}

/** 過去一小時的回報次數到上限了：告訴回報的人大約幾分鐘後可以再回報 */
async function checkHourlyLimit(env: Env, column: 'device' | 'ip_hash', value: string, max: number, now: number, who: string): Promise<void> {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n, MIN(created_at) AS first FROM submissions WHERE ${column} = ? AND created_at > ? AND ${NOT_SUPPLEMENT}`)
    .bind(value, now - 3600)
    .first<{ n: number; first: number | null }>();
  if ((r?.n ?? 0) < max) return;
  const wait = Math.max(1, Math.ceil(((r?.first ?? now) + 3600 - now) / 60));
  throw new ReportError(429, `回報太頻繁了：${who}一小時最多回報 ${max} 則，約 ${wait} 分鐘後可以再回報`);
}

/** 回報次數：主要看同一個瀏覽器；IP 放寬（很多人共用一個 IP），只擋清掉瀏覽器資料一直灌的；全站也有上限 */
export async function checkSubmitLimits(env: Env, ip: string, now: number, device: string | null, admin = false): Promise<void> {
  if (device) await checkHourlyLimit(env, 'device', device, admin ? SUBMIT_ADMIN_PER_HOUR : SUBMIT_PER_DEVICE_PER_HOUR, now, '同一個瀏覽器');
  await checkHourlyLimit(env, 'ip_hash', ip, device ? SUBMIT_PER_IP_PER_HOUR : SUBMIT_PER_IP_NO_DEVICE, now, '同一個網路');
  const all = await countSince(env, `SELECT COUNT(*) AS n FROM submissions WHERE created_at > ? AND ${NOT_SUPPLEMENT}`, [now - 3600]);
  if (all >= SUBMIT_GLOBAL_PER_HOUR) throw new ReportError(429, '目前回報的人太多，請稍後再試');
}

export { UNREADABLE_POST } from './sources/link';

/**
 * Threads 貼文在這個雷達的貼文 id（v1.773 使用者說不同雷達同樣的 Threads 連結可以重複使用）：每個雷達各記一筆，各自判讀、確認、放上雷達。
 * 第一個貼的雷達用 link-<代碼>（以前的都是這樣，不用搬）；別的雷達用 link-<代碼>.<雷達>（「.」不會出現在 Threads 的代碼裡）。
 * YouTube 社群貼文（v1.806）一樣，開頭是 yt-
 */
export async function linkPostId(env: Env, code: string, module: ModuleId, prefix: 'link' | 'yt' = 'link'): Promise<string> {
  const first = `${prefix}-${code}`;
  const own = `${first}.${module}`;
  const { results } = await env.DB.prepare('SELECT id, module FROM posts WHERE id IN (?, ?)').bind(first, own).all<{ id: string; module: string | null }>();
  if (results.some((r) => r.id === own)) return own;
  const had = results.find((r) => r.id === first);
  return !had || moduleOf(had.module) === module ? first : own;
}
/** 貼文 id 的 Threads 代碼：拿掉開頭的 link-、spot- 和最後的 .雷達 */
export const threadsCodeOf = (postId: string): string => postId.replace(/^(?:link|spot)-/, '').replace(/\.[a-z]+$/, '');
/** 貼文 id 的 YouTube 貼文代碼：拿掉開頭的 yt- 和最後的 .雷達 */
export const youtubeIdOf = (postId: string): string => postId.replace(/^yt-/, '').replace(/\.[a-z]+$/, '');

/**
 * 之前有人貼過這一則：還沒確認（或說判讀錯了）的再給這個人看一次預覽、放上雷達的講現在雷達上有沒有（result）；
 * 回報的人刪掉的、判讀規則改過、當時判讀失敗的要重新判讀（result 是 null）
 */
async function earlierReport(env: Env, postId: string, module: ModuleId, now: number): Promise<{ existing: PostRow | null; result: SubmitResult | null }> {
  const existing = await getPost(env, postId);
  // 台派雷達送給管理者審核的：講現在的狀態（審核沒通過的，從別的雷達貼可以重新判讀）
  const decided = reviewResult(existing, module);
  if (decided) return { existing, result: existing && decided.outcome === 'in_review' ? await withSupports(env, existing, readPlan(existing), decided, now) : decided };
  // 之前有人貼過但還沒確認（或說判讀錯了）：再給這個人看一次預覽，讓他確認；回報的人刪掉的，重新判讀
  const waiting = existing && (existing.confirm_state === 'pending' || existing.confirm_state === 'rejected' || existing.confirm_state === 'withdrawn' || existing.confirm_state === 'refused');
  // 還沒放上雷達、這次從別的模組貼（例如先在洋流貼了狗狗陪伴的徵人文）：改成這個模組重新判讀。
  // 只有活動頁會這樣：Threads 連結每個雷達各記一筆（linkPostId），不用搬
  const moved = !!existing && !!waiting && moduleOf(existing.module) !== module;
  if (moved) await env.DB.prepare('UPDATE posts SET module = ? WHERE id = ?').bind(module, postId).run();
  const stored = waiting && !moved ? readPlan(existing) : null;
  // 存的判讀結果是舊版規則的、或當時判讀失敗：重新判讀
  if (existing && waiting && stored && stored.early !== 'extraction_failed' && stored.v === planVersion()) return { existing, result: await previewResult(env, existing, stored, true, now) };
  if (existing && !waiting) {
    const last = await env.DB.prepare("SELECT result FROM submissions WHERE post_id = ? AND result IS NOT NULL AND result != '\"supplement\"' ORDER BY id DESC LIMIT 1")
      .bind(postId)
      .first<{ result: string }>();
    // 補充資料的紀錄存的是 "supplement"，不是判讀結果
    const parsed = last ? (JSON.parse(last.result) as unknown) : [];
    const reasons = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    const events = await eventsForResult(env, postId, reasons, now);
    const plan = readPlan(existing);
    // 台派雷達：確認時才發現重複、自己沒放上店家的，2026-12-16 以前沒留判讀結果：重新判讀，才知道可以補充到哪一家
    if (!plan && keepsPlan(existing, reasons) && events.length > 0 && events.every((ev) => ev.post.id !== postId)) return { existing, result: null };
    const result: SubmitResult = { existed: true, outcome: existedOutcome(reasons, events.length), reasons, events, permalink: existing.permalink ?? '' };
    return { existing, result: await withSupports(env, existing, plan, result, now) };
  }
  return { existing, result: null };
}

/** 判讀中的貼文（posts.judging_at）超過這麼久還沒清掉：當成那次被中斷了，重新判讀 */
const JUDGING_STALE_SEC = 90;
/** 再送一次時，同一則還在判讀：最多等這麼久（毫秒），每 2 秒看一次 */
const JUDGING_WAIT_MS = 40_000;

/**
 * 同一則還在判讀（v1.799 使用者說手機判讀中放到背景還能不能繼續：伺服器照樣做完，網頁回到畫面自動再送一次）：
 * 等它做完再往下（之後 earlierReport 會拿到存好的結果）；等太久回 409，網頁過一下再送
 */
async function waitForJudging(env: Env, postId: string): Promise<void> {
  const until = Date.now() + JUDGING_WAIT_MS;
  for (;;) {
    const row = await env.DB.prepare('SELECT judging_at FROM posts WHERE id = ?').bind(postId).first<{ judging_at: number | null }>();
    const at = row?.judging_at ?? null;
    if (at === null || Math.floor(Date.now() / 1000) - at > JUDGING_STALE_SEC) return;
    if (Date.now() > until) throw new ReportError(409, '這則還在判讀中，請等一下');
    await new Promise((r) => setTimeout(r, 2000));
  }
}

/** 處理使用者貼上的連結：讀貼文、AI 判讀、定位，回傳結果 */
/** admin：帶了管理 token 的（每小時可以回報 SUBMIT_ADMIN_PER_HOUR 則） */
/** planOf：景點規劃的後續貼文，加到哪個規劃（規劃其中一站的 events.id；2026-12-08） */
export async function submitLink(env: Env, input: string, ip: string, now: number, device: string | null = null, module: ModuleId = DEFAULT_MODULE, admin = false, planOf: number | null = null): Promise<SubmitResult> {
  assertReportsOpen(env, module);
  const follow = planOf !== null ? await followTarget(env, planOf, module) : null;
  // 只有管理者能回報的雷達（2026-12-06 政黨雷達；2026-12-11 公民雷達開放所有人回報、送管理者審核，現在沒有）
  if (ADMIN_ONLY_MODULES.includes(module) && !admin) throw new ReportError(403, ADMIN_ONLY_TEXT);
  // 台派雷達、書店雷達收的是店家，不收活動頁
  if (isStoreModule(module) && (parseAccupassUrl(input) || parseOpentixUrl(input) || parsePeatixUrl(input) || parseLumaUrl(input))) {
    throw new ReportError(
      400,
      module === 'books'
        ? '書店雷達收的是書店，請貼介紹書店的 Threads 貼文或書店個人頁的連結（書店的活動請到活動雷達回報）'
        : module === 'sights'
          ? '景點雷達收的是景點，請貼介紹景點的 Threads 貼文連結（活動請到活動雷達回報）'
          : module === 'party'
            ? '公民雷達收的是某個地點的市政問題，請貼講這個問題的 Threads 貼文連結'
            : '台派雷達收的是店家，請貼介紹台派店家的 Threads 貼文或店家個人頁的連結',
    );
  }
  // YouTube 社群貼文（v1.806）：台派、書店雷達先不收（店家那套要讀 Threads 帳號的簡介）
  const yt = parseYoutubePostUrl(input);
  if (yt && isStoreModule(module)) throw new ReportError(400, module === 'sights' || module === 'party' ? `${module === 'party' ? '公民雷達' : '景點雷達'}目前只收 Threads 貼文的連結` : `${module === 'books' ? '書店雷達' : '台派雷達'}目前只收 Threads 貼文、個人頁的連結`);
  if (yt) return submitYoutube(env, yt, ip, now, device, module, admin);
  // 活動頁：ACCUPASS 活動通（v1.590）、OPENTIX（v1.591）、Peatix（v1.735）、Luma（v1.736）、KKTIX（2026-12-09）
  const acc = parseAccupassUrl(input);
  if (acc) return submitEventPage(env, { site: 'accupass', link: acc }, ip, now, device, module, admin);
  const otx = parseOpentixUrl(input);
  if (otx) return submitEventPage(env, { site: 'opentix', link: otx }, ip, now, device, module, admin);
  const ptx = parsePeatixUrl(input);
  if (ptx) return submitEventPage(env, { site: 'peatix', link: ptx }, ip, now, device, module, admin);
  const lum = parseLumaUrl(input);
  if (lum) return submitEventPage(env, { site: 'luma', link: lum }, ip, now, device, module, admin);
  const ktx = parseKktixUrl(input);
  if (ktx) return submitEventPage(env, { site: 'kktix', link: ktx }, ip, now, device, module, admin);
  if (isKktixMainUrl(input)) throw new ReportError(400, 'kktix.com/events/… 的網址讀不到，請貼主辦的活動頁（https://主辦名稱.kktix.cc/events/...，在活動頁網址列複製）');
  // Threads 個人頁（2026-11-30）：台派雷達、書店雷達、美食品味收，帳號的名稱、簡介判斷店家
  const profile = parseThreadsProfileUrl(input);
  if (profile && follow) throw new ReportError(400, FOLLOW_LINK_TEXT);
  if (profile) return submitProfile(env, profile, ip, now, device, module, admin);
  const link = await resolveThreadsLink(input);
  if (!link && follow) throw new ReportError(400, FOLLOW_LINK_TEXT);
  if (!link) throw new ReportError(400, '找不到 Threads 貼文或活動頁的連結，請貼上 Threads 貼文（https://www.threads.com/@帳號/post/...）、YouTube 社群貼文（https://www.youtube.com/post/...）、活動通（https://www.accupass.com/event/...）、OPENTIX（https://www.opentix.life/event/...）、Peatix（https://peatix.com/event/...）、Luma（https://luma.com/...）或 KKTIX（https://主辦名稱.kktix.cc/events/...）的網址');
  const postId = await linkPostId(env, link.code, module);

  await waitForJudging(env, postId);
  if (module === 'sights') await followCheck(env, postId, follow);
  const earlier = await earlierReport(env, postId, module, now);
  if (earlier.result) return earlier.result;
  const existing = earlier.existing;

  const postedAt = shortcodeToUnix(link.code, now);
  if (postedAt === null) throw new ReportError(400, '這個連結看起來不是 Threads 貼文');
  if (now - postedAt > linkAgeOf(module)) throw new ReportError(400, tooOldText(module));

  await checkSubmitLimits(env, ip, now, device, admin);

  const t0 = Date.now();
  const fetched = await fetchThreadsPost(link.code);
  // Threads 對刪除、私人帳號、限制觀看的貼文都回同一個「無法顯示串文」頁面，分不出是哪一種
  if (fetched.status === 'gone') throw new ReportError(404, UNREADABLE_POST);
  if (fetched.status === 'no_text') throw new ReportError(422, '這則貼文沒有文字，雷達只能判讀有寫時間地點的文字');
  if (fetched.status === 'error') {
    console.warn(`embed fetch failed for ${link.code}: ${fetched.message}`);
    throw new ReportError(502, '暫時讀不到這則貼文，請稍後再試');
  }

  const username = fetched.username ?? link.username;
  // 景點規劃的後續貼文要是同一個帳號發的（使用者選的：同一個帳號的誰都可以直接加）
  if (follow && !sameAccount(username, follow.username)) throw new ReportError(400, `後續貼文要是同一個帳號${follow.username ? `（@${follow.username}）` : ''}發的；別人的貼文請按「＋回報」另外回報`);
  const permalink = username ? `https://www.threads.com/@${username}/post/${link.code}` : `https://www.threads.com/t/${link.code}`;
  const text = withLocationTag(fetched.text, fetched.location);
  return judgeReported(env, { id: postId, username, text, permalink, postedAt, source: 'link', t0, planOf: follow?.root ?? null }, existing, ip, device, module, now);
}

const FOLLOW_LINK_TEXT = '後續貼文請貼 Threads 貼文的連結（https://www.threads.com/@帳號/post/...）';
/** 帳號一樣嗎（大小寫不分；沒有帳號的不算） */
export const sameAccount = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * 景點規劃的後續貼文（2026-12-08 使用者說後續還有貼文可以用補充的方式加進去）：從規劃的其中一站找到規劃
 * （第一則貼文、名稱、最後一站是第幾站、發文的帳號）
 */
async function followTarget(env: Env, eventId: number, module: ModuleId): Promise<PlanInfo> {
  if (module !== 'sights') throw new ReportError(400, '只有景點雷達的景點規劃可以加後續貼文');
  const ev = await env.DB.prepare("SELECT post_id, extra FROM events WHERE id = ? AND status IN ('upcoming', 'active')").bind(eventId).first<{ post_id: string; extra: string | null }>();
  const p = parseExtra(ev?.extra ?? null)?.plan as { title?: unknown; n?: unknown; of?: unknown } | undefined;
  const info = ev && p && typeof p.title === 'string' && typeof p.n === 'number' ? await planInfo(env, typeof p.of === 'string' ? p.of : ev.post_id) : null;
  if (!info) throw new ReportError(404, '找不到這個景點規劃，可能已經下架了');
  return info;
}

/**
 * 景點雷達：這則已經在規劃裡、已經另外放上雷達的不能當後續貼文；
 * 之前判讀的不是加到這個規劃（或這次是一般回報、之前是當後續貼文判讀的）：存的判讀結果不用，重新判讀
 */
async function followCheck(env: Env, postId: string, follow: PlanInfo | null): Promise<void> {
  if (follow && (postId === follow.root || follow.posts.includes(postId))) throw new ReportError(409, '這則已經在這個景點規劃裡了');
  const ex = await getPost(env, postId);
  if (!ex) return;
  if (follow && ex.confirm_state === 'confirmed') throw new ReportError(409, '這則貼文已經另外放上雷達了，不能再加到景點規劃');
  const waiting = ex.confirm_state === 'pending' || ex.confirm_state === 'rejected' || ex.confirm_state === 'withdrawn' || ex.confirm_state === 'refused';
  if (waiting && (ex.plan_of ?? null) !== (follow?.root ?? null)) await env.DB.prepare('UPDATE posts SET confirm_plan = NULL WHERE id = ?').bind(postId).run();
}

/**
 * YouTube 社群貼文（v1.806 使用者問 YouTube 的貼文能不能判讀）：跟 Threads 貼文一樣讀內文、AI 判讀、等回報的人確認；
 * 發文時間照頁面寫的（代碼看不出時間，要先讀才知道有沒有太舊）
 */
async function submitYoutube(env: Env, yt: YoutubeLink, ip: string, now: number, device: string | null, module: ModuleId, admin = false): Promise<SubmitResult> {
  const postId = await linkPostId(env, yt.id, module, 'yt');
  await waitForJudging(env, postId);
  const earlier = await earlierReport(env, postId, module, now);
  if (earlier.result) return earlier.result;

  await checkSubmitLimits(env, ip, now, device, admin);

  const t0 = Date.now();
  const fetched = await fetchYoutubePost(yt.id);
  if (fetched.status === 'gone') throw new ReportError(404, 'YouTube 上找不到這則貼文：可能已經刪除，或只有頻道會員看得到');
  if (fetched.status === 'no_text') throw new ReportError(422, '這則貼文沒有文字，雷達只能判讀有寫時間地點的文字');
  if (fetched.status === 'error') {
    console.warn(`youtube fetch failed for ${yt.id}: ${fetched.message}`);
    throw new ReportError(502, '暫時讀不到這則 YouTube 貼文，請稍後再試');
  }
  const postedAt = fetched.postedAt !== null && fetched.postedAt <= now + 3600 ? fetched.postedAt : now;
  if (now - postedAt > linkAgeOf(module)) throw new ReportError(400, tooOldText(module));
  return judgeReported(env, { id: postId, username: fetched.username, text: fetched.text, permalink: youtubePermalink(yt.id), postedAt, source: 'youtube', t0 }, earlier.existing, ip, device, module, now);
}

/** 收 Threads 個人頁的雷達（判斷店家） */
export const PROFILE_MODULES: readonly ModuleId[] = ['taipai', 'books', 'food', 'dog'];
/** 個人頁回報的貼文 id：prof-帳號.雷達（帳號的「.」換成「-」，帳號不會有「-」；每個雷達各記一筆） */
export const profilePostId = (username: string, module: ModuleId): string => `prof-${username.toLowerCase().replace(/\./g, '-')}.${module}`;
/** 個人頁回報的帳號 */
export const profileUsernameOf = (postId: string): string => postId.replace(/^prof-/, '').replace(/\.[a-z]+$/, '').replace(/-/g, '.');
/** 個人頁存成回報的內容（判讀說明認「【Threads 個人頁】」開頭；卡片顯示第一行以後） */
export function profilePostText(p: ThreadsProfile): string {
  return [`【Threads 個人頁】@${p.username}（回報的人貼的是這個帳號的個人頁，沒有貼文）`, `名稱：${p.name ?? p.username}`, `簡介：${p.bio ?? '（沒有簡介）'}`].join('\n');
}

/**
 * 回報 Threads 個人頁（2026-11-30 使用者問直接貼個人頁能不能判斷台派店家，說好、美食品味也開放）：
 * 沒登入讀得到的只有帳號名稱和簡介（讀不到個人頁的貼文），照店家的判讀說明判斷；同一個帳號在同一個雷達只算一家店。
 * 台派雷達簡介看不出台派的，照舊可以送給管理者判斷；帳號不見了（重讀時 404）自動下架
 */
async function submitProfile(env: Env, username: string, ip: string, now: number, device: string | null, module: ModuleId, admin = false): Promise<SubmitResult> {
  if (!PROFILE_MODULES.includes(module)) throw new ReportError(400, 'Threads 個人頁只有台派雷達、書店雷達、美食雷達、寵物友善收（判斷店家）；這個雷達請貼貼文的連結');
  const postId = profilePostId(username, module);
  await waitForJudging(env, postId);
  const earlier = await earlierReport(env, postId, module, now);
  if (earlier.result) return earlier.result;
  await checkSubmitLimits(env, ip, now, device, admin);
  const t0 = Date.now();
  const r = await fetchProfilePage(username);
  if (r.status === 'gone') throw new ReportError(404, '找不到這個 Threads 帳號，可能改名、刪除了，或是私人帳號');
  if (r.status === 'error') throw new ReportError(502, '暫時讀不到這個帳號，請稍後再試');
  if (!r.profile.name && !r.profile.bio) throw new ReportError(422, '這個帳號沒有名稱和簡介，雷達判斷不了是哪家店；請貼介紹這家店的貼文連結');
  return judgeReported(
    env,
    { id: postId, username: r.profile.username, text: profilePostText(r.profile), permalink: `https://www.threads.com/@${r.profile.username}`, postedAt: now, source: 'profile', t0 },
    earlier.existing,
    ip,
    device,
    module,
    now,
  );
}

/** 讀到的 Threads、YouTube 貼文、Threads 個人頁：存起來、AI 判讀，回傳預覽（等回報的人確認才放上雷達） */
async function judgeReported(
  env: Env,
  /** t0：開始讀貼文的時間（毫秒），記判讀花了多久 */
  /** planOf：景點規劃的後續貼文，加到哪個規劃（規劃第一則貼文的 id） */
  p: { id: string; username: string | null; text: string; permalink: string; postedAt: number; source: 'link' | 'youtube' | 'profile'; t0: number; planOf?: string | null },
  existing: PostRow | null,
  ip: string,
  device: string | null,
  module: ModuleId,
  now: number,
): Promise<SubmitResult> {
  const { id: postId, username, text, permalink, postedAt } = p;
  await storePost(env, { id: postId, username, text, permalink, posted_at: postedAt, keyword: null, source: p.source, module }, now);
  // 等回報的人確認才放上雷達；排程也不會自己判讀
  // judging_at：判讀中（手機斷線、再送一次的那次等它做完）
  await env.DB.prepare("UPDATE posts SET checked_at = ?, text = ?, confirm_state = 'pending', judging_at = ?, plan_of = ? WHERE id = ?").bind(now, text, now, p.planOf ?? null, postId).run();
  await env.DB.prepare('INSERT INTO submissions (post_id, ip_hash, device, created_at) VALUES (?, ?, ?, ?)').bind(postId, ip, device, now).run();

  const post = await getPost(env, postId);
  if (!post) throw new ReportError(500, 'post not stored');
  let plan: StoredPlan;
  try {
    plan = await planPost(env, post, now);
  } catch (e) {
    // Workers AI 暫時出錯：貼文已存，回報的人再貼一次就會重新判讀
    console.warn(`plan failed for ${postId}: ${String(e)}`);
    await env.DB.prepare('UPDATE posts SET judging_at = NULL WHERE id = ?').bind(postId).run();
    return { existed: false, outcome: 'failed', reasons: ['extraction_failed'], events: [], permalink };
  }
  const judgeMs = Date.now() - p.t0;
  await env.DB.prepare('UPDATE posts SET confirm_plan = ?, judging_at = NULL, judge_ms = ? WHERE id = ?').bind(storePlan(plan), judgeMs, postId).run();
  // 判讀結果（用哪個模型）planPost 剛存進去，重讀一次
  const judged = (await getPost(env, postId)) ?? post;
  return previewResult(env, { ...judged, judge_ms: judgeMs, permalink }, plan, !!existing, now);
}

/**
 * 活動頁的網站（ACCUPASS 活動通、OPENTIX、Peatix、Luma）：貼文 id 的開頭、source、顯示的名字、活動頁網址、怎麼讀
 */
type PageLink = { site: 'accupass'; link: AccupassLink } | { site: 'opentix'; link: OpentixLink } | { site: 'peatix'; link: PeatixLink } | { site: 'luma'; link: LumaLink } | { site: 'kktix'; link: KktixLink };
const PAGE_SITES = {
  accupass: { prefix: 'acc', name: '活動通', permalink: accupassPermalink, fetch: (l: PageLink['link']) => fetchAccupass(l as AccupassLink) },
  opentix: { prefix: 'otx', name: 'OPENTIX', permalink: opentixPermalink, fetch: (l: PageLink['link']) => fetchOpentix(l as OpentixLink) },
  peatix: { prefix: 'ptx', name: 'Peatix', permalink: peatixPermalink, fetch: (l: PageLink['link']) => fetchPeatix(l as PeatixLink) },
  luma: {
    prefix: 'lum',
    name: 'Luma',
    permalink: lumaPermalink,
    fetch: (l: PageLink['link']) => fetchLuma(l as LumaLink),
    // 主辦的日曆、城市頁也是 luma.com/名稱，讀不到單一活動
    gone: 'Luma 上找不到這場活動：可能已經刪除，或貼的是日曆、活動列表的網址（請貼單一活動的網址）',
  },
  // KKTIX（2026-12-09）：多場次的頁面再一場一場讀（kktix.ts）
  kktix: { prefix: 'ktx', name: 'KKTIX', permalink: kktixPermalink, fetch: (l: PageLink['link']) => fetchKktix(l as KktixLink) },
} as const;
type PageSite = keyof typeof PAGE_SITES;
/** 貼文 id（acc-編號、otx-編號、ptx-編號、lum-代碼）→ 哪個網站、活動編號 */
const pageOfPostId = (postId: string): { site: PageSite; id: string } | null => {
  const m = /^(acc|otx|ptx|lum|ktx)-([\w-]+)$/.exec(postId);
  if (!m) return null;
  const site = (Object.keys(PAGE_SITES) as PageSite[]).find((k) => PAGE_SITES[k].prefix === m[1])!;
  return { site, id: m[2] };
};

/** 活動頁讀不到時講原因 */
function pageError(site: PageSite, f: Exclude<PageFetch, { status: 'ok' }>): ReportError {
  const s: { name: string; gone?: string } = PAGE_SITES[site];
  const name = s.name;
  if (f.status === 'gone') return new ReportError(404, s.gone ?? `${name}上找不到這場活動，可能已經刪除或下架了`);
  console.warn(`${site} fetch failed: ${f.message}`);
  return new ReportError(502, `暫時讀不到${name}的活動頁，請稍後再試`);
}

/**
 * 一場的時間地點 → 一場一場（跟回報的人直接修改的格式一樣）：3 天以內是一場；更長的（展覽、好幾天的市集）每天照開始、結束的時刻各一場，
 * 從還沒結束的那天起最多 6 天；沒寫開始時間、地點的回傳原因
 */
/** 從活動頁排出來的一場：多記場地名稱（地址門牌查不到時用場地名稱查） */
export type PageActivity = ManualActivity & { venue: string | null };

export function sessionActivities(ev: PageSession, now: number): PageActivity[] | string {
  const start = pageTime(ev.startDate);
  if (!Number.isFinite(start)) return '活動頁沒有寫開始時間';
  const place = [...(ev.address ?? ev.venue ?? '').replace(/\s+/g, ' ').trim()].slice(0, PLACE_MAX).join('');
  if (!place) return '活動頁沒有寫地點';
  const end = pageTime(ev.endDate);
  const title = [...ev.name].slice(0, 60).join('');
  // 活動頁附了經緯度（Peatix）：直接當位置
  const pin = ev.lat !== undefined && ev.lng !== undefined ? { lat: ev.lat, lng: ev.lng } : { lat: null, lng: null };
  const one = (startAt: number, endAt: number | null): PageActivity => ({ title, startAt, endAt, place, ...pin, venue: ev.venue });
  const endAt = Number.isFinite(end) && end > start ? end : null;
  if (endAt === null || endAt - start <= PAGE_ONE_SPAN_SEC) return [one(start, endAt)];
  const tod = (t: number): number => (((t + 8 * 3600) % 86400) + 86400) % 86400;
  const [s0, e0] = [tod(start), tod(endAt)];
  const out: PageActivity[] = [];
  let last: PageActivity | null = null;
  for (let day = start - s0; day <= endAt - e0 && out.length < 6; day += 86400) {
    last = one(day + s0, e0 > s0 ? day + e0 : null);
    if ((last.endAt ?? last.startAt + 7200) > now) out.push(last);
  }
  // 每一天都過了：照最後一天（會判成已經結束）
  return out.length > 0 ? out : [last ?? one(start, endAt)];
}

/** 線上的一場（2026-12-09 使用者選收進清單的「線上」一段）：地點寫「線上」、不查地圖、不拆成每天 */
export function onlineSessionActivity(ev: PageSession): PageActivity | string {
  const start = pageTime(ev.startDate);
  if (!Number.isFinite(start)) return '活動頁沒有寫開始時間';
  const end = pageTime(ev.endDate);
  return { title: [...ev.name].slice(0, 60).join(''), startAt: start, endAt: Number.isFinite(end) && end > start ? end : null, place: ONLINE_PLACE, lat: null, lng: null, venue: null };
}

/**
 * 整頁 → 一場一場：取消的不收（OPENTIX 的巡演每個地點各一場），線上的場次地點寫「線上」（2026-12-09 起收），最多 MAX_EDIT_ITEMS 場；
 * 一場都不能收時回傳原因
 */
export function pageActivities(page: EventPage, now: number): PageActivity[] | string {
  const live = page.sessions.filter((s) => !s.cancelled);
  if (live.length === 0) return '這場活動已經取消了';
  // Peatix 的時間沒寫時區：實體的只收在台灣的，線上的不知道是哪裡的時間，不收
  const online = live.filter((s) => s.online && !s.zoneless);
  const offline = live.filter((s) => !s.online && !s.abroad);
  if (online.length === 0 && offline.length === 0)
    return live.every((s) => s.online) ? '這是線上活動，Peatix 的活動頁沒寫時區，雷達不收' : '這場活動不在台灣（Peatix 的活動頁沒寫時區，雷達只收在台灣的場次）';
  const acts: PageActivity[] = [];
  let why = '';
  for (const s of offline) {
    const a = sessionActivities(s, now);
    if (typeof a === 'string') why = a;
    else acts.push(...a);
  }
  for (const s of online) {
    const a = onlineSessionActivity(s);
    if (typeof a === 'string') why = a;
    else acts.push(a);
  }
  if (acts.length === 0) return `${why}，雷達放不上去`;
  // 還沒結束的先，照時間排
  const ended = (a: PageActivity): boolean => (a.endAt ?? a.startAt + 7200) <= now;
  return acts.sort((a, b) => Number(ended(a)) - Number(ended(b)) || a.startAt - b.startAt).slice(0, MAX_EDIT_ITEMS);
}

/** 活動頁 → 預覽用的判讀結果：時間地點照活動頁、只有分類（主題）和關鍵字問 AI（問不到就照內文寫到的常見詞） */
async function planEventPage(env: Env, page: EventPage, text: string, now: number): Promise<StoredPlan> {
  const acts = pageActivities(page, now);
  if (typeof acts === 'string') throw new ReportError(422, acts);
  const common = [...MODULE_TAGS[DEFAULT_MODULE], ...(await adoptedTags(env, DEFAULT_MODULE))];
  let topic: string | null = null;
  let tags = postTags(null, text, common);
  try {
    const { extraction } = await extractFromPost(env, text, now, now, { spec: ACTIVITY_SPEC });
    topic = cleanTopic((extraction?.events[0]?.extra as { topic?: unknown } | null | undefined)?.topic);
    tags = postTags(extraction?.tags ?? null, text, common);
  } catch (e) {
    console.warn(`event page topic failed: ${String(e)}`);
  }
  await pinByVenue(env, acts);
  const items = await planManual(env, acts.map(({ venue: _venue, ...a }) => ({ ...a, topic, tags })), now, text, null, tags);
  return { items, early: null, judgedTags: tags };
}

/** 場地名稱最後的廳名（「桃園展演中心展演廳」→「桃園展演中心」）：地圖上通常只有整棟建築的名字 */
export const venueBuilding = (venue: string): string => {
  const b = venue.replace(/\s*(?:展演廳|演藝廳|音樂廳|演奏廳|大劇院|戲劇院|實驗劇場|小劇場|劇場|大廳|會議廳|演講廳|中正堂)$/, '').trim();
  // 剩太短的（「國家音樂廳」→「國家」）就是整個名字
  return [...b].length >= 4 ? b : venue;
};

/**
 * 地址的門牌查不到、只定位到鄉鎮區（OPENTIX 的「桃園市桃園區中正路1188號」只查到桃園區）：改用場地名稱查（先整個名稱、再去掉最後的廳名），
 * 查到確切位置、而且離地址查到的鄉鎮區不到 15 km（免得對到別縣市同名的地方），就當成這一場的位置（地點欄照樣寫地址）。
 * 同一個地址和場地只查一次；查過的有快取
 */
async function pinByVenue(env: Env, acts: PageActivity[]): Promise<void> {
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  const done = new Map<string, { lat: number; lng: number } | null>();
  for (const a of acts) {
    if (!a.venue || a.venue === a.place || a.lat !== null) continue;
    const key = `${a.place}|${a.venue}`;
    if (!done.has(key)) {
      let pin: { lat: number; lng: number } | null = null;
      const byAddress = await locateTypedPlace(env, a.place, deadline, true);
      if (!byAddress.point || byAddress.approxArea) {
        for (const name of [...new Set([a.venue, venueBuilding(a.venue)])]) {
          const byVenue = await locateTypedPlace(env, name, deadline, true);
          const near = !byAddress.point || (byVenue.point && distKm(byVenue.point, byAddress.point) <= 15);
          if (byVenue.point && !byVenue.approxArea && near) {
            pin = { lat: byVenue.point.lat, lng: byVenue.point.lng };
            break;
          }
        }
      }
      done.set(key, pin);
    }
    const pin = done.get(key);
    if (pin) Object.assign(a, pin);
  }
}

/**
 * 回報活動頁（洋流的活動）：讀活動頁、照活動頁的時間地點排、定位，回傳預覽，回報的人確認才放上雷達（跟 Threads 一樣）；
 * 已經取消的不收；線上的放「線上」一段（2026-12-09）。貼文 id 是 acc-、otx-、ptx-、lum-、ktx- 加活動編號，source 是網站（accupass、opentix、peatix、luma、kktix），原文連結是活動頁
 */
async function submitEventPage(env: Env, p: PageLink, ip: string, now: number, device: string | null, module: ModuleId, admin = false): Promise<SubmitResult> {
  const site = PAGE_SITES[p.site];
  if (module !== DEFAULT_MODULE) throw new ReportError(400, `${site.name}的活動請切到「活動雷達」再回報`);
  // 活動通分享的短網址、Luma 的網址（可能是自訂網址）先讀一次才知道是哪一場
  let fetched: PageFetch | null = null;
  if ('go' in p.link) {
    fetched = await site.fetch(p.link);
    if (fetched.status !== 'ok') throw pageError(p.site, fetched);
  }
  const id = fetched?.status === 'ok' ? fetched.page.id : (p.link as { id: string }).id;
  const postId = `${site.prefix}-${id}`;
  const earlier = await earlierReport(env, postId, module, now);
  if (earlier.result) return earlier.result;
  await checkSubmitLimits(env, ip, now, device, admin);
  fetched ??= await site.fetch({ id });
  if (fetched.status !== 'ok') throw pageError(p.site, fetched);
  const page = fetched.page;
  const text = eventPageText(page);
  // 先排得出場次才存（線上、取消、沒寫時間地點的直接講原因）
  const plan = await planEventPage(env, page, text, now);
  await storePost(env, { id: postId, username: null, text, permalink: site.permalink(id), posted_at: now, keyword: null, source: p.site, module }, now);
  await env.DB.batch([
    env.DB.prepare("UPDATE posts SET checked_at = ?, text = ?, confirm_state = 'pending', confirm_plan = ? WHERE id = ?").bind(now, text, storePlan(plan), postId),
    env.DB.prepare('INSERT INTO submissions (post_id, ip_hash, device, created_at) VALUES (?, ?, ?, ?)').bind(postId, ip, device, now),
  ]);
  const post = await getPost(env, postId);
  if (!post) throw new ReportError(500, 'post not stored');
  return previewResult(env, post, plan, !!earlier.existing, now);
}

/**
 * 使用者回報的貼文 id（確認、修改、補充、刪除我的回報都認這個）：Threads（link-）、沒有連結的（note-）、活動頁（acc-、otx-、ptx-、lum-、ktx-）、
 * YouTube 社群貼文（yt-，v1.806 漏加，確認時都說代碼不對）、美食品味手動新增的店家（shop-，shops.ts）、Threads 個人頁（prof-），後面可能接 .雷達
 */
export const REPORT_POST_ID_RE = /^(?:link|note|acc|otx|ptx|lum|ktx|yt|shop|prof)-[\w-]+(?:\.[a-z]+)?$/;

async function checkConfirm(env: Env, body: { postId?: unknown; token?: unknown }): Promise<PostRow> {
  const postId = typeof body.postId === 'string' ? body.postId : '';
  if (!REPORT_POST_ID_RE.test(postId) || body.token !== (await confirmToken(env, postId))) throw new ReportError(400, '確認代碼不對，請重新貼一次連結');
  const post = await getPost(env, postId);
  if (!post) throw new ReportError(404, '找不到這則回報，請重新貼一次連結');
  assertReportsOpen(env, post.module);
  return post;
}

/** 還能補充、修改嗎：已經放上雷達的不行；沒有連結的回報（貼文字、截圖、自己填）已經停止收件 */
function assertEditable(post: PostRow, what: string): void {
  if (post.confirm_state === 'confirmed') throw new ReportError(409, `這則已經放上雷達了，不能再${what}`);
  if (post.confirm_state === 'review') throw new ReportError(409, `這則已經送給管理者審核了，不能再${what}`);
  if (post.confirm_state === 'refused') throw new ReportError(409, `管理者審核沒有通過這則，不能再${what}`);
  if (post.source === 'note') throw new ReportError(410, NOTES_CLOSED);
}

/** 回報的人確認判讀沒錯：寫進雷達 */
/**
 * 管理者送的回報、補充資料、修改（2026-12-02 使用者說管理員手動加入的台派店家不用再送給管理員判斷）：
 * 看不出是台派的照一般預覽回，管理者按「對，放上雷達」直接放（confirmLink 的 admin）；reasons 留著 not_taipai，網頁寫一句 AI 看不出是台派
 */
export const adminView = (r: SubmitResult): SubmitResult => {
  // 管理者按確認直接放上雷達，不用送審核（reviewFirst 拿掉）
  const out: SubmitResult = { ...r };
  delete out.reviewFirst;
  return out.outcome === 'needs_review' && out.reasons.includes(NOT_TAIPAI) ? { ...out, outcome: 'preview' } : out;
};

/** admin：帶了管理 token 的，看不出是台派的也可以直接放上雷達（管理者自己就是判斷的人） */
export async function confirmLink(env: Env, body: { postId?: unknown; token?: unknown }, now: number, device: string | null = null, admin = false): Promise<SubmitResult> {
  const post = await checkConfirm(env, body);
  const permalink = post.permalink ?? '';
  if (post.confirm_state === 'confirmed') {
    const events = await eventsForResult(env, post.id, [], now);
    return withSupports(env, post, readPlan(post), { existed: true, outcome: events.length > 0 ? 'added' : 'not_listed', reasons: [], events, permalink }, now);
  }
  const decided = reviewResult(post, moduleOf(post.module));
  if (decided) return decided;
  const plan = readPlan(post);
  if (!plan) throw new ReportError(409, '判讀結果不見了，請重新貼一次連結');
  if (post.source === 'note') throw new ReportError(410, NOTES_CLOSED);
  // 看不出是台派的只能送給管理者判斷（管理者自己可以直接放）
  if (plan.early === NOT_TAIPAI && !admin) throw new ReportError(409, '看不出是台派店家，請按「送給管理者判斷」');
  // 台派雷達、公民雷達：管理者以外的人按確認是送給管理者審核，通過才放上雷達（2026-12-11 使用者說的）
  if (reviewsReports(post) && !admin) return withSupports(env, post, plan, await sendToReview(env, post, plan, null, now, device), now);
  // 景點規劃的後續貼文：放上去的時候照規劃現在最後一站再編一次（同時有好幾則後續貼文等確認，號碼才不會重複）
  let items = plan.items;
  if (post.plan_of && moduleOf(post.module) === 'sights') {
    const info = await planInfo(env, post.plan_of, post.id);
    if (!info) throw new ReportError(409, '這個景點規劃已經不在雷達上了，不能再加後續貼文；要的話請按「＋回報」另外回報');
    items = attachToPlan(items, info);
  }
  const result = await commitPlan(env, post.id, items, now);
  await env.DB.batch([
    env.DB.prepare("UPDATE posts SET confirm_state = 'confirmed', confirm_plan = ? WHERE id = ?").bind(keepsPlan(post, result.reasons) ? (post.confirm_plan ?? null) : null, post.id),
    // 舊版網頁送出時沒帶裝置代碼：確認的人補上，之後才能自己刪除
    // 寫在這則最後一筆回報上；補充資料的紀錄不動（不然補充會被當成回報、補充次數也少算）
    env.DB.prepare(`UPDATE submissions SET result = ?, device = COALESCE(device, ?) WHERE id = (SELECT MAX(id) FROM submissions WHERE post_id = ? AND ${NOT_SUPPLEMENT})`).bind(JSON.stringify(result.reasons), device, post.id),
  ]);
  const outcome = summarize(result.reasons);
  const reward = await afterListed(env, post, plan, outcome, device, now);
  const done: SubmitResult = { existed: false, outcome, reasons: result.reasons, events: await eventsForResult(env, post.id, result.reasons, now), permalink, ...(reward ? { reward } : {}) };
  return keepsPlan(post, result.reasons) ? withSupports(env, post, plan, done, now) : done;
}

/**
 * 放上雷達了：算一則回報（收集卡、道具；算失敗不影響回報）；
 * 回報的人直接修改時手動加的關鍵字記成候選，管理者採用了之後的判讀才用（記失敗不影響回報）；
 * 台派雷達判成台派的依據記下來，新的詞是候選，管理者決定算不算台派
 */
async function afterListed(env: Env, post: PostRow, plan: StoredPlan, outcome: LinkOutcome, device: string | null, now: number): Promise<ReportReward | null> {
  if (outcome !== 'added') return null;
  const reward = await creditReport(env, device, post.id, now, coinsForNew(moduleOf(post.module))).catch((e) => (console.warn('credit failed', e), null));
  if (plan.judgedTags) {
    const module = moduleOf(post.module);
    const final = plan.items.flatMap((it) => (it.plan ? tagsOf(it.plan.extra) : []));
    const added = manualTags(module, final, plan.judgedTags);
    if (added.length > 0) await learnTags(env, module, added, post.id, now).catch((e) => console.warn('learn tags failed', e));
  }
  if (plan.taipaiWord && moduleOf(post.module) === 'taipai') await recordTaipaiWord(env, plan.taipaiWord, post.id, post.permalink, now).catch((e) => console.warn('taipai word failed', e));
  // 景點雷達：存貼文的第一張圖當卡片的照片（存不到不影響回報）
  if (moduleOf(post.module) === 'sights') await captureSightPhoto(env, post).catch((e) => console.warn('sight photo failed', e));
  return reward;
}

/** 一則貼文最多補充幾次（每次都要再跑一次 AI） */
const SUPPLEMENTS_PER_POST = 5;

/**
 * 回報的人補充地點或時間（貼文沒寫、判讀不出來時）：接在貼文後面再判讀一次，回傳新的預覽。
 * 補充的內容會顯示在雷達的詳細資料上（「回報的人補充」），看的人知道哪些不是原貼文寫的。
 */
export async function supplementLink(env: Env, body: { postId?: unknown; token?: unknown; note?: unknown }, ip: string, now: number, device: string | null = null): Promise<SubmitResult> {
  const post = await checkConfirm(env, body);
  assertEditable(post, '補充');
  const note = typeof body.note === 'string' ? body.note.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (note.length < 2) throw new ReportError(400, '請寫要補充的地點或時間');
  // 補充資料不算回報次數；一則最多補充 SUPPLEMENTS_PER_POST 次
  const times = await countSince(env, "SELECT COUNT(*) AS n FROM submissions WHERE post_id = ? AND result = '\"supplement\"'", [post.id]);
  if (times >= SUPPLEMENTS_PER_POST) throw new ReportError(429, '這則已經補充太多次了，請聯絡管理者');
  await env.DB.prepare("INSERT INTO submissions (post_id, ip_hash, device, result, created_at) VALUES (?, ?, ?, '\"supplement\"', ?)").bind(post.id, ip, device, now).run();

  const updated: PostRow = { ...post, supplement: note };
  let plan: StoredPlan;
  try {
    plan = await planPost(env, updated, now);
  } catch (e) {
    console.warn(`supplement plan failed for ${post.id}: ${String(e)}`);
    throw new ReportError(503, '判讀暫時失敗，請稍後再試');
  }
  await env.DB.prepare("UPDATE posts SET supplement = ?, confirm_plan = ?, confirm_state = 'pending' WHERE id = ?").bind(note, storePlan(plan), post.id).run();
  return previewResult(env, updated, plan, false, now);
}

/** 直接修改資料不用問 AI（只查地點），一則可以多改幾次；跟補充資料算在一起 */
const EDITS_PER_POST = 10;
// 車掃的站最多 20 個（跟判讀一樣）
const MAX_EDIT_ITEMS = 20;
/** 好幾天的活動拆成一天一場之後（2026-12-28），一則加起來最多幾場 */
const MAX_EDIT_DAYS = 40;
/** 一場活動最長多久（開始到結束）：v1.567 使用者說「活動持續三天以內」都要收（原本 24 小時，兩天的市集填不進去）；2026-12-22 使用者說改成 1 個月 */
export const MAX_EDIT_SPAN_SEC = 31 * 86400;
/** 活動頁的一場多長以內當成一場，更長的拆成每天一場（晚上休息的時候雷達才不會寫進行中） */
const PAGE_ONE_SPAN_SEC = 3 * 86400;

/**
 * 判讀出來的時間沒改的那一場不檢查最長幾天（2026-12-02 使用者說拖位置時跳出「第一場活動最長 3 天」：AI 判讀沒有限制一場多長，
 * 例如展覽判讀成兩週，表單整張送不出去、每一筆都拖不動）。長度一樣、開始差不到一天（國外的換成當地時間會差幾小時）就算沒改
 */
export const sameJudgedSpan = (startAt: number, endAt: number, judged: ReadonlyArray<{ startAt: number | null; endAt: number | null }>): boolean =>
  judged.some((j) => j.startAt !== null && j.endAt !== null && j.endAt - j.startAt === endAt - startAt && Math.abs(j.startAt - startAt) < 86400);

/** 判讀結果的一筆（修改表單比對用）：時間；寵物友善再看是哪一種（ref、店家類型、工作日期、協尋送養） */
type JudgedItem = Pick<EditItem, 'startAt' | 'endAt'> & Partial<Pick<EditItem, 'ref' | 'storeType' | 'days' | 'notice'>>;
/** 寵物友善表單上每一筆可以是哪一種（2026-12-03） */
const DOG_EDIT_KINDS: readonly EventKind[] = ['store', 'activity', 'job', 'notice'];

/**
 * 表單送來的每一場：標題、地點、開始時間一定要有；結束可以不填；有標地圖位置才帶座標。judged 是判讀結果（時間沒改的不檢查最長幾天）。
 * 寵物友善（2026-12-03 起一個雷達有店家、活動、照顧寵物、協尋送養）每一筆照自己的種類：有判讀結果的（ref）照那一筆，
 * 新加的照表單送的 kind，都沒有當成照顧寵物（工作日期）
 */
export function parseEditItems(raw: unknown, module: ModuleId = 'current', store = isStoreModule(module), judged: ReadonlyArray<JudgedItem> = []): ManualActivity[] {
  // 找工作、寵物友善的照顧寵物：時間是工作期間的第一天、最後一天，最多連續 7 天（跟判讀一樣只收單次的）
  const days = module === 'dog' || module === 'work';
  // 台派雷達、書店雷達（還有貼個人頁的）：一家店一筆，填名稱、地點、營業時間、類型，沒有時間
  if (!Array.isArray(raw) || raw.length === 0) throw new ReportError(400, store ? '至少要填一家店' : '至少要填一場活動');
  if (raw.length > MAX_EDIT_ITEMS) throw new ReportError(400, `一則最多 ${MAX_EDIT_ITEMS} 場`);
  const text = (v: unknown, max: number): string => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, max).join('') : '');
  const coord = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null);
  /** 寵物友善這一筆是哪一種（其他雷達是 undefined，照整個雷達的） */
  const dogKind = (o: Record<string, unknown>, ref: number | null): EventKind | undefined => {
    if (module !== 'dog' || store) return undefined;
    const j = ref !== null ? judged.find((x) => x.ref === ref) : undefined;
    if (j) return j.storeType !== undefined ? 'store' : j.notice ? 'notice' : j.days ? 'job' : 'activity';
    return DOG_EDIT_KINDS.includes(o.kind as EventKind) ? (o.kind as EventKind) : 'job';
  };
  return raw.map((r, i): ManualActivity => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const ref = Number.isSafeInteger(o.ref) && (o.ref as number) >= 0 && (o.ref as number) < 1000 ? (o.ref as number) : null;
    const kind = dogKind(o, ref);
    const isStore = store || kind === 'store';
    const at = raw.length > 1 ? `第 ${i + 1} ${store ? '家' : '場'}：` : '';
    const title = text(o.title, isStore ? 40 : 60);
    const place = text(o.place, PLACE_MAX);
    if (!title) throw new ReportError(400, isStore ? `${at}請填店名` : `${at}請填活動內容`);
    if (!place) throw new ReportError(400, `${at}請填地點`);
    const lat0 = coord(o.lat, 90);
    const lng0 = coord(o.lng, 180);
    const pinned = lat0 !== null && lng0 !== null;
    // 關鍵字：新版網頁一定送（全部拿掉是空的），舊版沒送就沿用判讀出來的
    const tags = Array.isArray(o.tags) ? { tags: cleanTags(o.tags.slice(0, 20)) } : {};
    const own: Pick<ManualActivity, 'ref' | 'kind' | 'lastAt'> = { ...(ref !== null ? { ref } : {}), ...(kind ? { kind } : {}) };
    if (isStore) {
      const storeType = isStoreTypeOf(module, o.storeType) ? o.storeType : 'other';
      // 細類（2026-12-03）：新版網頁一定送（不分是 null），不是這個類型的細類當成不分；舊版沒送是 undefined（沿用判讀出來的）
      const storeSub = o.storeSub === undefined ? {} : { storeSub: isSubOf(module, storeType, o.storeSub) ? o.storeSub : null };
      return { title, ...tags, startAt: 0, endAt: null, place, lat: pinned ? lat0 : null, lng: pinned ? lng0 : null, hours: cleanHours(o.hours, HOURS_TEXT_MAX), storeType, ...storeSub, ...own };
    }
    // 走失協尋、送養：沒有時間，地點只到區，標的位置不收（保護隱私）
    if (kind === 'notice') return { title, ...tags, startAt: 0, endAt: null, place, lat: null, lng: null, ...own };
    const workDays = days && (kind === undefined || kind === 'job');
    if (!Number.isSafeInteger(o.startAt)) throw new ReportError(400, workDays ? `${at}請填哪天開始做` : `${at}請填哪天幾點開始`);
    const startAt = o.startAt as number;
    const endAt = o.endAt === null || o.endAt === undefined ? null : Number.isSafeInteger(o.endAt) ? (o.endAt as number) : NaN;
    const asJudged = endAt !== null && Number.isSafeInteger(endAt) && endAt > startAt && sameJudgedSpan(startAt, endAt, judged);
    if (workDays && endAt !== null && !asJudged && !(endAt > startAt && endAt - startAt < 7 * 86400)) throw new ReportError(400, `${at}最後一天要在第一天之後，最多連續 7 天`);
    if (!workDays && endAt !== null && !asJudged && !(endAt > startAt && endAt - startAt <= MAX_EDIT_SPAN_SEC)) throw new ReportError(400, `${at}結束時間要在開始之後的 1 個月內`);
    // 好幾天、每天同一個時段的活動（2026-12-28）：最後一天那一場的開始，跟第一天的時刻一樣
    const last = !workDays && (module === 'current' || kind === 'activity') && o.lastAt !== undefined && o.lastAt !== null ? o.lastAt : null;
    if (last !== null) {
      const gap = Number.isSafeInteger(last) ? (last as number) - startAt : NaN;
      if (!(gap >= 86400 && gap % 86400 === 0)) throw new ReportError(400, `${at}結束日期要在開始日期之後`);
      if (gap / 86400 >= MAX_DAYS) throw new ReportError(400, `${at}一場活動最長 1 個月`);
      if (endAt !== null && endAt - startAt >= 86400) throw new ReportError(400, `${at}每天的時段要在 24 小時內`);
      own.lastAt = last as number;
    }
    return { title, topic: cleanTopic(text(o.topic, 12)), ...tags, startAt, endAt, place, lat: pinned ? lat0 : null, lng: pinned ? lng0 : null, ...own };
  });
}

/** 「10/26 18:00」：台北時間，國外的活動用當地時間 */
function whenText(t: number, tz: string | null = null): string {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz ?? 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(fmt.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

/**
 * 回報的人改了哪些（跟判讀結果比），寫在雷達詳細資料的「回報的人補充」，看的人知道哪些不是原貼文寫的。
 * listed 是每一場有沒有排上雷達：沒排上的不寫；unit 是「場」，車掃的是「站」
 */
/** hoursWord：店家寫「營業時間」，景點雷達寫「開放時間」；days 是時間寫工作日期（寵物友善每一筆各自給，2026-12-03） */
export function editSummary(before: EditItem[], after: ManualActivity[], listed: boolean[] = after.map(() => true), unit = '場', tzs: Array<string | null> = [], days: boolean | boolean[] = false, hoursWord: string | null = '營業時間', nameWord = '店名'): string | null {
  const shown = after.filter((_, i) => listed[i]).length;
  let no = 0;
  const parts = after.flatMap((a, i) => {
    if (!listed[i]) return [];
    no++;
    const b = before[i];
    const changes: string[] = [];
    if (b && (b.topic ?? null) !== (a.topic ?? null) && a.topic) changes.push(`主題「${a.topic}」`);
    const store = a.storeType !== undefined;
    if (!b || b.title !== a.title) changes.push(store ? `${nameWord}「${a.title}」` : `內容「${a.title}」`);
    if (store) {
      // 細類（2026-12-03）：類型或細類改了寫「類型「餐廳｜義式」」
      const subChanged = a.storeSub !== undefined && (b?.storeSub ?? null) !== a.storeSub;
      if (!b || (b.storeType ?? 'other') !== a.storeType || subChanged) {
        const sub = subTypeName(a.storeSub !== undefined ? a.storeSub : b && b.storeType === a.storeType ? b.storeSub : null);
        changes.push(`類型「${storeTypeName(a.storeType ?? 'other') ?? '其他'}${sub ? `｜${sub}` : ''}」`);
      }
      // 政黨雷達的市政問題沒有營業時間（hoursWord 是 null），不寫
      if (hoursWord && (!b || (b.hours ?? null) !== (a.hours ?? null))) changes.push(a.hours ? `${hoursWord}「${a.hours}」` : `${hoursWord}（拿掉）`);
    } else if (a.kind === 'notice') {
      // 走失協尋、送養沒有時間
    } else if (!b || b.dateOnly || b.startAt !== a.startAt || b.endAt !== a.endAt || (b.lastAt ?? null) !== (a.lastAt ?? null)) {
      const tz = tzs[i] ?? null;
      // 找工作、寵物友善的照顧寵物：工作日期
      if (Array.isArray(days) ? days[i] : days) changes.push(`工作日期 ${whenText(a.startAt).split(' ')[0]}${a.endAt === null ? '' : `–${whenText(a.endAt).split(' ')[0]}`}`);
      else {
        const [d, from] = whenText(a.startAt, tz).split(' ');
        // 一場就超過一天的（連續好幾天的營隊）：結束也寫日期
        const to = a.endAt === null ? ' 開始' : `–${a.endAt - a.startAt >= 86400 ? whenText(a.endAt, tz) : whenText(a.endAt, tz).split(' ')[1]}`;
        changes.push(`時間 ${d}${a.lastAt ? ` 到 ${whenText(a.lastAt, tz).split(' ')[0]} 每天` : ''} ${from}${to}${tz ? '（當地時間）' : ''}`);
      }
    }
    if (!b || b.place !== a.place) changes.push(`地點「${a.place}」`);
    // 網頁沒動的那幾場也會帶現在的位置（2026-12-02 起，免得照地點文字重查跳走）：跟判讀結果不一樣才算標了位置
    const moved = a.lat !== null && a.lng !== null && (!b || b.lat === null || b.lng === null || Math.abs(b.lat - a.lat) > 1e-5 || Math.abs(b.lng - a.lng) > 1e-5);
    if (moved) changes.push('在地圖上標了位置');
    if (a.tags && a.tags.join(' ') !== (b?.tags ?? []).join(' ')) changes.push(a.tags.length > 0 ? `關鍵字 ${a.tags.map((t) => `#${t}`).join(' ')}` : '關鍵字（全部拿掉）');
    return changes.length > 0 ? [`${shown > 1 ? `第 ${no} ${unit}` : ''}${changes.join('、')}`] : [];
  });
  return parts.length > 0 ? [...`改了${parts.join('；')}`].slice(0, 200).join('') : null;
}

/**
 * 回報的人直接修改每一場的標題、時間、地點、地圖位置（洋流的活動）：不再問 AI，照填的資料排、定位，回傳新的預覽。
 * 改了哪些記在補充（雷達詳細資料寫「回報的人補充」），看的人知道哪些不是原貼文寫的。
 */
export async function editLink(env: Env, body: { postId?: unknown; token?: unknown; items?: unknown; localTimes?: unknown }, ip: string, now: number, device: string | null = null): Promise<SubmitResult> {
  const post = await checkConfirm(env, body);
  assertEditable(post, '修改');
  const module = moduleOf(post.module);
  const stored = readPlan(post);
  // 好幾天的活動表單上是一場（開始日期、結束日期）：拆成一天一場再排（2026-12-28），晚上休息時雷達才不會寫進行中
  const parsed = expandDays(parseEditItems(body.items, module, isStorePost(post), stored ? editItemsOf(stored.items, module) : []));
  if (parsed.length > MAX_EDIT_DAYS) throw new ReportError(400, `好幾天的活動一天算一場，加起來最多 ${MAX_EDIT_DAYS} 場，請把結束日期改早一點`);
  // 新版網頁填的是活動當地的時間：國外的換成當地時間的時間點（舊版網頁一律是台北時間）
  const acts = body.localTimes === true ? await atLocalTimes(env, parsed) : parsed;
  const times = await countSince(env, "SELECT COUNT(*) AS n FROM submissions WHERE post_id = ? AND result = '\"supplement\"'", [post.id]);
  if (times >= EDITS_PER_POST) throw new ReportError(429, '這則已經修改太多次了，請聯絡管理者');
  await env.DB.prepare("INSERT INTO submissions (post_id, ip_hash, device, result, created_at) VALUES (?, ?, ?, '\"supplement\"', ?)").bind(post.id, ip, device, now).run();

  // 車掃：路線名稱沿用判讀出來的
  const routeTitle = stored?.items.find((it) => it.route)?.route?.title ?? null;
  // 舊版網頁沒送關鍵字：沿用判讀出來的
  const tags = stored?.items.map((it) => (it.plan ? tagsOf(it.plan.extra) : (it.fail?.tags ?? []))).find((t) => t.length > 0) ?? [];
  // 洋流以外的雷達：照判讀出來的那一筆的種類、欄位、排法（v1.715）
  const items = module === 'current' ? await planManual(env, keepLocated(acts, stored?.items ?? []), now, post.text, routeTitle, tags) : await planEdited(env, post, acts, stored?.items ?? [], now);
  const tzs = items.map((it) => it.plan?.tz ?? it.fail?.tz ?? null);
  const unit = items.some((it) => it.route) ? '站' : module === 'dog' || module === 'work' ? '筆' : module === 'sights' || module === 'party' ? '個' : isStorePost(post) ? '家' : '場';
  // 寵物友善每一筆的種類不一樣（2026-12-03）：照顧寵物才寫工作日期
  const days = module === 'dog' ? acts.map((a) => a.kind === 'job') : module === 'work';
  // 比對改了哪些：同一場的連續幾天合成一場再比（跟表單一樣），不然結束日期往後一天會寫成多了一場
  const merges = module === 'current' || module === 'dog';
  const groups = merges ? groupDays(acts.map((a, i) => ({ ...a, days: a.kind === 'job', notice: a.kind === 'notice', tz: tzs[i] ?? null })), activityKey) : acts.map((_, i) => [i]);
  const shown = groups.map((g) => (g.length > 1 ? { ...acts[g[0]], lastAt: acts[g[g.length - 1]].startAt } : acts[g[0]]));
  const judged = stored ? editItemsOf(stored.items, module) : [];
  const note = editSummary(merges ? mergeDays(judged, activityKey) : judged, shown, groups.map((g) => g.some((i) => !!items[i]?.plan)), unit, groups.map((g) => tzs[g[0]] ?? null), Array.isArray(days) ? groups.map((g) => days[g[0]]) : days, module === 'sights' ? '開放時間' : module === 'party' ? null : '營業時間', module === 'party' ? '標題' : '店名') ?? post.supplement ?? null;
  // 台派雷達：AI 沒判讀出台派店家的（看不出是台派、不是店家），自己填的也要管理者判斷才放上雷達
  const unsure = module === 'taipai' && (!stored || stored.early !== null);
  // 判讀出來的關鍵字：改過好幾次的，照第一次改之前的
  const plan: StoredPlan = {
    items,
    early: unsure ? NOT_TAIPAI : null,
    ...(unsure && stored?.note ? { note: stored.note } : {}),
    ...(unsure && stored?.taipaiHints?.length ? { taipaiHints: stored.taipaiHints } : {}),
    ...(!unsure && stored?.taipaiWord ? { taipaiWord: stored.taipaiWord } : {}),
    judgedTags: stored?.judgedTags ?? tags,
  };
  await env.DB.prepare("UPDATE posts SET supplement = ?, confirm_plan = ?, confirm_state = 'pending' WHERE id = ?").bind(note, storePlan(plan), post.id).run();
  return previewResult(env, { ...post, supplement: note }, plan, false, now);
}


/**
 * 地點沒改、也沒在地圖上標的場次：沿用之前查到的位置（v1.587 使用者說「原本判讀有定位到地址，但補充資料更新預覽後卻定位不到」：
 * 判讀時用 AI 整理的查詢字串、貼文寫的縣市一起查，表單只送地點的文字，再查一次可能查不到）。
 * 只定位到鄉鎮區的約略位置不沿用（照填的再查一次）；沿用的位置不算回報的人標的（補充不寫「在地圖上標了位置」）
 */
export function keepLocated(acts: ManualActivity[], before: PlanItem[]): ManualActivity[] {
  const known = new Map<string, { lat: number; lng: number }>();
  for (const it of before) {
    const p = it.plan;
    if (p && p.lat !== null && p.lng !== null && !p.approx_area) known.set(placeKey(p.place_text), { lat: p.lat, lng: p.lng });
  }
  return acts.map((a) => {
    const k = a.lat === null ? known.get(placeKey(a.place)) : undefined;
    return k ? { ...a, ...k } : a;
  });
}

/** 修改表單按「查地點」：一則最多查幾次（每次可能打好幾次 Nominatim） */
const LOCATES_PER_POST = 30;

export interface LocateResult {
  found: boolean;
  lat: number | null;
  lng: number | null;
  /** 查到的地名（國外的是 Nominatim 的完整地址） */
  name: string | null;
  /** 只定位到鄉鎮區、路、城市（約略位置） */
  approxArea: string | null;
  /** 國外的當地時區 */
  tz: string | null;
}

/**
 * 修改表單裡先查填的地點，在小地圖上標出來給回報的人看（查法跟送出後一樣，結果有快取）。
 * 要有這則回報的確認代碼；次數記在 settings（locate:貼文 id），清舊回報時一起清
 */
export async function locateForEdit(env: Env, body: { postId?: unknown; token?: unknown; place?: unknown }, now: number): Promise<LocateResult> {
  const post = await checkConfirm(env, body);
  assertEditable(post, '修改');
  const place = typeof body.place === 'string' ? [...body.place.replace(/\s+/g, ' ').trim()].slice(0, PLACE_MAX).join('') : '';
  if (place.length < 2) throw new ReportError(400, '請先填地點');
  const key = `locate:${post.id}`;
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  const times = Number(row?.value ?? 0) || 0;
  if (times >= LOCATES_PER_POST) throw new ReportError(429, '這則查太多次了，請直接在地圖上標位置');
  await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, String(times + 1), now)
    .run();
  const r = await locateTypedPlace(env, place, Date.now() + ADDRESS_BUDGET_MS, moduleOf(post.module) === 'current');
  return { found: !!r.point, lat: r.point?.lat ?? null, lng: r.point?.lng ?? null, name: r.point?.displayName ?? null, approxArea: r.approxArea, tz: r.tz };
}

/** 回報的人說判讀錯了：不放上雷達，記下哪裡錯給管理者看 */
export async function rejectLink(env: Env, body: { postId?: unknown; token?: unknown; note?: unknown }): Promise<{ ok: true }> {
  const post = await checkConfirm(env, body);
  if (post.confirm_state === 'confirmed') throw new ReportError(409, '這則已經有人確認放上雷達了；有錯可以在詳細資料回報');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
  await env.DB.prepare("UPDATE posts SET confirm_state = 'rejected', confirm_note = COALESCE(NULLIF(?, ''), confirm_note) WHERE id = ?").bind(note, post.id).run();
  return { ok: true };
}

/** 回報的人寫的「為什麼是台派」、管理者寫的「為什麼不是」最多幾個字 */
const REVIEW_NOTE_MAX = 300;
const reviewText = (v: unknown): string => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, REVIEW_NOTE_MAX).join('') : '');

/** 台派雷達送給管理者審核的：還沒處理是 in_review，沒通過是 refused（從別的雷達貼的不算，那邊重新判讀） */
function reviewResult(post: PostRow | null, module: ModuleId): SubmitResult | null {
  if (!post) return null;
  const base = { existed: true, reasons: [], events: [], permalink: post.permalink ?? '' };
  if (post.confirm_state === 'review') return { ...base, outcome: 'in_review' };
  if (post.confirm_state === 'refused' && moduleOf(post.module) === module) return { ...base, outcome: 'refused', ...(post.review_note ? { reviewNote: post.review_note } : {}) };
  return null;
}

/**
 * 台派雷達：看不出是台派的店家，回報的人送給管理者判斷（note 是為什麼是台派，選填）；
 * 判成台派的由 confirmLink 送（2026-12-11 起管理者以外的回報一律審核）。
 * 要有放得上雷達的店家（查得到位置）；送過的再送一次只回現在的狀態
 */
export async function requestReview(env: Env, body: { postId?: unknown; token?: unknown; note?: unknown }, now: number): Promise<SubmitResult> {
  const post = await checkConfirm(env, body);
  const decided = reviewResult(post, moduleOf(post.module));
  if (decided) return decided;
  assertEditable(post, '送給管理者判斷');
  const plan = readPlan(post);
  if (moduleOf(post.module) !== 'taipai' || plan?.early !== NOT_TAIPAI) throw new ReportError(409, '這則不用送給管理者判斷，請重新貼一次連結');
  return withSupports(env, post, plan, await sendToReview(env, post, plan, reviewText(body.note) || null, now, null), now);
}

/**
 * 送給管理者審核（台派雷達、公民雷達的市政問題）：要有放得上雷達的店家、問題（查得到位置）。
 * device：按確認的裝置，補在這則最後一筆回報上（通過時算這個裝置一則回報；舊版網頁送出時沒帶裝置代碼）
 */
async function sendToReview(env: Env, post: PostRow, plan: StoredPlan, note: string | null, now: number, device: string | null): Promise<SubmitResult> {
  if (!plan.items.some((it) => it.plan && it.plan.lat !== null)) throw new ReportError(400, `${moduleOf(post.module) === 'party' ? '市政問題' : '店家'}還沒有位置，請先在「補充資料」補上地址或在雷達上標出位置`);
  // fetched_at 改成送出的時間：管理頁照這個排，貼文也從這時候起再留 30 天（沒放上雷達的貼文 30 天後刪）
  const r = await env.DB.prepare("UPDATE posts SET confirm_state = 'review', confirm_note = ?, review_note = NULL, reviewed_at = NULL, fetched_at = ? WHERE id = ? AND confirm_state = 'pending'")
    .bind(note, now, post.id)
    .run();
  if (!r.meta.changes) throw new ReportError(409, '這則的狀態改變了，請重新貼一次連結');
  if (device) await env.DB.prepare(`UPDATE submissions SET device = COALESCE(device, ?) WHERE id = (SELECT MAX(id) FROM submissions WHERE post_id = ? AND ${NOT_SUPPLEMENT})`).bind(device, post.id).run();
  return { existed: false, outcome: 'in_review', reasons: [], events: [], permalink: post.permalink ?? '' };
}

/** 有台派店家、市政問題送來審核：推到管理者的手機（跟回報問題、許願同一組訂閱） */
export async function notifyReview(env: Env, postId: string, now: number): Promise<number> {
  const post = await getPost(env, postId);
  const first = post ? readPlan(post)?.items.find((it) => it.plan)?.plan : undefined;
  if (!post || !first) return 0;
  const waiting = (await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE confirm_state = 'review'").first<{ n: number }>())?.n ?? 1;
  return pushAdmins(env, {
    title: `${moduleOf(post.module) === 'party' ? '市政問題' : '台派店家'}等你審核${waiting > 1 ? `（${waiting} 則）` : ''}`,
    body: `${first.title}｜${first.place_text}`.replace(/\s+/g, ' ').slice(0, 100),
    tag: 'taipai-review',
    url: './admin.html#taipai',
    renotify: true,
  }, now);
}

/** 管理頁：等判斷的台派店家（店家照預覽的樣子給；貼文、理由是任何人都能寫的，只當參考） */
export interface AdminReview {
  id: string;
  /** 哪個雷達（taipai 台派店家、party 公民雷達的市政問題） */
  module: string;
  permalink: string;
  username: string | null;
  text: string;
  supplement: string | null;
  /** 回報的人寫的為什麼是台派 */
  reason: string | null;
  /** AI 為什麼看不出是台派 */
  aiNote: string | null;
  /** AI 判斷是台派（2026-12-11 起一般人的回報都送審核）；false 是看不出是台派、回報的人送來判斷的 */
  aiTaipai: boolean;
  /** AI 判成台派的依據（「挺台」「飄帶」這種說法） */
  taipaiWord: string | null;
  /** AI 抓的可能是台派的說法，和現在台派用詞裡的狀態（沒記過是 null） */
  hints: Array<{ word: string; status: TaipaiWordStatus | null }>;
  requestedAt: number;
  /** 通過會放上雷達的（台派雷達：雷達上已經有的不在這裡） */
  preview: PreviewItem[];
  /** 台派雷達：讀出來的店家裡雷達上已經有的，通過時這則算進那家店的台派分數（2026-12-16）；status 是這則對那家店現在的狀態 */
  known: Array<{ eventId: number; title: string; placeText: string; status: SupportOffer['status'] }>;
}

/** 等審核的這則，讀出來的店家哪幾家雷達上已經有了（送來之後別人先放上去的也算） */
async function knownInReview(env: Env, post: PostRow, plan: StoredPlan | null, now: number): Promise<{ items: PlanItem[]; known: AdminReview['known'] }> {
  if (!plan || !canSupport(post, plan)) return { items: plan?.items ?? [], known: [] };
  const items = await markKnownStores(env, post, plan.items);
  const stores = (await Promise.all(knownStoreIds(items).map((id) => getEvent(env, id, now)))).filter((ev): ev is EventOut => !!ev);
  const offers = await supportOffers(env, post.id, stores);
  return { items, known: stores.map((ev) => ({ eventId: ev.id, title: ev.title, placeText: ev.placeText, status: offers.find((o) => o.eventId === ev.id)?.status ?? 'new' })) };
}

export async function adminListReviews(env: Env, now: number): Promise<AdminReview[]> {
  const { results } = await env.DB.prepare("SELECT * FROM posts WHERE confirm_state = 'review' ORDER BY fetched_at LIMIT 50").all<PostRow>();
  const plans = results.map(readPlan);
  const statuses = await taipaiWordStatuses(env, [...new Set(plans.flatMap((p) => p?.taipaiHints ?? []))]);
  const knowns = await Promise.all(results.map((post, i) => knownInReview(env, post, plans[i], now)));
  return results.map((post, i) => {
    const plan = plans[i];
    return {
      id: post.id,
      module: moduleOf(post.module),
      permalink: post.permalink ?? '',
      username: post.username,
      text: post.text,
      supplement: post.supplement ?? null,
      reason: post.confirm_note ?? null,
      aiNote: plan?.note ?? null,
      aiTaipai: !!plan && plan.early !== NOT_TAIPAI,
      taipaiWord: plan?.taipaiWord ?? null,
      hints: (plan?.taipaiHints ?? []).map((word) => ({ word, status: statuses.get(word) ?? null })),
      requestedAt: post.fetched_at,
      preview: previewOf(knowns[i].items, now),
      known: knowns[i].known,
    };
  });
}

/**
 * 管理者審核：approve 通過，放上雷達（算回報的人一則）；refuse 不通過（reason 選填，再貼這個連結的人看得到）。
 * approve 帶 word（按了 AI 抓的說法「採用」）：這個詞也採用成台派用詞，之後貼文寫到就算台派。
 * 台派雷達：讀出來的店家雷達上已經有了（店名一樣），這則算進那家店的台派分數（supported；2026-12-16，以前通過了什麼都沒發生）。
 * 先改狀態再寫進雷達：同時按兩次只會放一次
 */
export async function adminDecideReview(env: Env, id: string, body: unknown, now: number): Promise<{ outcome: LinkOutcome; events: number; supported?: Array<{ eventId: number; storeTitle: string; tagsAdded: string[] }> }> {
  const b = (body && typeof body === 'object' ? body : {}) as { action?: unknown; reason?: unknown; word?: unknown };
  const post = await getPost(env, id);
  if (!post) throw new ReportError(404, '找不到這則回報');
  const gone = '這則已經處理過了，請重新整理';
  if (post.confirm_state !== 'review') throw new ReportError(409, gone);
  if (b.action === 'refuse') {
    const reason = reviewText(b.reason);
    const r = await env.DB.prepare("UPDATE posts SET confirm_state = 'refused', review_note = ?, reviewed_at = ? WHERE id = ? AND confirm_state = 'review'").bind(reason || null, now, id).run();
    if (!r.meta.changes) throw new ReportError(409, gone);
    return { outcome: 'refused', events: 0 };
  }
  if (b.action !== 'approve') throw new ReportError(400, 'action 要是 approve 或 refuse');
  const word = b.word === undefined ? null : cleanTaipaiWord(b.word);
  if (b.word !== undefined && !word) throw new ReportError(400, '要採用的說法是空的');
  const plan = readPlan(post);
  if (!plan) throw new ReportError(409, '判讀結果不見了');
  const lock = await env.DB.prepare("UPDATE posts SET confirm_state = 'confirmed', confirm_plan = NULL, reviewed_at = ? WHERE id = ? AND confirm_state = 'review'").bind(now, id).run();
  if (!lock.meta.changes) throw new ReportError(409, gone);
  let result: Awaited<ReturnType<typeof commitPlan>>;
  try {
    result = await commitPlan(env, id, plan.items, now);
  } catch (e) {
    await env.DB.prepare("UPDATE posts SET confirm_state = 'review', confirm_plan = ?, reviewed_at = NULL WHERE id = ?").bind(post.confirm_plan ?? null, id).run();
    throw e;
  }
  // 算回報的人一則（收集卡、順幣）：記在這則最後一筆回報上
  const sub = await env.DB.prepare(`SELECT id, device FROM submissions WHERE post_id = ? AND ${NOT_SUPPLEMENT} ORDER BY id DESC LIMIT 1`).bind(id).first<{ id: number; device: string | null }>();
  if (sub) await env.DB.prepare('UPDATE submissions SET result = ? WHERE id = ?').bind(JSON.stringify(result.reasons), sub.id).run();
  const outcome = summarize(result.reasons);
  await afterListed(env, post, plan, outcome, sub?.device ?? null, now);
  if (word) await adoptTaipaiWord(env, word, post.id, post.permalink, now);
  if (!keepsPlan(post, result.reasons)) return { outcome, events: result.events.length };
  await env.DB.prepare('UPDATE posts SET confirm_plan = ? WHERE id = ?').bind(post.confirm_plan ?? null, id).run();
  const supported = await supportApproved(env, post, plan, word, sub?.device ?? null, now).catch((e) => (console.warn('review support failed', e), []));
  if (supported.length > 0) await creditSupport(env, sub?.device ?? null, post.id, now);
  return { outcome, events: result.events.length, supported };
}

/** 管理者通過的這則，把雷達上已經有的店家各補充一則（算進台派分數、補標籤）；回報的人已經補充過的不動（在「補充貼文」審核） */
async function supportApproved(env: Env, post: PostRow, plan: StoredPlan, word: string | null, device: string | null, now: number): Promise<Array<{ eventId: number; storeTitle: string; tagsAdded: string[] }>> {
  const { items, known } = await knownInReview(env, post, plan, now);
  const out: Array<{ eventId: number; storeTitle: string; tagsAdded: string[] }> = [];
  for (const k of known) {
    if (k.status === 'pending' || k.status === 'approved') continue;
    const sp = supportPostOf(post, plan, cleanTags(supportTagsOf(plan, items, k.eventId)));
    const r = await addSupport(env, k.eventId, sp, word ?? plan.taipaiWord ?? null, true, device, null, now, mergeTagsAt(env, now));
    out.push({ eventId: r.eventId, storeTitle: r.storeTitle, tagsAdded: r.tagsAdded ?? [] });
  }
  return out;
}

/** 我的回報（用同一個瀏覽器回報、確認放上雷達的，包括沒有連結的）：on_radar 在雷達上、attached 附在別的據點、not_listed 已結束或沒放上 */
export interface MyReport {
  postId: string;
  permalink: string;
  username: string | null;
  title: string;
  state: 'on_radar' | 'attached' | 'not_listed';
  /** 雷達上還沒結束的場次 */
  events: number;
  /** 點了跳到雷達上的哪一場 */
  eventId: number | null;
  reportedAt: number;
  /** 回報在哪個模組 */
  module: string;
}

/**
 * 這個裝置 30 天內回報、有放上雷達的貼文（附在別的據點的也算）。還沒確認、說判讀錯了、跟雷達上重複而沒放上的不列。
 * 回報紀錄 30 天後刪除，更早的就認不出來了。
 */
export async function myReports(env: Env, device: string): Promise<MyReport[]> {
  // 先把這個裝置的回報照貼文合起來（同一則補充、修改會有好幾筆；idx_submissions_device_post 不用回表），每一則貼文只查一次 posts、events。
  // CROSS JOIN、+p.source：一定從這個裝置的回報找貼文（照 source 的索引會把所有回報的貼文讀一遍）
  const { results: posts } = await env.DB.prepare(
    `SELECT p.id, p.permalink, p.username, p.text, p.confirm_state, p.link_role, p.module, m.reported_at
       FROM (SELECT post_id, MAX(created_at) AS reported_at FROM submissions WHERE device = ? GROUP BY post_id) m
       CROSS JOIN posts p ON p.id = m.post_id
      WHERE +p.source IN ('link', 'youtube', 'note', 'accupass', 'opentix', 'peatix', 'luma', 'kktix', 'shop', 'profile') AND p.confirm_state = 'confirmed'
        AND (p.link_role = 'related' OR EXISTS (SELECT 1 FROM events e WHERE e.post_id = p.id))
      ORDER BY m.reported_at DESC LIMIT 30`,
  )
    .bind(device)
    .all<{ id: string; permalink: string | null; username: string | null; text: string; confirm_state: string | null; link_role: string | null; module: string; reported_at: number }>();
  if (posts.length === 0) return [];
  const { results: evs } = await env.DB.prepare(
    // +status：照 post_id 的索引找這幾則（用 status 的索引會把雷達上所有進行中、即將開始的都讀一遍）
    `SELECT id, post_id, title FROM events WHERE +status IN ('upcoming', 'active') AND post_id IN (${posts.map(() => '?').join(',')}) ORDER BY start_at`,
  )
    .bind(...posts.map((p) => p.id))
    .all<{ id: number; post_id: string; title: string }>();
  return posts.map((p) => {
    const mine = evs.filter((e) => e.post_id === p.id);
    const state: MyReport['state'] = mine.length > 0 ? 'on_radar' : p.link_role === 'related' ? 'attached' : 'not_listed';
    const firstLine = p.text.split('\n').map((x) => x.trim()).find(Boolean) ?? '';
    return {
      postId: p.id,
      permalink: p.permalink ?? '',
      username: p.username,
      title: mine[0]?.title ?? firstLine.slice(0, 40),
      state,
      events: mine.length,
      eventId: mine[0]?.id ?? null,
      reportedAt: p.reported_at,
      module: moduleOf(p.module),
    };
  });
}

/**
 * 回報的人刪除自己的回報：雷達上這則的事件都拿掉。
 * 這則取代過同一個帳號的舊據點的話，舊據點還沒過的時段放回雷達；附在這則上的別人的貼文改附回舊據點（沒有舊的就解除）。
 */
export async function withdrawReport(env: Env, postId: string, device: string, now: number): Promise<{ ok: true; removed: number }> {
  const owned = await env.DB.prepare('SELECT 1 AS ok FROM submissions WHERE post_id = ? AND device = ? LIMIT 1').bind(postId, device).first<{ ok: number }>();
  if (!owned) throw new ReportError(403, '只能刪除自己回報的貼文，而且要用回報時的同一個瀏覽器（30 天內）');
  const post = await getPost(env, postId);
  if (!post || !['link', 'youtube', 'note', 'accupass', 'opentix', 'peatix', 'luma', 'kktix', 'shop', 'profile'].includes(post.source)) throw new ReportError(404, '找不到這則回報');
  if (post.confirm_state === 'withdrawn') return { ok: true, removed: 0 };
  const removed = (await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE post_id = ? AND status IN ('upcoming', 'active')").bind(postId).first<{ n: number }>())?.n ?? 0;
  const { results: prev } = await env.DB.prepare("SELECT id FROM posts WHERE linked_to = ? AND link_role = 'previous' ORDER BY posted_at DESC").bind(postId).all<{ id: string }>();
  const restore = prev.map((p) =>
    env.DB.prepare(
      "UPDATE events SET status = CASE WHEN start_at <= ? THEN 'active' ELSE 'upcoming' END, ended_reason = NULL, updated_at = ? WHERE post_id = ? AND status = 'ended' AND ended_reason = 'replaced' AND end_at > ?",
    ).bind(now, now, p.id, now),
  );
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ended_reports WHERE event_id IN (SELECT id FROM events WHERE post_id = ?)').bind(postId),
    env.DB.prepare('DELETE FROM events WHERE post_id = ?').bind(postId),
    // 車掃路線跟著事件一起拿掉
    env.DB.prepare('DELETE FROM routes WHERE post_id = ?').bind(postId),
    ...restore,
    prev.length > 0
      ? env.DB.prepare("UPDATE posts SET linked_to = ? WHERE linked_to = ? AND link_role = 'related'").bind(prev[0].id, postId)
      : env.DB.prepare("UPDATE posts SET linked_to = NULL, link_role = NULL WHERE linked_to = ? AND link_role = 'related'").bind(postId),
    env.DB.prepare("UPDATE posts SET linked_to = NULL, link_role = NULL WHERE linked_to = ? AND link_role = 'previous'").bind(postId),
    env.DB.prepare("UPDATE posts SET confirm_state = 'withdrawn', confirm_plan = NULL, linked_to = NULL, link_role = NULL WHERE id = ?").bind(postId),
  ]);
  // 自己刪掉的回報不算進累計（已經給的卡、道具不收回）
  await uncreditReport(env, postId);
  return { ok: true, removed };
}

export interface EndedReportResult {
  count: number;
  needed: number;
  ended: boolean;
}

/** 回報已發完／已結束，不同的人回報到門檻就下架（發放的話同一則貼文、同一個地點之後的場次一起） */
export async function reportEnded(env: Env, eventId: number, ip: string, now: number): Promise<EndedReportResult> {
  const ev = await env.DB.prepare(
    "SELECT e.id, e.status, e.start_at, e.post_id, e.place_text, e.extra, p.source FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id = ? AND e.status IN ('upcoming', 'active')",
  )
    .bind(eventId)
    .first<{ id: number; status: string; start_at: number; post_id: string; place_text: string; extra: string | null; source: string }>();
  if (!ev) throw new ReportError(404, '這個發放或活動已經下架了');
  if (ev.source === 'official') throw new ReportError(400, '官方行程不開放回報，以官網公布為準');
  if (ev.source === 'site') throw new ReportError(400, '主辦單位公告的活動不開放回報，以主辦單位公布為準');
  if (ev.start_at > now) throw new ReportError(400, '還沒開始，等開始後再回報');

  const mine = await countSince(env, 'SELECT COUNT(*) AS n FROM ended_reports WHERE ip_hash = ? AND created_at > ?', [ip, now - 3600]);
  if (mine >= ENDED_PER_IP_PER_HOUR) throw new ReportError(429, '回報太頻繁了，請過一陣子再試');

  await env.DB.prepare('INSERT OR IGNORE INTO ended_reports (event_id, ip_hash, created_at) VALUES (?, ?, ?)').bind(eventId, ip, now).run();
  const count = await countSince(env, 'SELECT COUNT(*) AS n FROM ended_reports WHERE event_id = ?', [eventId]);
  const ended = count >= ENDED_REPORTS_NEEDED;
  if (ended) {
    await env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = 'reported', updated_at = ? WHERE id = ?").bind(now, eventId).run();
    // 發放（v1.748）：東西是同一批，發完了同一則貼文、同一個地點之後的場次也一起下架（「週一至週五」拆成的五天）；其他活動只下架這一場
    if (topicOf(parseExtra(ev.extra)) === '發放') {
      await env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = 'reported', updated_at = ? WHERE post_id = ? AND place_text = ? AND start_at > ? AND status IN ('upcoming', 'active')")
        .bind(now, ev.post_id, ev.place_text, ev.start_at)
        .run();
    }
  }
  return { count, needed: ENDED_REPORTS_NEEDED, ended };
}

export interface RecheckLinksResult {
  checked: number;
  deleted: number;
  ended: number;
  edited: number;
  /** 活動頁後來才進到可以放的範圍、補放上去的場次 */
  added?: number;
}

/** 連續讀 Peatix 活動頁的間隔（robots.txt 的 Crawl-delay 1 秒，多留一點）；KKTIX 也一樣隔開 */
const PEATIX_DELAY_MS = 1100;
/** 活動頁雷達上的場次都結束了、後面還有場次的（之後才進到 90 天內）：放上去之後幾天內一天看一次 */
const DORMANT_PAGE_SEC = 150 * 86400;
const DORMANT_PAGE_BATCH = 5;
const PAGE_SOURCES = ['accupass', 'opentix', 'peatix', 'luma', 'kktix'] as const;
/** 一輪最多看幾家複製過去的店家的原貼文 */
const COPY_RECHECK_BATCH = 10;

/**
 * 定時重讀使用者回報的貼文：刪文就下架、改成「發完了」就結束、內容改了就重新判讀。
 * 審核通過的固定據點（spot-）只看有沒有刪文：內容以審核時填的為準，貼文常寫「送完為止」不能當成發完。
 * Threads 個人頁（prof-）放上雷達後不再重讀（2026-12-09 使用者說不需要每天重讀，原本每天看帳號還在不在）
 */
export async function recheckLinks(env: Env, now: number): Promise<RecheckLinksResult> {
  // 寵物友善（2026-12-03 起也收店家）：還在雷達上的都是店家時跟台派一樣一天看一次，有活動、照顧寵物、協尋送養的照舊 30 分鐘
  const rows = await env.DB.prepare(
    `SELECT DISTINCT p.id, p.text, p.module FROM posts p JOIN events e ON e.post_id = p.id
     WHERE p.source IN ('link', 'youtube', 'spot', 'accupass', 'opentix', 'peatix', 'luma', 'kktix') AND e.status IN ('upcoming', 'active')
       AND (p.checked_at IS NULL OR p.checked_at <= CASE WHEN p.module IN (${STORE_MODULES.map((m) => `'${m}'`).join(', ')})
         OR (p.module = 'dog' AND NOT EXISTS (SELECT 1 FROM events x WHERE x.post_id = p.id AND x.status IN ('upcoming', 'active') AND x.kind != 'store')) THEN ? ELSE ? END)
     ORDER BY p.checked_at ASC LIMIT ?`,
  )
    .bind(now - RECHECK_STORE_SEC, now - RECHECK_LINK_SEC, RECHECK_LINK_BATCH)
    .all<{ id: string; text: string; module?: string | null }>();
  // 活動頁雷達上的場次都結束了（2026-12-09）：後面可能還有之後才進到 90 天內的場次，一天看一次，補放上去
  const dormant = await env.DB.prepare(
    `SELECT p.id, p.text, p.module FROM posts p
     WHERE p.source IN (${PAGE_SOURCES.map((x) => `'${x}'`).join(', ')}) AND p.confirm_state = 'confirmed' AND p.posted_at > ?
       AND (p.checked_at IS NULL OR p.checked_at <= ?)
       AND NOT EXISTS (SELECT 1 FROM events e WHERE e.post_id = p.id AND e.status IN ('upcoming', 'active'))
     ORDER BY p.checked_at ASC LIMIT ?`,
  )
    .bind(now - DORMANT_PAGE_SEC, now - RECHECK_STORE_SEC, DORMANT_PAGE_BATCH)
    .all<{ id: string; text: string; module?: string | null }>();
  for (const d of dormant.results ?? []) if (!rows.results.some((r) => r.id === d.id)) rows.results.push(d);
  // 管理者從台派複製到其他雷達的店家（copy-，2026-12-09 使用者選）：原本是 Threads、YouTube 貼文的，一天看一次那則原貼文，刪了就一起下架（不重新判讀）
  const copies = await env.DB.prepare(
    `SELECT DISTINCT p.id, p.text, p.module, p.permalink FROM posts p JOIN events e ON e.post_id = p.id
     WHERE p.source = 'copy' AND e.status IN ('upcoming', 'active') AND (p.permalink LIKE '%threads.%/post/%' OR p.permalink LIKE '%youtube.com/%')
       AND (p.checked_at IS NULL OR p.checked_at <= ?)
     ORDER BY p.checked_at ASC LIMIT ?`,
  )
    .bind(now - RECHECK_STORE_SEC, COPY_RECHECK_BATCH)
    .all<{ id: string; text: string; module?: string | null; permalink: string | null }>();
  const out: RecheckLinksResult = { checked: 0, deleted: 0, ended: 0, edited: 0 };
  const endAll = (postId: string, reason: string) =>
    env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = ?, updated_at = ? WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated')")
      .bind(reason, now, postId)
      .run();

  // 複製過去的店家：只看原貼文還在不在
  for (const c of copies.results ?? []) {
    out.checked++;
    if (await originalGone(c.permalink)) {
      await endAll(c.id, 'deleted');
      out.deleted++;
    }
    await env.DB.prepare('UPDATE posts SET checked_at = ? WHERE id = ?').bind(now, c.id).run();
  }

  // Peatix 的 robots.txt 要求每次讀隔 1 秒（Crawl-delay: 1）
  let peatixAt = 0;
  for (const row of rows.results) {
    out.checked++;
    const pg = pageOfPostId(row.id);
    if (pg) {
      if (pg.site === 'peatix' || pg.site === 'kktix') {
        const wait = peatixAt + PEATIX_DELAY_MS - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        peatixAt = Date.now();
      }
      await recheckEventPage(env, pg, row, now, out, endAll);
      continue;
    }
    // YouTube 社群貼文（yt-）跟 Threads 貼文一樣：刪文下架、改成結束了就結束、改了內容重新判讀
    const r: EmbedResult = row.id.startsWith('yt-') ? await fetchYoutubePost(youtubeIdOf(row.id)) : await fetchThreadsPost(threadsCodeOf(row.id));
    await env.DB.prepare('UPDATE posts SET checked_at = ? WHERE id = ?').bind(now, row.id).run();
    // 存的內文可能接了地點標記（以前存的沒有），兩種都算沒改
    const changed = r.status === 'ok' && r.text !== row.text && withLocationTag(r.text, r.location) !== row.text;
    if (r.status === 'gone') {
      await endAll(row.id, 'deleted');
      out.deleted++;
    } else if (r.status === 'ok' && changed && row.id.startsWith('spot-')) {
      await env.DB.prepare('UPDATE posts SET text = ? WHERE id = ?').bind(r.text, row.id).run();
    } else if (r.status === 'ok' && changed) {
      const module = moduleOf(row.module);
      // 寵物友善（2026-12-03 使用者說原貼文改成已找到、已送養就下架）：同一則可能還有店家，
      // 找到了、送出去了只結束走失協尋、送養；其他結束的說法（已徵到、活動結束）結束店家以外的。內文記下來，不用一直重看
      if (module === 'dog' && detectEnded(r.text, module)) {
        const only = PET_ENDED_RE.test(r.text) ? "kind = 'notice'" : "kind != 'store'";
        await env.DB.batch([
          env.DB.prepare(`UPDATE events SET status = 'ended', ended_reason = 'author', updated_at = ? WHERE post_id = ? AND ${only} AND status IN ('upcoming', 'active', 'unlocated')`).bind(now, row.id),
          env.DB.prepare('UPDATE posts SET text = ? WHERE id = ?').bind(withLocationTag(r.text, r.location), row.id),
        ]);
        out.ended++;
        continue;
      }
      if (detectEnded(r.text, module)) {
        await endAll(row.id, 'author');
        out.ended++;
        continue;
      }
      // 作者改了時間或地點：舊的事件刪掉，用新內容重新判讀
      out.edited++;
      await env.DB.batch([
        env.DB.prepare("DELETE FROM ended_reports WHERE event_id IN (SELECT id FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated'))").bind(row.id),
        env.DB.prepare("DELETE FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated')").bind(row.id),
        env.DB.prepare('UPDATE posts SET text = ? WHERE id = ?').bind(withLocationTag(r.text, r.location), row.id),
      ]);
      const post = await getPost(env, row.id);
      if (post) {
        try {
          await processPost(env, post, now);
        } catch (e) {
          console.warn(`reprocess failed for ${row.id}: ${String(e)}`);
        }
      }
    }
  }
  return out;
}

/**
 * 重讀活動頁（活動通、OPENTIX）：不見了就下架、全部標成取消就結束；時間、地點、名稱、場次改了，照新的活動頁重排
 * （活動頁就是主辦單位的公告，不用再問回報的人）
 */
async function recheckEventPage(env: Env, pg: { site: PageSite; id: string }, row: { id: string; text: string }, now: number, out: RecheckLinksResult, endAll: (postId: string, reason: string) => Promise<unknown>): Promise<void> {
  const r = await PAGE_SITES[pg.site].fetch({ id: pg.id });
  await env.DB.prepare('UPDATE posts SET checked_at = ? WHERE id = ?').bind(now, row.id).run();
  if (r.status === 'gone') {
    await endAll(row.id, 'deleted');
    out.deleted++;
    return;
  }
  if (r.status !== 'ok') return;
  if (r.page.sessions.every((s) => s.cancelled)) {
    await endAll(row.id, 'author');
    out.ended++;
    return;
  }
  const text = eventPageText(r.page);
  if (text === row.text) {
    // 活動頁沒改：之前超過 90 天、好幾天的只排了前幾天的場次，進到可以放的範圍就補放上去（2026-12-09 使用者選）
    const added = await addNewSessions(env, row.id, r.page, text, now);
    if (added > 0) out.added = (out.added ?? 0) + added;
    return;
  }
  out.edited++;
  let plan: StoredPlan;
  try {
    plan = await planEventPage(env, r.page, text, now);
  } catch (e) {
    // 新的活動頁排不上（例如改成線上、拿掉時間）：舊的先下架
    console.warn(`event page replan failed for ${row.id}: ${String(e)}`);
    await endAll(row.id, 'author');
    return;
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ended_reports WHERE event_id IN (SELECT id FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated'))").bind(row.id),
    env.DB.prepare("DELETE FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated')").bind(row.id),
    env.DB.prepare('UPDATE posts SET text = ? WHERE id = ?').bind(text, row.id),
  ]);
  await commitPlan(env, row.id, plan.items, now);
}

/** 複製過去的店家的原貼文（Threads、YouTube 貼文的網址）刪了：只有確定不見了才算，讀不到、看不懂的不算 */
async function originalGone(permalink: string | null): Promise<boolean> {
  const th = permalink ? parseThreadsUrl(permalink) : null;
  const yt = !th && permalink ? parseYoutubePostUrl(permalink) : null;
  if (!th && !yt) return false;
  const r = th ? await fetchThreadsPost(th.code) : await fetchYoutubePost(yt!.id);
  return r.status === 'gone';
}

/**
 * 活動頁的場次後來才進到可以放的範圍（90 天內；好幾天的展覽一次只排 6 天）：還沒放過的補放上去，已經放上去的不動（編號、分享連結照舊）。
 * 放過的認開始時間（雷達上的、下架的、結束的、手動改過時間的原本時間都算）；分類、關鍵字照已經放上去的，不再問 AI。
 * 有一場被管理者、回報問題下架過的（reported）、活動頁不見的（deleted）整則不補。回傳補了幾場
 */
export async function addNewSessions(env: Env, postId: string, page: EventPage, text: string, now: number): Promise<number> {
  const acts = pageActivities(page, now);
  if (typeof acts === 'string') return 0;
  const [evs, fixes] = await Promise.all([
    env.DB.prepare('SELECT start_at, extra, ended_reason FROM events WHERE post_id = ?').bind(postId).all<{ start_at: number; extra: string | null; ended_reason?: string | null }>(),
    env.DB.prepare("SELECT at_key FROM manual_fixes WHERE post_id = ? AND kind = 'time'").bind(postId).all<{ at_key: number }>(),
  ]);
  if ((evs.results ?? []).some((e) => e.ended_reason === 'reported' || e.ended_reason === 'deleted' || e.ended_reason === 'rejected')) return 0;
  const known = new Set([...(evs.results ?? []).map((e) => e.start_at), ...(fixes.results ?? []).map((f) => f.at_key)]);
  const fresh = acts.filter((a) => !known.has(a.startAt) && a.startAt <= now + MAX_FUTURE_SEC && (a.endAt ?? a.startAt + 7200) > now);
  if (fresh.length === 0) return 0;
  const had = (evs.results ?? []).find((e) => topicOf(e.extra) || tagsOf(e.extra).length > 0)?.extra ?? null;
  const [topic, tags] = [topicOf(had), tagsOf(had)];
  await pinByVenue(env, fresh);
  const items = await planManual(env, fresh.map(({ venue: _venue, ...a }) => ({ ...a, topic, tags })), now, text, null, tags);
  const r = await commitPlan(env, postId, items, now);
  return r.events.length;
}

/** 隱私權政策承諾：回報紀錄（IP 雜湊）最多留 30 天 */
export async function purgeReports(env: Env, cutoff: number): Promise<number> {
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM submissions WHERE created_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM ended_reports WHERE created_at < ?').bind(cutoff),
    env.DB.prepare('UPDATE spot_requests SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?').bind(cutoff),
    env.DB.prepare("DELETE FROM settings WHERE key LIKE 'locate:%' AND updated_at < ?").bind(cutoff),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}

/**
 * 沒有連結的回報（v1.578–v1.587：貼文字、上傳截圖、自己填，posts.source = 'note'）已經拿掉了（v1.588 使用者說「文字貼圖跟自己填先拿掉」）：
 * 不收新的、還沒確認的不能再確認或修改；已經放上雷達的照樣顯示（未查證），回報的人在「我的回報」還能刪除
 */
export const NOTES_CLOSED = '沒有連結的回報（貼文字、截圖、自己填）已經拿掉了，請貼 Threads 貼文的連結';
