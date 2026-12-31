import type { Env } from './env';
import { bioNameInsteadOfPlainName, fetchThreadsProfile, nameInsteadOfHandle, profileCandidates, profileHintText, profileOfPostText, type ThreadsProfile } from './sources/profile';
import { adoptedTags } from './learnedTags';
import { ACTIVITY_SPEC, ONLINE_PLACE, applySupplementDate, cleanTags, MAX_TAGS, datedSpotsToSingle, reconcileRouteStops, ROUTE_WORDS, closedWeekdays, slotWeekdays, dropBroughtItem, dropSelfPlace, extractFromPost, localizeTimes, missingActivityParts, openWeekdaysFromText, splitDropTimes, splitDailyActivity, splitMultiDay, splitWeeklyOpenDays, splitWeekdayWeekend, spotHoursFromText, startNowForDeadline, storeAbroad, guessedMidnight, localToUnix, MODULE_TAGS, postTags, regionTimeZone, storeFeatureTags, timeZoneOf, topicExtra, untilInText, weekdaysInText, str, type ActivityPart, type EventKind, type ExtractedEvent, type ExtractSpec, type JobInfo } from './extract';
import { cityOfHouse, geocodeAddress, parseTwAddress, type TwAddress } from './address';
import { SESSION_SPEC } from './badminton';
import { FOOD_SHOP_SPEC, FOOD_SPEC } from './food';
import { jobRisks, WORK_SPEC } from './jobs';
import { PET_PROFILE_SPEC, PET_SPEC } from './pets';
import { dropSelfStorePlace, NOT_TAIPAI, STORE_DAYS, storeExtra, TAIPAI_SPEC, taipaiSpec } from './taipai';
import { allTaipaiWords, taipaiWordLists } from './taipaiWords';
import { formatHours, parseHours } from './hours';
import { BOOKS_SPEC } from './books';
import { SIGHTS_SPEC } from './sights';
import { cityHallSpot, NO_PLACE_TEXT, otherPlaces, PARTY_SPEC } from './party';
import { addMergedPost, approvedUpdates, issuePostCode, moveIssueUpdates, placeKeyOfIssue, rekeyIssueUpdates, updateKey, type IssueUpdate } from './issueUpdates';
import { approvedSupports, supportsOf, type TaipaiSupport } from './taipaiSupports';
import { knownStores, matchStore, storeAtAddress, storeOnStreet, type KnownStore } from './knownStores';
import { storeTypesOf } from './stores';
import { nameCore, storeKey } from './storeNames';
import { isSubOf } from './subtypes';
import { DEFAULT_MODULE, isStoreModule, moduleOf, type ModuleId } from './modules';
import { adminArea, cityLevel, cityOfDistrict, cityOfRoad, countryOfPlace, foreignAddress, geocode, geocodeFirst, geocodeStreet, geocodeWorld, isAreaOnly, placeCandidates, placeCity, regionOfPlace, type GeoPoint } from './geocode';
import { noteCountry } from './countries';
import { listActiveKeywords, type KeywordRow } from './keywords';
import { parseThreadsTimestamp, type ThreadsClient } from './threads';
import { nowSec, parseIsoToUnix } from './util';

export type EventStatus = 'upcoming' | 'active' | 'ended' | 'unlocated';

export interface PostRow {
  id: string;
  username: string | null;
  text: string;
  permalink: string | null;
  posted_at: number;
  keyword: string | null;
  source: string;
  fetched_at: number;
  processed_at: number | null;
  extraction: string | null;
  /** 回報的貼文判讀花了多久（毫秒，從讀貼文到判讀、定位好；v1.831） */
  judge_ms?: number | null;
  /** 回報的人補充的地點或時間，判讀時接在貼文後面 */
  supplement?: string | null;
  /**
   * 使用者回報的確認狀態：null（排程搜尋到的、舊資料）、pending、confirmed、rejected、withdrawn（回報的人刪除了）；
   * 台派雷達：review 送給管理者審核（2026-12-11 起管理者以外的回報都是）、refused 審核沒通過（review_note 是原因）
   */
  confirm_state?: 'pending' | 'confirmed' | 'rejected' | 'withdrawn' | 'review' | 'refused' | null;
  confirm_plan?: string | null;
  /** 回報的人說哪裡錯；送給管理者判斷時是回報的人寫的為什麼是台派 */
  confirm_note?: string | null;
  review_note?: string | null;
  reviewed_at?: number | null;
  /** 哪個模組：current 洋流、dog 寵物友善（原本叫狗狗陪伴）… */
  module?: string;
  /** 景點規劃的後續貼文：加到哪個規劃（規劃第一則貼文的 id，2026-12-08） */
  plan_of?: string | null;
}

export interface EventRow {
  id: number;
  post_id: string;
  kind: EventKind;
  title: string;
  item: string | null;
  start_at: number;
  end_at: number;
  place_text: string;
  place_query: string | null;
  lat: number | null;
  lng: number | null;
  status: EventStatus;
  confidence: number | null;
  ended_reason: string | null;
  all_day?: number;
  end_open?: number;
  until_open?: number;
  spot?: number;
  approx_area?: string | null;
  weekdays?: string | null;
  /** 國外活動的當地時區（IANA）；台灣是 null */
  tz?: string | null;
  /** 管理者直接改的標題 */
  title_manual?: number;
  /** 模組自己的欄位（JSON） */
  extra?: string | null;
  last_checked_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface EventOut {
  id: number;
  kind: EventKind;
  title: string;
  item: string | null;
  startAt: number;
  endAt: number;
  placeText: string;
  lat: number;
  lng: number;
  status: 'upcoming' | 'active';
  confidence: number | null;
  keyword: string | null;
  /** 只有日期、沒有公布時間 */
  allDay: boolean;
  /** 貼文沒寫結束時間（畫面寫「發完為止」）；endAt 只是系統自動下架的時間 */
  endOpen: boolean;
  /** 固定據點沒寫最後一天（畫面寫「發完為止」） */
  untilOpen: boolean;
  /** 有幾個人回報已發完／已結束 */
  endedReports: number;
  /** 固定據點的其中一天（同一則貼文、同一地點的每天各一筆） */
  spot: boolean;
  /** 找不到精確地點、只定位到鄉鎮區中心時的區域名稱，例如「雲林縣虎尾鎮」 */
  approxArea: string | null;
  /** 固定據點每週幾開（1 = 週一 … 7 = 週日），每天則 null */
  weekdays: number[] | null;
  /** 國外活動的當地時區（IANA），畫面用當地時間顯示；台灣是 null */
  tz: string | null;
  /** 管理者直接改過標題：畫面就用 title，不從地點拆店名 */
  manualTitle: boolean;
  /** 模組自己的欄位，例如職缺的工作期間、薪資、防詐提醒 */
  extra: Record<string, unknown> | null;
  /** 固定據點才有：第一個時段開始的時間，還沒到就是「還沒開始」（不是休息中） */
  firstStartAt?: number;
  /** 官方行程才有：併進來的新聞、Threads 貼文（相關報導） */
  related?: RelatedPost[];
  /** 政黨雷達的市政問題才有：審核通過的後續進度（照貼文時間由舊到新，issueUpdates.ts） */
  updates?: IssueUpdate[];
  /** 台派雷達的店家才有：審核通過的補充貼文（台派分數 = 1 + 幾則，2026-12-13，taipaiSupports.ts） */
  supports?: TaipaiSupport[];
  /** 這則貼文有車掃路線（這一點可能是路線上的一站）：網頁沒有這條路線就重抓路線，免得每一站都畫出來 */
  route?: true;
  post: {
    id: string;
    source: string;
    username: string | null;
    permalink: string | null;
    postedAt: number;
    text: string;
    /** 回報的人補充的地點或時間 */
    supplement?: string | null;
  };
}

export interface RelatedPost {
  id: string;
  source: string;
  title: string;
  url: string | null;
  postedAt: number;
  /** 固定據點才有：previous 同一個帳號之前的貼文（已被取代），related 別人提到這個據點的貼文 */
  role?: 'previous' | 'related';
}

export const DEFAULT_DURATION_SEC = 2 * 3600;
/** 洋流的活動：寫了哪天幾點開始、沒寫幾點結束的（畫面只寫幾點開始），雷達上從開始排這麼久 */
export const OPEN_END_SEC = 2 * 3600;
/** 收多久以後開始的（v1.851 使用者說從 21 天改成 60 天，2026-12-09 改成 90 天）；前端抓資料、日期選單也照這個 */
export const MAX_FUTURE_SEC = 90 * 86400;
const LOOKBACK_SEC = 24 * 3600;
export const MIN_CONFIDENCE = 0.5;
/**
 * 固定據點沒寫最後一天（發完為止）：先排到這麼多天後，之後每天往後補（extendOpenSpots），
 * 不預設最後一天；貼文刪了、作者說發完、管理者下架才停
 */
export const SPOT_AHEAD_DAYS = 14;
/** 隱私權政策：貼文最多留 30 天，沒寫最後一天的據點最多排到發文後這麼多天 */
export const SPOT_MAX_DAYS = 30;
const DAY_SEC = 86400;
const TAIPEI_OFFSET_SEC = 8 * 3600;
const DUP_WINDOW_SEC = 30 * 60;
const DUP_DEG = 0.0014; // 約 150 m
const RECHECK_INTERVAL_SEC = 600;
const RECHECK_BATCH = 20;

export const ENDED_WORDS = [
  '發完', '送完', '領完', '完售', '售完', '收攤', '撤收', '沒了', '沒有了', '已結束', '結束了', '結束囉', '活動結束', '提前結束',
  // 職缺（狗狗陪伴）：作者改成徵到了（「額滿為止」這種原本就會寫的不算，所以不收單獨的「額滿」）
  '已徵到', '徵到了', '已找到', '找到了', '已額滿', '已錄取', '停止招募', '暫停招募', '已截止', '徵才結束',
  // 臨打（羽球臨打）：滿了、取消了
  '名額已滿', '已滿員', '滿員了', '人數已滿', '臨打取消', '今日取消', '今天取消', '本週取消', '場地取消',
  // 場地出讓（羽球臨打，v1.832）：讓出去了
  '已出讓', '已讓出', '已轉讓', '已轉出',
  // 美食品味：今天不出攤、揪滿了（「收攤」「售完」上面已經有）
  '今日不出攤', '今天不出攤', '今日休息', '今天休息', '臨時休息', '已滿團', '揪滿了', '揪到了',
];
const ENDED_RE = new RegExp(ENDED_WORDS.join('|'));

/**
 * 寵物友善的走失協尋、撿到、送養：作者改成找到了、送出去了（2026-12-03 使用者說狗狗陪伴改成寵物友善，原貼文改成已找到、已送養就下架）。
 * 單獨的「尋獲」「找到主人」不收：協尋文本來就會寫「如有尋獲請聯絡」「幫牠找到主人」
 */
export const PET_ENDED_WORDS = [
  '已尋獲', '尋獲了', '已找回', '找回了', '已領回', '平安回家', '已回家', '回到家了', '已找到主人', '主人找到了',
  '已送養', '送養成功', '已被領養', '已領養', '已被認養', '已認養', '已找到家', '找到新家了',
];
export const PET_ENDED_RE = new RegExp(PET_ENDED_WORDS.join('|'));

/** 作者後續貼文或回覆是否宣告發完；寵物友善（dog）的再看找到了、送養了 */
export function detectEnded(text: string, module?: ModuleId): boolean {
  return ENDED_RE.test(text) || (module === 'dog' && PET_ENDED_RE.test(text));
}

export interface NewPost {
  id: string;
  username: string | null;
  text: string;
  permalink: string | null;
  posted_at: number;
  keyword: string | null;
  /** night：市民之夜直播派對的店家觀看點（2026-11-29 放到台派雷達，night.ts importNightShops） */
  /** plan：景點雷達自己排的規劃公開了（2026-12-23，plans.ts） */
  /** list：台派店家名單（2026-12-01 管理者整理、地址網路查的，storeList.ts importListStores） */
  source: 'threads' | 'manual' | 'news' | 'official' | 'link' | 'youtube' | 'spot' | 'accupass' | 'opentix' | 'peatix' | 'luma' | 'kktix' | 'night' | 'shop' | 'profile' | 'list' | 'copy' | 'plan';
  /** 哪個模組，沒給就是洋流 */
  module?: ModuleId;
}

/** 寫入貼文，回傳是否為新貼文 */
export async function storePost(env: Env, p: NewPost, now = nowSec()): Promise<boolean> {
  const r = await env.DB.prepare(
    'INSERT OR IGNORE INTO posts (id, username, text, permalink, posted_at, keyword, source, fetched_at, module) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(p.id, p.username, p.text, p.permalink, p.posted_at, p.keyword, p.source, now, p.module ?? DEFAULT_MODULE)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function getPost(env: Env, id: string): Promise<PostRow | null> {
  return env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first<PostRow>();
}

export interface ProcessResult {
  /** 這則貼文建立的事件（一則貼文可以有多個地點或時段） */
  events: EventRow[];
  /** 每一筆的處理結果，例如 active、upcoming、no_place、duplicate_of_3 */
  reasons: string[];
}

/** 建立的事件裡有幾個找得到位置 */
export const locatedCount = (r: ProcessResult): number => r.events.filter((e) => e.status !== 'unlocated').length;

/** 台灣時間當天 00:00 的 unix 秒 */
export function taipeiDayStart(unix: number): number {
  return Math.floor((unix + TAIPEI_OFFSET_SEC) / DAY_SEC) * DAY_SEC - TAIPEI_OFFSET_SEC;
}

export interface Session {
  start: number;
  end: number;
  allDay: boolean;
  /** 每天幾點結束沒寫，end 是預設的 */
  endOpen: boolean;
  /** 最後一天沒寫，天數是預設的 */
  untilOpen: boolean;
}

/**
 * 固定據點展開成每天一個時段：從 start_at 那天到 until（沒寫就先排 SPOT_AHEAD_DAYS 天，之後每天往後補），
 * 每天用第一天的開放時段；沒寫幾點（00:00 開始、沒有結束）就是整天。
 */
export function spotSessions(ex: Pick<ExtractedEvent, 'start_at' | 'end_at' | 'until' | 'weekdays'>, postedAt: number, now: number): Session[] {
  const start = parseIsoToUnix(ex.start_at) ?? taipeiDayStart(postedAt);
  const end = parseIsoToUnix(ex.end_at);
  const firstDay = taipeiDayStart(start);
  const open = start - firstDay;
  const allDay = open === 0 && end === null;
  // 沒寫幾點結束（「每日上午 11:00 起」）：開到當天結束，不猜幾點收（畫面寫「11:00 開始」）
  let close = allDay || end === null ? DAY_SEC : end - taipeiDayStart(end);
  if (close <= open) close = Math.min(DAY_SEC, open + DEFAULT_DURATION_SEC);

  // 最後一天：until，其次是模型把多天合成一段時 end_at 的那天，都沒有就預設天數
  // 固定據點是連續多天：最後一天不晚於第一天（模型把「10/16 起」寫成 until 10/16）就當作沒寫
  const untilRaw = ex.until ? parseIsoToUnix(`${ex.until}T00:00:00+08:00`) : null;
  const untilAt = untilRaw !== null && untilRaw > firstDay ? untilRaw : null;
  const multiDayEnd = end !== null && taipeiDayStart(end) > firstDay;
  const untilOpen = untilAt === null && !multiDayEnd;
  // 沒寫最後一天：先排 SPOT_AHEAD_DAYS 天（畫面寫「發完為止」），之後每天由 extendOpenSpots 往後補
  let lastDay = untilAt ?? (multiDayEnd ? taipeiDayStart(end) : spotHorizon(now, postedAt));
  if (!untilOpen) lastDay = Math.min(lastDay, firstDay + (SPOT_AHEAD_DAYS - 1) * DAY_SEC);
  lastDay = Math.min(lastDay, taipeiDayStart(now + MAX_FUTURE_SEC));

  const out: Session[] = [];
  // 每週幾才開：其他天跳過（taipeiDay 換成星期：1 = 週一 … 7 = 週日）
  const weekdays = ex.weekdays && ex.weekdays.length > 0 ? new Set(ex.weekdays) : null;
  for (let day = firstDay; day <= lastDay; day += DAY_SEC) {
    if (weekdays && !weekdays.has(((new Date((day + TAIPEI_OFFSET_SEC) * 1000).getUTCDay() + 6) % 7) + 1)) continue;
    const s = { start: day + open, end: day + close, allDay, endOpen: !allDay && end === null, untilOpen };
    if (s.end > now) out.push(s);
  }
  return out;
}

/** 沒寫最後一天的據點排到哪一天：今天起 SPOT_AHEAD_DAYS 天，但不超過發文後 SPOT_MAX_DAYS 天 */
function spotHorizon(now: number, postedAt: number): number {
  return Math.min(taipeiDayStart(now) + (SPOT_AHEAD_DAYS - 1) * DAY_SEC, taipeiDayStart(postedAt) + (SPOT_MAX_DAYS - 1) * DAY_SEC);
}

/**
 * 沒寫最後一天的固定據點（發完為止）每天往後補時段，一直排到 SPOT_AHEAD_DAYS 天後，不預設最後一天。
 * 同一則貼文、同一個地點、每天同一個時間算一串；這串最後一個時段已經結束（貼文刪了、作者說發完、管理者下架）就不補。
 * 回傳補了幾個時段。
 */
export async function extendOpenSpots(env: Env, now: number): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.post_id, e.place_text, e.start_at, e.end_at, e.status, e.weekdays, p.posted_at
       FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.spot = 1 AND e.until_open = 1 AND e.end_at > ?`,
  )
    .bind(now - DAY_SEC)
    .all<{ id: number; post_id: string; place_text: string; start_at: number; end_at: number; status: string; weekdays: string | null; posted_at: number }>();
  // 每一串：最後一個時段排到哪天（包括公休、被回報發完而結束的），和用來複製的還沒結束的時段
  const series = new Map<string, { lastStart: number; tpl: (typeof results)[number] | null }>();
  for (const r of results) {
    const k = `${r.post_id}|${r.place_text}|${(r.start_at + TAIPEI_OFFSET_SEC) % DAY_SEC}`;
    const cur = series.get(k) ?? { lastStart: 0, tpl: null };
    cur.lastStart = Math.max(cur.lastStart, r.start_at);
    if ((r.status === 'upcoming' || r.status === 'active') && (!cur.tpl || r.start_at > cur.tpl.start_at)) cur.tpl = r;
    series.set(k, cur);
  }
  const inserts = [];
  for (const { lastStart, tpl } of series.values()) {
    if (!tpl) continue;
    const horizon = spotHorizon(now, tpl.posted_at);
    const weekdays = tpl.weekdays ? new Set(tpl.weekdays.split(',').map(Number)) : null;
    const open = tpl.start_at - taipeiDayStart(tpl.start_at);
    for (let day = taipeiDayStart(lastStart) + DAY_SEC; day <= horizon; day += DAY_SEC) {
      if (weekdays && !weekdays.has(((new Date((day + TAIPEI_OFFSET_SEC) * 1000).getUTCDay() + 6) % 7) + 1)) continue;
      const start = day + open;
      inserts.push(
        env.DB.prepare(
          `INSERT INTO events (post_id, kind, title, item, start_at, end_at, place_text, place_query, lat, lng, status, confidence, all_day, spot, approx_area, end_open, until_open, weekdays, tz, title_manual, created_at, updated_at)
           SELECT post_id, kind, title, item, ?, ?, place_text, place_query, lat, lng, 'upcoming', confidence, all_day, spot, approx_area, end_open, until_open, weekdays, tz, title_manual, ?, ? FROM events WHERE id = ?`,
        ).bind(start, start + (tpl.end_at - tpl.start_at), now, now, tpl.id),
      );
    }
  }
  for (let i = 0; i < inserts.length; i += 50) await env.DB.batch(inserts.slice(i, i + 50));
  return inserts.length;
}

/** 門牌查詢（含很慢的 Overpass）一則貼文最多花這麼久，超過就只用 Photon，免得回報的人等太久 */
export const ADDRESS_BUDGET_MS = 25_000;

/** 寫了「市」「縣」的縣市名 */
const CITY_WORD_RE = /(?:台|臺)?(?:北|新北|桃園|中|南|高雄|基隆|新竹|嘉義)市|(?:新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東|澎湖|金門|連江)縣/;

/** 有寫門牌的地點：門牌加上縣市（地點欄沒寫縣市時，從另一欄補）；縣市不確定就不查，免得查到別縣市同名的路 */
export function addressOf(placeQuery: string, placeText: string | null): { address: TwAddress; text: string; area: string | null; city?: string } | null {
  const sources = [placeQuery, placeText ?? ''];
  const parsed = sources.map((s) => parseTwAddress(s));
  // 縣市：門牌自己帶的優先，其次是另一欄的「台南市」「新北市」（不寫市、縣的不算，新竹、嘉義分不出來）
  const cityWord = sources.map((s) => CITY_WORD_RE.exec(s)?.[0]).find(Boolean);
  // 有縣市的優先，其次有區的（「新市國小活動中心 淡水區…」空白拿掉後「心淡水區」認不出區，另一欄「中心-淡水區」認得出來）
  const a = parsed.find((x) => x?.city) ?? parsed.find((x) => x?.district) ?? parsed.find(Boolean);
  if (!a) return null;
  const city = a.city ?? (cityWord ? cityWord.replace(/^台/, '臺').replace(/^(北|中|南)市$/, '臺$1市') : null);
  if (!city) return { address: a, text: '', area: null };
  return addressWithCity(a, city);
}

/**
 * 「永順街31巷口」：巷子是從大路的同一個號碼旁邊轉進去的，巷口就當成「永順街31號」查門牌；
 * 回傳當成門牌的文字（前面的縣市、區照原文）和那條巷子（門牌查不到時先退到巷子）
 */
export function laneMouth(s: string | null | undefined): { asAddress: string; lane: string } | null {
  const m = /^(.*?)([^\s\d區縣鄉鎮里村鄰巷弄號（）()「」、,，:：]{1,5}?(?:路|街|大道)(?:[東西南北]?[一二三四五六七八九十]段)?)\s*(\d+)\s*巷\s*口/.exec(s ?? '');
  return m ? { asAddress: `${m[1]}${m[2]}${m[3]}號`, lane: `${m[2]}${m[3]}巷` } : null;
}

/** 門牌加上縣市：查詢字串、約略位置用的區 */
export function addressWithCity(a: TwAddress, city: string): { address: TwAddress; text: string; area: string | null; city: string } {
  return { address: a, text: `${city}${a.district ?? ''}${a.street}${a.raw}號`, area: a.district ? `${city}${a.district}` : null, city };
}

/**
 * 定位一個地點。貼文有寫門牌就只用門牌查：查不到退到鄉鎮區中心當作約略位置，
 * 不拿店名或「XX服務處」去猜（會查到同名的別的機構，例如「佳里服務處」查到家扶中心的佳里服務處）。
 * 沒有門牌才照舊用地名查。
 * stores（2026-12-31 使用者說活動雷達查地址也可以參考台派雷達的地圖）：地點就是台派雷達上的店，先用那家店的位置；
 * 門牌、地名在地圖上查不到的，也看有沒有同一個門牌、地點裡有寫到的店家（knownStores.ts）
 */
export async function locatePlaceForEvent(
  env: Env,
  placeQuery: string,
  placeText: string | null,
  deadline: number,
  /** 國外的活動：國家代碼（ISO 兩碼），只在那個國家查；沒給的（店家、徵人、刊登沒有判讀國家）看地點是不是寫國外的地址 */
  country?: string | null,
  /** 參考台派雷達的店家：活動雷達才用（店家雷達的店自己查，才看得出是不是重複） */
  stores = false,
): Promise<Located> {
  const abroad = country ?? foreignAddress(placeText, placeQuery);
  if (abroad) {
    const hit = await geocodeWorld(env, placeQuery, placeText, abroad);
    return { point: hit?.point ?? null, approxArea: hit?.approxArea ?? null, country: abroad, region: hit?.region ?? null };
  }
  // 讀不到店家的照舊只查地圖
  const known = stores ? await knownStores(env).catch(() => []) : [];
  const atStore = (s: KnownStore): Located => ({ point: { lat: s.lat, lng: s.lng, displayName: s.title }, approxArea: null });
  // 沒有門牌但寫了「N巷口」：當成大路的 N 號查
  const lane = addressOf(placeQuery, placeText) ? null : (laneMouth(placeQuery) ?? laneMouth(placeText));
  let addr = lane ? addressOf(lane.asAddress, placeText) : addressOf(placeQuery, placeText);
  // 只寫了區沒寫縣市（「淡水區中山北路二段200號」）：全台只有一個同名區的，補上縣市再查
  if (addr && !addr.city && addr.address.district) {
    const city = await cityOfDistrict(env, addr.address.district).catch(() => null);
    if (city) addr = addressWithCity(addr.address, city);
  }
  if (addr) {
    let hit = addr.text ? await geocodeAddress(env, addr.text, undefined, { overpass: Date.now() < deadline }) : null;
    // 地點原文沒寫縣市（模型自己補的「新北市」「新竹縣」，或根本沒有）：門牌在那個縣市查不到時，全台只有一個縣市有這個門牌就改用那個縣市
    const guessed = !CITY_WORD_RE.test(placeText ?? '');
    if (!hit && guessed) {
      const city = await cityOfHouse(env, addr.address).catch(() => null);
      if (city && city !== addr.city) {
        addr = addressWithCity(addr.address, city);
        hit = await geocodeAddress(env, addr.text, undefined, { overpass: Date.now() < deadline });
      }
    }
    // 地圖上沒有這個門牌：台派雷達上有同一個門牌、或同一條路上同名的店家，用那家店的位置（巷口不算，那不是門牌）
    const store = hit || lane || known.length === 0 ? null : (storeAtAddress(known, addr.address, addr.city ?? null) ?? storeOnStreet(known, addr.address, placeQuery, placeText));
    if (store) return atStore(store);
    // 門牌查不到：先退到那條路（巷口的先退到那條巷子；同一個縣市、鄉鎮區），再退到鄉鎮區中心，都標成約略位置
    const street = lane ? `${addr.address.street}${lane.lane.replace(/^.*?(\d+巷)$/, '$1')}` : addr.address.street;
    let road = !hit && addr.city ? await geocodeStreet(env, addr.city, addr.address.district, street) : null;
    // 縣市是猜的、那個縣市又沒有這條路：全台只有一個縣市有這條路就改用那個縣市
    if (!hit && !road && guessed) {
      const city = await cityOfRoad(env, addr.address.street).catch(() => null);
      if (city && city !== addr.city) {
        addr = addressWithCity(addr.address, city);
        hit = await geocodeAddress(env, addr.text, undefined, { overpass: Date.now() < deadline });
        road = hit ? null : await geocodeStreet(env, city, addr.address.district, street);
      }
    }
    if (hit) return { point: { lat: hit.lat, lng: hit.lng, displayName: addr.text }, approxArea: null };
    if (road) return { point: road.point, approxArea: road.area };
    const area = addr.area ?? adminArea(placeQuery, placeText);
    const p = area ? await geocode(env, area) : null;
    return { point: p, approxArea: p ? area : null };
  }
  // 只寫了行政區（「中正萬華區」）不拿去查，不然會對到某個區的中心、看起來像精確地點
  const vague = isAreaOnly(placeQuery) && isAreaOnly(placeText ?? placeQuery);
  const named = vague || known.length === 0 ? null : matchStore(known, placeQuery, placeText);
  if (named?.exact) return atStore(named.store);
  let point = vague ? null : await geocodeFirst(env, placeCandidates(placeQuery, placeText), placeCity(placeQuery, placeText));
  if (!point && named) return atStore(named.store);
  // 精確地點查不到時退到鄉鎮區中心，標成約略位置
  const area = point ? null : adminArea(placeQuery, placeText);
  if (area) point = await geocode(env, area);
  return { point, approxArea: area && point ? area : null };
}

/** 約略位置有多準：精確 2、退到路 1、退到鄉鎮區 0 */
export function approxRank(approxArea: string | null): number {
  if (!approxArea) return 2;
  return /(?:路|街|大道|段|巷|弄)$/.test(approxArea) ? 1 : 0;
}

/** 重查約略位置：每次排程最多查幾個地址、同一個地址隔多久再查 */
const RELOCATE_PER_RUN = 3;
const RELOCATE_EVERY_SEC = 3 * 3600;

/**
 * 有寫門牌卻只定位到路或鄉鎮區的事件（當時 Overpass 不通、OSM 沒有那個門牌）定時重查，
 * 查到更準的位置（門牌，或從鄉鎮區變成路）就把同一則貼文、同一個地點還沒結束的時段都改過去。
 * 寵物友善的走失協尋、送養（kind notice）故意只標到區（保護隱私，2026-12-03），不重查。
 * 門牌查不到會快取一天（geocodeAddress），所以 OSM 沒有的門牌一天只真的查一次。
 */
export async function relocateApprox(env: Env, now: number): Promise<{ checked: number; improved: number }> {
  const { results } = await env.DB.prepare(
    `SELECT post_id, place_query, place_text, MAX(approx_area) AS approx_area, (SELECT module FROM posts WHERE id = events.post_id) AS module FROM events
      WHERE status IN ('upcoming', 'active') AND approx_area IS NOT NULL AND lat IS NOT NULL AND kind != 'notice'
        AND (locate_checked_at IS NULL OR locate_checked_at < ?)
      GROUP BY post_id, place_query, place_text ORDER BY MIN(start_at) LIMIT 20`,
  )
    .bind(now - RELOCATE_EVERY_SEC)
    .all<{ post_id: string; place_query: string; place_text: string; approx_area: string; module: string | null }>();
  let checked = 0;
  let improved = 0;
  for (const r of results) {
    // 沒有門牌的重查也不會更準，一樣記下查過了，隔幾小時才會再挑到
    const hasAddress = !!addressOf(r.place_query, r.place_text)?.text || !!(laneMouth(r.place_query) ?? laneMouth(r.place_text));
    if (hasAddress && checked >= RELOCATE_PER_RUN) break;
    const same = "post_id = ? AND place_query IS ? AND place_text IS ? AND status IN ('upcoming', 'active')";
    if (hasAddress) {
      checked++;
      const loc = await locatePlaceForEvent(env, r.place_query, r.place_text, Date.now() + ADDRESS_BUDGET_MS, null, moduleOf(r.module) === 'current');
      if (loc.point && approxRank(loc.approxArea) > approxRank(r.approx_area)) {
        await env.DB.prepare(`UPDATE events SET lat = ?, lng = ?, approx_area = ?, updated_at = ? WHERE ${same}`)
          .bind(loc.point.lat, loc.point.lng, loc.approxArea, now, r.post_id, r.place_query, r.place_text)
          .run();
        improved++;
      }
    }
    await env.DB.prepare(`UPDATE events SET locate_checked_at = ? WHERE ${same}`).bind(now, r.post_id, r.place_query, r.place_text).run();
  }
  return { checked, improved };
}

/** 一筆準備寫進 events 的資料：使用者回報時先給他看，確認了才寫 */
export interface PlannedEvent {
  kind: EventKind;
  title: string;
  item: string | null;
  start_at: number;
  end_at: number;
  place_text: string;
  place_query: string;
  lat: number | null;
  lng: number | null;
  confidence: number;
  all_day: boolean;
  spot: boolean;
  approx_area: string | null;
  end_open: boolean;
  until_open: boolean;
  /** 固定據點每週幾開（1–7），每天則 null */
  weekdays?: number[] | null;
  /** 國外活動的當地時區（IANA）；台灣是 null */
  tz?: string | null;
  /** 國外活動判讀出來的國家（ISO 兩碼）：放上雷達時那個國家沒畫地圖就回報管理者（countries.ts）；台灣、不知道是 null */
  country?: string | null;
  /** 模組自己的欄位（JSON 字串） */
  extra?: string | null;
}

/**
 * 雷達上已經有同一個固定據點（同地點、還沒結束）時的處理：
 * replace 同一個帳號的新貼文，據點改成以新貼文為準；attach 別人的貼文，只附在據點的詳細資料。
 */
export interface SpotMerge {
  mode: 'replace' | 'attach';
  /** 雷達上那個據點的貼文、地點文字、其中一筆事件（點了跳過去） */
  postId: string;
  placeText: string;
  eventId: number;
  title: string;
}

/**
 * 洋流的活動沒放上雷達：哪一場（標題、地點）、為什麼，回報結果一場一場講清楚。
 * incomplete 缺內容、地點或開始時間；unlocated 地點查不到；already_over、too_far_in_future 時間不對；low_confidence 不確定是不是活動
 */
export interface FailedItem {
  title: string | null;
  place: string | null;
  /** 判讀出來的主題（「遊行」「講座」），修改資料時帶回表單 */
  topic?: string | null;
  /** 關鍵字（修改資料時帶回表單）；沒有就不記 */
  tags?: string[];
  reason: 'incomplete' | 'unlocated' | 'approximate' | 'already_over' | 'too_far_in_future' | 'low_confidence';
  missing?: ActivityPart[];
  /** reason = 'approximate'（車掃的站只定位到鄉鎮區、路）：定位到哪裡 */
  area?: string;
  /** reason = 'unlocated'（車掃的站）：跟另一站定位在同一點，可能查錯了 */
  sameAs?: string;
  /** 地點只寫了「本店」這類說法 */
  selfPlace?: string;
  /** 只寫了日期沒寫幾點：那天（00:00） */
  dateOnly?: number;
  startAt?: number;
  endAt?: number;
  /** 沒寫結束時間（發完為止） */
  endOpen?: boolean;
  tz?: string | null;
  /** 太久以後才開始的：這天之後再貼就收得到 */
  reportFrom?: number;
  /** 地圖上的位置（回報的人標的，或車掃的站的約略位置），修改資料時帶回表單 */
  lat?: number;
  lng?: number;
}

/** 車掃路線上的一站：確認放上雷達時寫進 routes（commitPlan） */
export interface RouteStopPlan {
  /** 哪一天的路線（YYYY-MM-DD，台北時間） */
  key: string;
  /** 整條路線的名稱 */
  title: string;
  seq: number;
  kind: 'start' | 'cheer' | 'end';
  /** 時間表上的站名 */
  name: string;
  /** 這一站的地點（地址），跟站名不一樣時才有 */
  place?: string;
  /** 這一站的事件標題（前端靠它對應到路線上的站） */
  stopTitle: string;
  /** 預計經過的時間 */
  at: number;
  /** 確切位置；只定位到鄉鎮區、查不到的是 null（不畫進路線） */
  lat: number | null;
  lng: number | null;
  /** 查地圖用的（有門牌的，沒有確切位置時排程會再查：relocateRouteStops） */
  query?: string;
}

/** 判讀出來的一筆：plan 是可以寫進雷達的資料；沒有 plan 時 reason 寫原因（no_place、duplicate_of_3…）。group 是貼文裡第幾個地點或時段 */
export interface PlanItem {
  group: number;
  plan: PlannedEvent | null;
  reason: string;
  /** 洋流的活動沒放上雷達的詳細原因 */
  fail?: FailedItem;
  merge?: SpotMerge;
  /** 地點是從這些帳號（「@luguocafe」）的名稱、簡介推的，回報的人要確認 */
  profileHint?: string;
  /** 車掃、掃街、車隊路線上的一站 */
  route?: RouteStopPlan;
  /** 管理者處理回報時手動改過這一筆的地點（重新判讀套回去的）：from 是判讀出來的地點文字（地點名稱也改了才有，車掃的站名照原本的） */
  manualPlace?: { from: string | null };
  /** 已經結束、太久以後才開始的：那一場的時間（回報結果直接講原因用）；國外的附當地時區 */
  start?: number;
  end?: number;
  tz?: string | null;
  /** 貼文沒寫地點的店家（no_place）：判讀出來的店名，比對雷達上有沒有同名的用（2026-12-16） */
  storeTitle?: string;
  /** 洋流以外的雷達：貼文沒寫地點或時間、排不了的那一筆讀到的資料（2026-12-17） */
  draft?: PlanDraft;
}

/**
 * 缺地點或時間的那一筆讀到的資料（2026-12-17 使用者說「判斷如果時間或地點沒有 就直接進入補充資料」）：
 * 補充資料的表單先填好讀到的，缺的空著；費用、薪資這些表單上沒有的，補完照這裡的放上雷達
 */
export interface PlanDraft {
  kind: EventKind;
  title: string;
  item: string | null;
  place: string;
  startAt: number | null;
  endAt: number | null;
  extra: Record<string, unknown>;
}
const draftOf = (ex: ExtractedEvent, extra: Record<string, unknown> | null | undefined = ex.extra): { draft: PlanDraft } => ({
  draft: {
    kind: ex.kind,
    title: ex.title,
    item: ex.item,
    place: ex.place_text ?? ex.place_query ?? '',
    startAt: parseIsoToUnix(ex.start_at),
    endAt: parseIsoToUnix(ex.end_at),
    extra: extra ?? {},
  },
});

/**
 * 同一場可能被多篇貼文找到：同類型、同地點（約 150 m 內）、開始時間差 30 分鐘內就視為重複。excludePost 的事件不算（要被取代的據點）。
 * scope 給了只比同一個雷達的（2026-12-03 寵物友善也收活動：活動雷達上已經有的寵物市集，寵物友善照樣放）：
 * module 是那個雷達，postId 是照這則貼文的雷達（貼文已經寫進去了）
 */
async function findDuplicate(env: Env, kind: EventKind, start: number, lat: number, lng: number, excludePost?: string, scope?: { module: ModuleId } | { postId: string }): Promise<number | null> {
  const inModule = scope ? ` AND post_id IN (SELECT id FROM posts WHERE module = ${'module' in scope ? '?' : '(SELECT module FROM posts WHERE id = ?)'})` : '';
  const dup = await env.DB.prepare(
    `SELECT id FROM events WHERE status IN ('upcoming', 'active') AND kind = ?
       AND ABS(start_at - ?) <= ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND post_id != ?${inModule} LIMIT 1`,
  )
    .bind(kind, start, DUP_WINDOW_SEC, lat - DUP_DEG, lat + DUP_DEG, lng - DUP_DEG, lng + DUP_DEG, excludePost ?? '', ...(scope ? ['module' in scope ? scope.module : scope.postId] : []))
    .first<{ id: number }>();
  return dup?.id ?? null;
}

/** 雷達上同地點（約 150 m 內）、還沒結束的固定據點，不算這則貼文自己的 */
async function findSpotAt(env: Env, kind: EventKind, lat: number, lng: number, ownPostId: string): Promise<{ id: number; post_id: string; place_text: string; title: string; username: string | null } | null> {
  return env.DB.prepare(
    `SELECT e.id, e.post_id, e.place_text, e.title, p.username FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.spot = 1 AND e.status IN ('upcoming', 'active') AND e.kind = ? AND e.merged_into IS NULL
        AND e.lat BETWEEN ? AND ? AND e.lng BETWEEN ? AND ? AND e.post_id != ?
      ORDER BY e.start_at LIMIT 1`,
  )
    .bind(kind, lat - DUP_DEG, lat + DUP_DEG, lng - DUP_DEG, lng + DUP_DEG, ownPostId)
    .first();
}

/** 同一個帳號才取代（大小寫不分）；沒有帳號的一律只附上去 */
export function spotMergeMode(newUser: string | null | undefined, oldUser: string | null | undefined): 'replace' | 'attach' {
  return newUser && oldUser && newUser.toLowerCase() === oldUser.toLowerCase() ? 'replace' : 'attach';
}

async function planEvent(
  env: Env,
  ex: ExtractedEvent,
  now: number,
  deadline: number,
  session?: Session,
  located?: { point: GeoPoint | null; approxArea: string | null },
  excludePost?: string,
  openEndSec = DEFAULT_DURATION_SEC,
  /** 哪個雷達：查重複只比同一個雷達的 */
  module?: ModuleId,
): Promise<{ plan: PlannedEvent | null; reason: string; start?: number; end?: number; tz?: string | null; draft?: PlanDraft }> {
  if (ex.confidence < MIN_CONFIDENCE) return { plan: null, reason: 'low_confidence' };
  // 洋流的活動缺什麼另外記在 fail
  const draft = module && module !== 'current' ? draftOf(ex) : {};
  const start = session ? session.start : parseIsoToUnix(ex.start_at);
  if (start === null) return { plan: null, reason: 'no_start_time', ...draft };
  // 沒寫結束時間：從開始排 openEndSec（畫面寫「發完為止」，不寫幾點結束）
  let end = session ? session.end : (parseIsoToUnix(ex.end_at) ?? start + openEndSec);
  if (end <= start) end = start + openEndSec;
  const when = { start, end, tz: ex.country ? timeZoneOf(ex) : null };
  if (end <= now) return { plan: null, reason: 'already_over', ...when };
  if (start > now + MAX_FUTURE_SEC) return { plan: null, reason: 'too_far_in_future', ...when };

  const placeQuery = ex.place_query ?? ex.place_text;
  const placeText = ex.place_text ?? ex.place_query;
  if (!placeQuery || !placeText) return { plan: null, reason: 'no_place', ...draft };

  const { point, approxArea } = located ?? (await locatePlaceForEvent(env, placeQuery, ex.place_text, deadline, ex.country, module === 'current'));
  if (point && !approxArea) {
    const dup = await findDuplicate(env, ex.kind, start, point.lat, point.lng, excludePost, module ? { module } : undefined);
    if (dup !== null) return { plan: null, reason: `duplicate_of_${dup}` };
  }
  return {
    plan: {
      kind: ex.kind,
      title: ex.title,
      item: ex.item,
      start_at: start,
      end_at: end,
      place_text: placeText,
      place_query: placeQuery,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
      confidence: ex.confidence,
      all_day: !!session?.allDay,
      spot: !!session,
      approx_area: approxArea,
      end_open: session ? session.endOpen : !parseIsoToUnix(ex.end_at),
      until_open: !!session?.untilOpen,
      weekdays: session ? (ex.weekdays ?? null) : null,
      tz: ex.country ? timeZoneOf(ex) : null,
      country: ex.country ?? null,
      // 模組自己的欄位（臨打的費用、程度、缺幾位…）
      extra: ex.extra ? JSON.stringify(ex.extra) : null,
    },
    reason: 'planned',
  };
}

/** 把判讀好的一筆寫進 events；寫之前再看一次有沒有結束、有沒有別人先放上同一場 */
/** routeStop：車掃路線上的一站 */
export async function insertPlanned(env: Env, postId: string, p: PlannedEvent, now: number, routeStop = false): Promise<{ event: EventRow | null; reason: string }> {
  if (p.end_at <= now) return { event: null, reason: 'already_over' };
  if (p.lat !== null && p.lng !== null && !p.approx_area) {
    // 車掃的站只比別的貼文和同一站：同一則的各站時間常常一樣、又離不到 150 m（莒光路、西藏路），不然後面那站會被當成重複
    const dup = routeStop
      ? ((await findDuplicate(env, p.kind, p.start_at, p.lat, p.lng, postId, { postId })) ??
        (
          await env.DB.prepare("SELECT id FROM events WHERE post_id = ? AND title = ? AND status IN ('upcoming', 'active') AND ABS(start_at - ?) <= ? LIMIT 1")
            .bind(postId, p.title, p.start_at, DUP_WINDOW_SEC)
            .first<{ id: number }>()
        )?.id ??
        null)
      : p.kind === 'store'
        ? // 店家沒有時間：同一家店（附近、店名一樣）才算重複，同一棟樓的別家店不算。
          // 景點規劃的一站（extra.plan）不比：雷達上已經有這個景點，規劃照樣要有這一站
          isPlanStop(p.extra)
          ? null
          : await findSameStore(env, p.title, p.lat, p.lng, postId)
        : await findDuplicate(env, p.kind, p.start_at, p.lat, p.lng, undefined, { postId });
    if (dup !== null) return { event: null, reason: `duplicate_of_${dup}` };
  } else if (p.kind === 'store' && !isPlanStop(p.extra)) {
    // 沒有位置、只有約略位置的：台派雷達店名一樣就算重複（2026-12-16）
    const dup = await findSameTitleStore(env, p.title, postId);
    if (dup !== null) return { event: null, reason: `duplicate_of_${dup}` };
  }
  // 車掃後來才放上去的站（重查到位置、改了時間）：主題跟同一則已經放上去的站一樣
  if (routeStop && !p.extra) {
    const sib = await env.DB.prepare('SELECT extra FROM events WHERE post_id = ? AND extra IS NOT NULL LIMIT 1').bind(postId).first<{ extra: string }>();
    if (sib) p = { ...p, extra: sib.extra };
  }
  // 線上活動（2026-12-08）沒有位置，照樣放上去（清單的「線上」一段）
  const status: EventStatus = p.lat === null && !isOnline(p.extra) ? 'unlocated' : p.start_at <= now ? 'active' : 'upcoming';
  const event = await env.DB.prepare(
    `INSERT INTO events (post_id, kind, title, item, start_at, end_at, place_text, place_query, lat, lng, status, confidence, all_day, spot, approx_area, end_open, until_open, weekdays, tz, extra, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(
      postId,
      p.kind,
      p.title,
      p.item,
      p.start_at,
      p.end_at,
      p.place_text,
      p.place_query,
      p.lat,
      p.lng,
      status,
      p.confidence,
      p.all_day ? 1 : 0,
      p.spot ? 1 : 0,
      p.approx_area,
      p.end_open ? 1 : 0,
      p.until_open ? 1 : 0,
      p.weekdays?.length ? p.weekdays.join(',') : null,
      p.tz ?? null,
      p.extra ?? null,
      now,
      now,
    )
    .first<EventRow>();
  // 國外的活動在還沒畫地圖的國家：回報管理者（v1.793；記不起來、推不出去都不影響放上雷達）
  if (event && p.lat !== null) await noteCountry(env, p.country, event, now).catch((e) => console.warn('noteCountry', e instanceof Error ? e.message : String(e)));
  return { event, reason: status };
}

/** 對單一貼文跑 LLM 抽取、定位，列出每個地點或時段要建的事件（還沒寫進雷達）；early 是整則貼文就不行的原因 */
export async function planPost(env: Env, post: PostRow, now = nowSec()): Promise<PlanResult> {
  // 景點規劃的後續貼文：告訴 AI 是哪個規劃的後續，每一站接在規劃最後面編號
  const follow = moduleOf(post.module) === 'sights' && post.plan_of ? await planInfo(env, post.plan_of, post.id) : null;
  const first = await planPostWith(env, post, now, null, follow ? followHint(follow.title) : null);
  // 貼的是個人頁：店名判成帳號（@ 後面的英文）、帳號有取像店名的名稱時，改用名稱
  if (post.source === 'profile' && post.username) return { ...first, items: first.items.map((it) => useProfileName(it, [profileOfPostText(post.username!, post.text)])) };
  // 景點雷達不讀帳號簡介（發文的多半是去玩的網友，簡介跟景點無關；景點多半沒寫開放時間，讀了只是多判讀一次）；
  // 政黨雷達的市政問題也不讀（沒有營業時間，發文的是市民、民意代表，簡介跟問題無關）
  if (moduleOf(post.module) === 'sights' || moduleOf(post.module) === 'party') return follow ? { ...first, items: attachToPlan(first.items, follow) } : first;
  // 使用者貼連結回報的、找不到地點：看發文的店家帳號、標記的店家帳號的名稱和簡介，再判讀一次。
  // 店家貼文只寫「在櫃檯出示船員證」、沒寫地址時，模型常直接說不是活動，這種也試
  const noPlace = first.early ? first.early === 'not_event' || first.early === 'no_events' : lacksPlace(first.items);
  // 台派雷達（v1.768 使用者說台派店家也參考帳號的資訊頁面）、書店雷達：有店家沒寫營業時間也看，發文、標記的帳號都看，
  // 店家自己帳號的簡介寫了台派、營業時間、地址都可以用（判讀說明決定是不是店家自己的帳號）
  const store = isStoreModule(moduleOf(post.module));
  const noHours = store && !first.early && first.items.some((it) => it.plan && !storeHours(it.plan.extra));
  // 看不出是台派：店家自己帳號的簡介可能寫了
  const notTaipai = store && first.early === NOT_TAIPAI;
  // 貼文沒寫店名（v1.796 使用者說沒寫店名可以到簡介看）：店家自己帳號的名稱、簡介常寫了
  const noName = store && !first.early && first.items.some((it) => it.plan && parseExtra(it.plan.extra)?.no_name === true);
  // 店家自己帳號的貼文只寫「本店」、沒寫店名和地址：模型常給很低的信心（low_confidence），也到簡介看
  // （2026-12-09 使用者說 @namoh_haomi 的水晶貼貼文加不進台派雷達，簡介寫了店名、地址）
  const unsureStore = store && !first.early && located(first.items) === 0 && first.items.length > 0 && first.items.every((it) => !it.plan && it.reason === 'low_confidence');
  if (post.source !== 'link' || !(noPlace || noHours || notTaipai || noName || unsureStore)) return first;
  const accounts = profileCandidates(post.text, post.username, store ? 3 : 2, store);
  if (accounts.length === 0) return first;
  const profiles = (await Promise.all(accounts.map((u) => fetchThreadsProfile(u)))).filter((p): p is ThreadsProfile => !!p);
  const hint = profileHintText(profiles);
  if (!hint) return first;
  const second = await planPostWith(env, post, now, hint);
  if (!(store ? storePlanBetter(first, second) : profilePlanBetter(first.items, second.items))) return first;
  const from = profiles.filter((p) => p.name || p.bio).map((p) => `@${p.username}`).join('、');
  if (store) return { ...second, items: second.items.map((it) => useProfileName(fromProfile(it, from), profiles)) };
  return { ...second, items: second.items.map((it) => (it.plan && it.plan.lat !== null ? { ...it, profileHint: from } : it)) };
}

/** 店家有沒有營業時間 */
const storeHours = (extra: string | null | undefined): boolean => {
  const h = parseExtra(extra)?.hours;
  return typeof h === 'string' && h.trim() !== '';
};

/**
 * 店家的店名判成帳號（@ 後面的英文，例如「chillman.coffee」）、那個帳號有取像店名的名稱時，改用名稱
 * （2026-12-01 使用者說帳號的標題可以用就不要用帳號名稱；判讀說明也這樣寫了，這裡是判讀還是用了帳號時補的）
 */
function useProfileName(it: PlanItem, profiles: ThreadsProfile[]): PlanItem {
  if (!it.plan || it.plan.kind !== 'store') return it;
  const name = nameInsteadOfHandle(it.plan.title, profiles) ?? bioNameInsteadOfPlainName(it.plan.title, profiles);
  return name ? { ...it, plan: { ...it.plan, title: name } } : it;
}

/** 台派雷達：判讀說有資料是從帳號簡介讀的那一家，記下是哪些帳號（預覽請回報的人確認、詳細資料寫明） */
function fromProfile(it: PlanItem, from: string): PlanItem {
  const extra = it.plan ? parseExtra(it.plan.extra) : null;
  if (!it.plan || !extra || !Array.isArray(extra.from_profile) || extra.from_profile.length === 0) return it;
  return { ...it, profileHint: from, plan: { ...it.plan, extra: JSON.stringify({ ...extra, profile_from: from }) } };
}

const located = (items: PlanItem[]): number => items.filter((it) => it.plan && it.plan.lat !== null).length;
/** 有地點的筆數：放得上雷達的，或沒放上但地點有寫、也不是查不到的（例如只缺時間） */
const withPlace = (items: PlanItem[]): number => items.filter((it) => (it.plan ? it.plan.lat !== null : !!it.fail?.place && !noPlaceReason(it.reason))).length;
/**
 * 讀了帳號簡介的判讀比較好才用：放得上雷達的多；一樣多時，有地點的多
 * （簡介寫了地址、貼文只缺時間：回報的人在表單補上時間就好，不要退回「不是活動」）；
 * 店家（台派雷達）再一樣多時，有營業時間的多，再一樣多時有店名的多（v1.796）
 */
export function profilePlanBetter(first: PlanItem[], second: PlanItem[], stores = false): boolean {
  const withHours = (items: PlanItem[]): number => items.filter((it) => it.plan && it.plan.lat !== null && storeHours(it.plan.extra)).length;
  const withName = (items: PlanItem[]): number => items.filter((it) => it.plan && it.plan.lat !== null && parseExtra(it.plan.extra)?.no_name !== true).length;
  return (located(second) - located(first) || withPlace(second) - withPlace(first) || (stores ? withHours(second) - withHours(first) || withName(second) - withName(first) : 0)) > 0;
}
/**
 * 台派雷達：讀了帳號簡介看得出是台派、地點沒變少的比較好（看不出是台派要等管理者判斷）；
 * 讀了簡介反而看不出是台派的不用；其他照 profilePlanBetter（地點、營業時間多的）
 */
export function storePlanBetter(first: PlanResult, second: PlanResult): boolean {
  if (first.early === NOT_TAIPAI && second.early === null) return located(second.items) >= located(first.items) && second.items.length > 0;
  if (first.early === null && second.early === NOT_TAIPAI) return false;
  return profilePlanBetter(first.items, second.items, true);
}

/** 這一筆沒有地點：沒寫、或查不到（洋流的活動缺地點記成 incomplete:place…、查不到記成 unlocated） */
const noPlaceReason = (reason: string): boolean => reason === 'no_place' || reason === 'unlocated' || /^incomplete:(?:.*,)?place\b/.test(reason);
/** 判讀得出來，但地點都找不到（沒寫地點、或查不到） */
const lacksPlace = (items: PlanItem[]): boolean =>
  items.length > 0 && located(items) === 0 && items.some((it) => (it.plan ? it.plan.lat === null : noPlaceReason(it.reason)));

/** 一則貼文的判讀結果：early 是整則就不行的原因；note 是模型說不是活動的理由 */
export interface PlanResult {
  items: PlanItem[];
  early: string | null;
  note?: string | null;
  /** 台派雷達：判成台派的依據（台派用詞），放上雷達後記成候選 */
  taipaiWord?: string;
  /** 台派雷達看不出是台派：AI 抓的可能是台派的說法，送給管理者判斷時列出來 */
  taipaiHints?: string[];
}

/** 每個模組用哪一套判讀（洋流改版後只判斷活動） */
export function moduleSpec(module: ModuleId): ExtractSpec {
  return module === 'dog' ? PET_SPEC : module === 'work' ? WORK_SPEC : module === 'badminton' ? SESSION_SPEC : module === 'food' ? FOOD_SPEC : module === 'taipai' ? TAIPAI_SPEC : module === 'books' ? BOOKS_SPEC : module === 'sights' ? SIGHTS_SPEC : module === 'party' ? PARTY_SPEC : ACTIVITY_SPEC;
}

/**
 * 這則回報收的是店家：台派雷達、書店雷達的貼文，和貼 Threads 個人頁的（2026-11-30 起台派、書店、美食品味收；
 * 美食品味的個人頁跟手動新增的店家一樣是店家，出攤、推薦、揪團的貼文照舊）
 */
export const isStorePost = (post: { module?: string | null; source: string }): boolean => isStoreModule(moduleOf(post.module)) || post.source === 'profile';

async function planPostWith(env: Env, post: PostRow, now: number, profileHint: string | null, planHint: string | null = null): Promise<PlanResult> {
  const base = post.supplement ? `${post.text}\n\n【回報的人補充】${post.supplement}` : post.text;
  const text = `${profileHint ? `${base}\n\n【帳號簡介】${profileHint}` : base}${planHint ? `\n\n${planHint}` : ''}`;
  const module = moduleOf(post.module);
  // 美食品味貼的是個人頁：判斷是不是吃的店家（FOOD_SHOP_SPEC），不是出攤、推薦、揪團；寵物友善（2026-12-09）只判斷店家
  const foodShop = module === 'food' && post.source === 'profile';
  const petShop = module === 'dog' && post.source === 'profile';
  // 使用者貼連結回報的，主要模型說不是活動時再問備用模型（只多等一下，量不大）
  // 洋流改版後只判斷活動（不再分發放、固定據點）；台派雷達照管理者決定的台派用詞
  const spec = module === 'taipai' ? taipaiSpec(await taipaiWordLists(env)) : foodShop ? FOOD_SHOP_SPEC : petShop ? PET_PROFILE_SPEC : moduleSpec(module);
  const { extraction, raw, garbled } = await extractFromPost(env, text, post.posted_at, now, { secondOpinion: post.source === 'link' || post.source === 'youtube' || post.source === 'profile', spec });
  await env.DB.prepare('UPDATE posts SET processed_at = ?, extraction = ? WHERE id = ?').bind(now, raw, post.id).run();

  if (garbled) return { items: [], early: 'garbled' };
  if (!extraction) return { items: [], early: 'extraction_failed' };
  if (!extraction.is_event) return { items: [], early: 'not_event', note: extraction.reason ?? null };
  if (extraction.events.length === 0) return { items: [], early: 'no_events' };
  // 關鍵字（標籤）：貼文、補充寫到的常見詞（每個雷達自己的 MODULE_TAGS，加上管理者採用的手動加的關鍵字 learnedTags.ts）、AI 抽的、hashtag，
  // 每一場都記一份（events.extra.tags）
  // 台派雷達只放店家的特色（2026-12-01 使用者說的）：貼文的 hashtag 不直接收（多半是表態的；店家特色 AI 會從裡面挑），台派用詞、判成台派的依據拿掉
  const common = [...MODULE_TAGS[module], ...(await adoptedTags(env, module))];
  let tags = postTags(extraction.tags, base, common, module !== 'taipai');
  if (module === 'taipai') {
    const words = [...(await allTaipaiWords(env)), ...(extraction.taipai_word ? [extraction.taipai_word] : []), ...(extraction.taipai_hints ?? [])];
    tags = storeFeatureTags(tags, words, common);
  }
  if (tags.length > 0) for (const e of extraction.events) e.extra = { ...(e.extra ?? {}), tags };
  // 寵物友善（2026-12-03 使用者說狗狗陪伴改成寵物友善）：店家、活動、照顧寵物、走失協尋送養各照各的排
  if (module === 'dog') return { items: await planPets(env, post, extraction.events, text, now, profileHint), early: null };
  if (module === 'work') return { items: await planJobs(env, post, extraction.events, now, JOB_DAYS.work), early: null };
  // 台派雷達、書店雷達的店家（美食品味的個人頁也是）不是單次的：放上雷達後一直顯示。沒給帳號簡介時，判讀說「從簡介讀的」不算
  if (isStoreModule(module) || foodShop) {
    if (!profileHint) for (const e of extraction.events) delete e.extra?.from_profile;
    // 回報的人、管理者改過的位置、類型、關鍵字（manual_fixes）：重新判讀照樣用
    const fixes = await manualFixesOf(env, post.id);
    const located = extraction.events.map((ex, i) => {
      const fix = applyManualFixes(ex, fixes, module);
      // 沒寫地點的市政問題（2026-12-22 使用者說的）：放在台北市政府大樓裡面；拖過位置的照拖的
      if (module === 'party' && !(ex.place_query ?? ex.place_text)) {
        ex.place_text = NO_PLACE_TEXT;
        ex.extra = { ...(ex.extra ?? {}), no_place: true };
        return { point: fix.point ?? cityHallSpot(`${post.id}#${i}`), approxArea: null };
      }
      if (fix.point) return { point: fix.point, approxArea: null };
      // 台派雷達：只寫「本店」的當成沒寫地點（2026-12-23）
      if (module === 'taipai') dropSelfStorePlace(ex);
      return undefined;
    });
    const items = await planStores(env, extraction.events, now, 0, located);
    // 是店家但看不出是台派：店家資料照樣排好、定位，回報的人可以送給管理者判斷
    if (extraction.not_taipai) return { items, early: NOT_TAIPAI, note: extraction.reason ?? null, ...(extraction.taipai_hints?.length ? { taipaiHints: extraction.taipai_hints } : {}) };
    return { items, early: null, ...(extraction.taipai_word ? { taipaiWord: extraction.taipai_word } : {}) };
  }
  if (module === 'current') {
    return { items: await planActivities(env, post, extraction.events, text, now, extraction.route_title ?? null), early: null };
  }
  return { items: await planOneOffs(env, post, extraction.events, text, now, 0, module), early: null };
}

/**
 * 單次的場次、刊登（羽球臨打、美食品味，寵物友善的寵物活動）：每週固定的、沒約時間的刊登不收（long_term），
 * 約好時間的刊登照 planPostings，其他一場一場照 planEvent。groupFrom 是 PlanItem 的 group 從幾號開始編
 * （寵物友善同一則還有店家、照顧寵物、協尋送養，各用各的號碼，預覽才不會合在一起）
 */
async function planOneOffs(env: Env, post: PostRow, events: ExtractedEvent[], text: string, now: number, groupFrom: number, module: ModuleId): Promise<PlanItem[]> {
  let list = events;
  // 模型常把付款的 Line Pay 當成用 LINE 聯絡：貼文只有 Line Pay 的不算
  if (!/(?:line|賴)(?!\s*pay)/i.test(text)) for (const e of list) if (e.extra?.contact === 'line') e.extra.contact = null;
  // 其他雷達也只收單次的（v1.617 使用者說「其他雷達一樣只接受單次活動，不接受長期的放在雷達上」）：
  // 每週固定場、固定攤位（spot），和沒約時間的刊登（找臨打、網友推薦的店、沒約時間的揪團）都不放上雷達
  // 寫了這次是哪一天的「每週固定」：當成那一天的單場（v1.845）
  datedSpotsToSingle(list, text);
  const longTerm = (e: ExtractedEvent): boolean => e.spot || (POSTING_DAYS[String(e.extra?.role)] !== undefined && !e.start_at);
  const longItems: PlanItem[] = list
    .filter(longTerm)
    // 沒約時間的（不是每週固定的）：缺的是哪一天，讀到的留給補充資料的表單
    .map((e, i) => ({ group: LONG_TERM_GROUP + i, plan: null, reason: 'long_term', ...(e.spot ? {} : draftOf(e)) }));
  list = list.filter((e) => !longTerm(e));
  // 刊登（約好時間的找臨打、揪團吃飯）不是場次：從發文起顯示到約的時段結束；招臨打、出攤照場次排
  const postings = list.filter((e) => POSTING_DAYS[String(e.extra?.role)] !== undefined);
  if (postings.length > 0) list = list.filter((e) => POSTING_DAYS[String(e.extra?.role)] === undefined);

  const items: PlanItem[] = [...longItems];
  if (postings.length > 0) items.push(...(await planPostings(env, post, postings, now, groupFrom + list.length)));
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  // 「13:00｜10 個、15:00｜10 個」被合成一段的，拆回每個時間點各一筆
  list = splitDropTimes(list, text);
  // 「平日 0930-2030 假日 1000-1800」只給一筆的，拆成平日、假日兩筆
  list = list.flatMap((ex) => splitWeekdayWeekend(ex, spotScope(text, ex, list) ?? ''));
  for (const [i, ex] of list.entries()) {
    const group = groupFrom + i;
    // 國外的活動：時間換成當地時區的時間點、地點在那個國家查；固定據點的每天時段是照台灣時間排的，國外的先當單次
    if (ex.country) {
      localizeTimes(ex);
      ex.spot = false;
      dropBroughtItem(ex, text);
      items.push({ group, ...(await planEvent(env, ex, now, deadline, undefined, undefined, undefined, undefined, module)) });
      continue;
    }
    // 貼文沒寫哪天、補充寫了：用補充的日期（模型有時會忽略補充）
    applySupplementDate(ex, post.supplement, post.text, post.posted_at);
    // 跨好幾天、每天固定時段的（市集、展覽）：模型常讀成連續好幾天，改成每天一個時段
    splitMultiDay(ex, text);
    // 「帶自己的飄帶來幫你編」不是發放
    dropBroughtItem(ex, text);
    // 只寫「本店」沒寫店名：當成沒寫地點，讓回報的人補充
    dropSelfPlace(ex);
    if (!ex.spot) {
      // 「今天14:45前我都在」：從現在開始，不用模型猜的開始時間
      startNowForDeadline(ex, text, now);
      items.push({ group, ...(await planEvent(env, ex, now, deadline, undefined, undefined, undefined, undefined, module)) });
      continue;
    }
    // 模型自己編的每週幾不算；貼文寫的「每週二、四」「週一公休」「上班日」照貼文（模型常漏掉或算錯）。
    // 只看這個地點的那一段，免得套到別的地點；平日、假日分兩筆的照模型
    ex.weekdays = weekdaysInText(ex.weekdays, text);
    const scope = spotScope(text, ex, list);
    const open = scope ? openWeekdaysFromText(scope) : undefined;
    // 時段自己寫了星期幾（「平日晚上 18:30–21:00」）：照那個時段的
    const own = scope ? slotWeekdays(scope, ex.start_at) : undefined;
    if (own) ex.weekdays = own;
    else if (open !== undefined && !(ex.weekdays && /平日|假日|週末|周末/.test(scope ?? ''))) ex.weekdays = open;
    if (ex.weekdays && scope) {
      // 再扣掉公休日（「週一、二公休 平日12-21 假日11-20」的平日是週三到五）
      const closed = closedWeekdays(scope) ?? [];
      const left = ex.weekdays.filter((d) => !closed.includes(d));
      if (left.length > 0) ex.weekdays = left;
    }
    // 時段照貼文校正：開始時間是貼文某段的開始就用那段的結束；貼文沒寫的開始時間換成貼文寫的；
    // 還是沒結束就找「下午7點30結束」
    const slots = list.filter((e) => e.spot && (e.place_query ?? e.place_text) === (ex.place_query ?? ex.place_text)).length;
    spotHoursFromText(ex, scope ?? text, { endPhrase: !!scope, single: !!scope && slots === 1 });
    // 最後一天要是貼文（或補充）寫的，模型自己猜的不算
    ex.until = untilInText(ex.until, text);
    const sessions = spotSessions(ex, post.posted_at, now);
    if (sessions.length === 0) items.push({ group, plan: null, reason: 'already_over' });
    // 每天一個時段，地點都一樣：只定位一次
    const placeQuery = ex.place_query ?? ex.place_text;
    const located = sessions.length > 0 && placeQuery ? await locatePlaceForEvent(env, placeQuery, ex.place_text ?? ex.place_query, deadline, null, module === 'current') : undefined;
    // 雷達上已經有這個據點：同一個帳號的新貼文取代它，別人的貼文附上去；舊據點的時段不算重複
    const old = located?.point && !located.approxArea ? await findSpotAt(env, ex.kind, located.point.lat, located.point.lng, post.id) : null;
    const merge: SpotMerge | undefined = old
      ? { mode: spotMergeMode(post.username, old.username), postId: old.post_id, placeText: old.place_text, eventId: old.id, title: old.title }
      : undefined;
    for (const session of sessions) items.push({ group, ...(await planEvent(env, ex, now, deadline, session, located, old?.post_id, undefined, module)), ...(merge ? { merge } : {}) });
  }
  return items;
}

/**
 * 洋流（改版後）：只收活動，每一場都要判讀出活動內容、地點、哪天幾點開始才算成功。
 * 沒寫幾點結束的也收（畫面只寫幾點開始，不寫「發完為止」：活動不一定是發東西），雷達上從開始排 OPEN_END_SEC。
 * 缺的記成 incomplete:place,start（照 內容、地點、開始 的順序，回報的人可以補充再判讀），
 * 寫了地點、地圖上查不到記成 unlocated。不再推算固定據點。
 */
async function planActivities(env: Env, post: PostRow, extracted: ExtractedEvent[], text: string, now: number, routeTitle: string | null): Promise<PlanItem[]> {
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  const items: PlanItem[] = [];
  // 管理者處理回報時手動改過的地點、時間（重新判讀不能蓋掉）
  const fixes = await manualFixesOf(env, post.id);
  // 車掃的站：照貼文一行一站的清單補上模型漏掉的、改正套錯的地名；連續幾天、每天同一個時段的拆成每天一場（v1.567）
  // 線上活動（2026-12-08）：一段開放、截止的時間（預購、連署），不拆成每天
  const daily = reconcileRouteStops(extracted, text).flatMap((ex) => (isOnline(ex.extra) ? [ex] : splitDailyActivity(ex, text)));
  for (const ex of daily) {
    // 國外的：時間換成當地時區的時間點；台灣的貼文沒寫哪天、補充寫了，用補充的日期（模型有時會忽略補充）
    if (ex.country) localizeTimes(ex);
    else {
      applySupplementDate(ex, post.supplement, post.text, post.posted_at);
      // 「今天14:45前我都在」：從現在到 14:45（不然 14:45 會被當成開始、再往後排）
      startNowForDeadline(ex, text, now);
    }
  }
  // 整則都沒寫幾點開始：從發文的時間開始
  startAtPostTime(daily, text, post.posted_at);
  // 每週固定幾天開、每天同一個時段、沒寫到哪天為止的（「週一至週五 13:00 - 20:00」）：拆成接下來一週有開的每一天（v1.748）。
  // 星期幾、時段要貼文或回報的人補充寫的，帳號簡介的營業時間不算
  const offline = daily.filter((ex) => !isOnline(ex.extra));
  const events = [...splitWeeklyOpenDays(offline, post.supplement ? `${post.text}\n${post.supplement}` : post.text, post.posted_at), ...daily.filter((ex) => isOnline(ex.extra))];
  for (const [group, ex] of events.entries()) {
    // 只寫「本店」沒寫店名：當成沒寫地點（記下原本寫的，回報結果講「只寫了本店」）
    const rawPlace = ex.place_text ?? ex.place_query;
    const selfPlace = dropSelfPlace(ex) ? rawPlace : null;
    // 手動改過的：地點用管理者標的位置（不再查地圖）、時間用管理者給的
    const fix = applyManualFixes(ex, fixes);
    const manual: Pick<PlanItem, 'manualPlace'> = fix.point ? { manualPlace: { from: fix.placeFrom } } : {};
    const missing = missingActivityParts(ex);
    const start = parseIsoToUnix(ex.start_at);
    const end = parseIsoToUnix(ex.end_at);
    const tz = ex.country ? timeZoneOf(ex) : null;
    // 只寫日期沒寫幾點：模型常填 00:00，當成沒寫開始時間（管理者改的時間照用）
    const dateOnly = start !== null && !fix.timeFixed && guessedMidnight(start, tz, text);
    if (dateOnly) missing.push('start');
    // 跨過午夜、模型把結束寫成同一天（22:00–02:00）：結束是隔天；差更多的是讀錯，當成沒寫結束
    if (start !== null && end !== null && end <= start) ex.end_at = end + DAY_SEC > start ? new Date((end + DAY_SEC) * 1000).toISOString() : null;
    const exTags = tagsOf(ex.extra);
    const which = { title: ex.title.trim() || null, place: ex.place_text ?? ex.place_query ?? selfPlace ?? null, topic: topicOf(ex.extra), ...(exTags.length > 0 ? { tags: exTags } : {}) };
    if (missing.length > 0) {
      // 讀得到的時間也帶著，回報的人修改資料時不用重填
      const fixedEnd = parseIsoToUnix(ex.end_at);
      const when = start !== null && !dateOnly ? { startAt: start, ...(fixedEnd !== null ? { endAt: fixedEnd } : {}), endOpen: fixedEnd === null, tz } : {};
      const fail: FailedItem = { ...which, reason: 'incomplete', missing, ...(selfPlace ? { selfPlace } : {}), ...(dateOnly && start !== null ? { dateOnly: start, tz } : {}), ...when };
      items.push({ group, plan: null, reason: `incomplete:${missing.join(',')}`, fail });
      continue;
    }
    // 線上活動：不查地圖（沒有位置，畫在清單的「線上」一段）
    const online = isOnline(ex.extra) && !fix.point;
    const r = await planEvent(env, ex, now, deadline, undefined, fix.point ? { point: fix.point, approxArea: null } : online ? { point: null, approxArea: null } : undefined, undefined, OPEN_END_SEC, 'current');
    if (r.plan && r.plan.lat === null && !online) {
      items.push({ group, plan: null, reason: 'unlocated', fail: { ...which, reason: 'unlocated', ...planWhen(r.plan) } });
      continue;
    }
    const fail = r.plan ? undefined : failOf(r, which, ex.end_at === null);
    items.push({ group, ...r, ...(fail ? { fail } : {}), ...manual });
  }
  return markRoutes(items, text, routeTitle, now);
}

/**
 * 沒寫幾點開始的就從發文的時間開始（沒寫結束照樣排兩小時）。只在整則貼文的每一場都沒寫幾點開始時套用
 * （只寫日期的算沒寫幾點，但只有發文當天的日期才套用，寫了以後哪天的還是要回報的人補時間）；
 * 有的場寫了時間、有的沒寫的不猜；車掃、掃街、車隊（每一站要有預計經過的時間）不套用；
 * 寫了結束、發文時已經結束的不套用（照樣說缺開始時間）。回傳套用了幾場
 */
export function startAtPostTime(events: ExtractedEvent[], text: string, postedAt: number): number {
  if (ROUTE_RE.test(text) || events.length === 0) return 0;
  const info = events.map((ex) => {
    const start = parseIsoToUnix(ex.start_at);
    const tz = ex.country ? timeZoneOf(ex) : null;
    return { start, tz, dateOnly: start !== null && guessedMidnight(start, tz, text) };
  });
  if (info.some((x) => x.start !== null && !x.dateOnly)) return 0;
  let n = 0;
  events.forEach((ex, i) => {
    const { start, tz, dateOnly } = info[i];
    if (dateOnly && start !== null && localDate(start, tz) !== localDate(postedAt, tz)) return;
    const end = parseIsoToUnix(ex.end_at);
    if (end !== null && end <= postedAt) return;
    ex.start_at = new Date(postedAt * 1000).toISOString();
    n++;
  });
  return n;
}

/** 這個時間點在當地（台灣，或國外活動的時區）是哪一天「2026-10-31」 */
function localDate(unix: number, tz: string | null): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz ?? 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(unix * 1000));
}

/** 地點查不到的那一場的時間（回報的人修改資料時不用重填） */
const planWhen = (p: PlannedEvent): Pick<FailedItem, 'startAt' | 'endAt' | 'endOpen' | 'tz'> => ({ startAt: p.start_at, endAt: p.end_at, endOpen: p.end_open, tz: p.tz ?? null });

/** 回報的人自己填的一場（洋流的活動）：時間是 unix 秒，結束 null 是沒寫結束；lat、lng 是在地圖上標的位置，沒標就照地點查 */
export interface ManualActivity {
  title: string;
  /** 主題（「遊行」「講座」）；沒填是 null */
  topic?: string | null;
  /** 回報的人填的關鍵字（全部拿掉是空的）；舊版網頁沒送是 undefined（沿用判讀出來的） */
  tags?: string[];
  startAt: number;
  endAt: number | null;
  /** 好幾天、每天同一個時段的（2026-12-28）：最後一天那一場的開始；排之前拆成一天一場（web/src/edit-days.ts） */
  lastAt?: number | null;
  place: string;
  lat: number | null;
  lng: number | null;
  /** 判讀結果的第幾筆（PlanItem 的索引）：洋流以外的雷達照那一筆的種類、費用、薪資這些欄位排；新加的是 null */
  ref?: number | null;
  /** 台派雷達的店家：營業時間（沒寫是 null）、店家類型；startAt、endAt 用不到 */
  hours?: string | null;
  storeType?: string;
  /** 店家的細類（2026-12-03 使用者說餐廳、美容分細類）：null 是不分；舊版網頁沒送是 undefined（沿用判讀出來的） */
  storeSub?: string | null;
  /**
   * 寵物友善（2026-12-03 起一個雷達有店家、活動、照顧寵物、協尋送養）：這一筆是哪一種（表單每一筆自己的種類）；
   * 有判讀結果（ref）的照那一筆的，其他雷達不用
   */
  kind?: EventKind;
}

/**
 * 回報的人填的地點（修改表單）：最後寫了國名、或有美國的州加郵遞區號的，只在那個國家查，順便帶出當地時區；
 * 其他照台灣的查法（門牌查不到退到路、鄉鎮區）
 */
export async function locateTypedPlace(
  env: Env,
  place: string,
  deadline: number,
  /** 活動雷達的：也參考台派雷達的店家 */
  stores = false,
): Promise<{ point: GeoPoint | null; approxArea: string | null; country: string | null; tz: string | null }> {
  const country = countryOfPlace(place);
  if (!country) return { ...(await locatePlaceForEvent(env, place, place, deadline, null, stores)), country: null, tz: null };
  const hit = await geocodeWorld(env, place, place, country);
  const tz = timeZoneOf({ country, timezone: regionTimeZone(regionOfPlace(place) ?? hit?.region) });
  return { point: hit?.point ?? null, approxArea: hit?.approxArea ?? null, country, tz };
}

/** 回報的人填的地點的當地時區：國外才有；地址沒寫州就用查到的州（查過的有快取） */
export async function typedPlaceTimeZone(env: Env, place: string): Promise<string | null> {
  const country = countryOfPlace(place);
  if (!country) return null;
  const region = regionOfPlace(place) ?? (await geocodeWorld(env, place, place, country))?.region;
  return timeZoneOf({ country, timezone: regionTimeZone(region) });
}

/**
 * 修改表單的時間是活動當地的時間（網頁先照台北時間換成秒送來）：國外的地點換成當地時間的時間點，台灣的不動。
 * 一場一場來（Nominatim 每秒最多一次）
 */
export async function atLocalTimes(env: Env, acts: ManualActivity[]): Promise<ManualActivity[]> {
  const out: ManualActivity[] = [];
  for (const a of acts) {
    const tz = await typedPlaceTimeZone(env, a.place);
    const shift = (t: number): number => (tz ? (localToUnix(new Date((t + 8 * 3600) * 1000).toISOString().slice(0, 19), tz) ?? t) : t);
    out.push({ ...a, startAt: shift(a.startAt), endAt: a.endAt === null ? null : shift(a.endAt) });
  }
  return out;
}

/**
 * 回報的人直接修改的活動：不再問 AI，照填的資料排（有標位置就用標的，沒標照地點查），
 * 一樣檢查時間（已經過了、太久以後）和雷達上有沒有同一場
 */
export async function planManual(env: Env, acts: ManualActivity[], now: number, text = '', routeTitle: string | null = null, tags: string[] = []): Promise<PlanItem[]> {
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  const items: PlanItem[] = [];
  // 好幾天的活動每天一場、地點都一樣：同一個地點只查一次
  const looked = new Map<string, ReturnType<typeof locateTypedPlace>>();
  const locate = (place: string): ReturnType<typeof locateTypedPlace> => {
    let r = looked.get(place);
    if (!r) looked.set(place, (r = locateTypedPlace(env, place, deadline, true)));
    return r;
  };
  for (const [group, a] of acts.entries()) {
    const iso = (t: number): string => new Date(t * 1000).toISOString();
    const pin = a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : null;
    // 線上活動（2026-12-08）：地點填「線上」的不查地圖
    const online = !pin && a.place.trim() === ONLINE_PLACE;
    // 有標位置就不用查；國家、時區還是看填的地點
    const found = online
      ? { point: null, approxArea: null, country: null, tz: null }
      : pin
        ? { point: { ...pin, displayName: a.place }, approxArea: null, country: countryOfPlace(a.place), tz: await typedPlaceTimeZone(env, a.place) }
        : await locate(a.place);
    const ex: ExtractedEvent = {
      kind: 'activity',
      title: a.title,
      item: null,
      start_at: iso(a.startAt),
      end_at: a.endAt === null ? null : iso(a.endAt),
      place_text: a.place,
      place_query: a.place,
      confidence: 1,
      spot: false,
      until: null,
      // 時間是表單送來的時間點，不用換算，時區只用來顯示當地時間
      country: found.country,
      timezone: found.tz,
      // 關鍵字：回報的人填的（全部拿掉也記下來），舊版網頁沒送的沿用判讀出來的（改資料不重新判讀）
      extra: { ...(a.tags !== undefined || tags.length > 0 ? { ...(topicExtra(a.topic) ?? {}), tags: a.tags ?? tags } : (topicExtra(a.topic) ?? {})), ...(online ? { online: true } : {}) },
    };
    if (Object.keys(ex.extra!).length === 0) ex.extra = null;
    const located = { point: found.point, approxArea: found.approxArea };
    const r = await planEvent(env, ex, now, deadline, undefined, located, undefined, OPEN_END_SEC, 'current');
    const kept = a.tags ?? tags;
    const which = { title: a.title, place: a.place, topic: a.topic ?? null, ...(kept.length > 0 ? { tags: kept } : {}) };
    if (r.plan && r.plan.lat === null && !online) {
      items.push({ group, plan: null, reason: 'unlocated', fail: { ...which, reason: 'unlocated', ...planWhen(r.plan) } });
      continue;
    }
    const fail = r.plan ? undefined : failOf(r, which, a.endAt === null);
    items.push({ group, ...r, ...(fail ? { fail: { ...fail, ...(pin ?? {}) } } : {}) });
  }
  // 車掃：回報的人填的標題照用，不改成「路線名稱・站名」
  return markRoutes(items, text, routeTitle, now, false);
}

/** 修改表單的地點欄比對用：瀏覽器拿掉換行、送出時空白縮成一個、最多 80 字，看地點有沒有改 */
/**
 * 回報的人填的地點、活動頁的地址最多幾個字：店名加上國外的完整地址常超過 80（v1.744 以前是 80），
 * 切掉最後的國名（「…, 1016 VM Amsterdam, 荷蘭」）就認不出是國外、照台灣的查法查不到
 */
export const PLACE_MAX = 200;
export const placeKey = (s: string): string => [...s.replace(/[\r\n]/g, '').replace(/\s+/g, ' ').trim()].slice(0, PLACE_MAX).join('');

/** 修改表單、planJobs、planPostings 用的「已經知道的位置」（標的、地點沒改沿用的） */
type Located = { point: GeoPoint | null; approxArea: string | null; country?: string | null; region?: string | null };

/** 寵物友善（2026-12-03）：表單上新加的那一筆照它自己的種類（ManualActivity.kind）排，沒給是照顧寵物 */
const DOG_EDIT_EXTRA: Partial<Record<EventKind, Record<string, unknown>>> = { store: { type: 'other' }, notice: { role: 'lost' }, activity: {}, job: { role: 'hire' } };

/** 洋流以外的雷達：表單上新加、沒有對應判讀結果的那一場，照這個種類排 */
const EDIT_BASE: Record<Exclude<ModuleId, 'current'>, { kind: EventKind; extra: Record<string, unknown> }> = {
  dog: { kind: 'job', extra: { role: 'hire' } },
  work: { kind: 'job', extra: { role: 'hire' } },
  badminton: { kind: 'session', extra: { role: 'offer' } },
  food: { kind: 'food', extra: { role: 'vendor' } },
  taipai: { kind: 'store', extra: { type: 'other' } },
  books: { kind: 'store', extra: { type: 'other' } },
  sights: { kind: 'store', extra: { type: 'other' } },
  party: { kind: 'store', extra: { type: 'other' } },
};

/**
 * 洋流以外的雷達，回報的人直接修改的（v1.715 使用者說其他雷達的補充資料也比照洋流）：不再問 AI。
 * 內容、時間、地點、位置、關鍵字照填的；費用、程度、薪資、雇主、怎麼聯絡這些照判讀出來的那一筆（ref），表單上不改。
 * 排法跟判讀時一樣：寵物友善的照顧寵物、找工作照工作日期（planJobs，時間是第一天、最後一天），寵物友善的走失協尋送養只標到區（planNotices），約好時間的找臨打、揪團吃飯
 * 從發文算到約的時段結束（planPostings），其他照場次（planEvent）。地點沒改、沒標的沿用判讀時的位置
 */
export async function planEdited(env: Env, post: PostRow, acts: ManualActivity[], before: PlanItem[], now: number): Promise<PlanItem[]> {
  const module = moduleOf(post.module);
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  const iso = (t: number): string => new Date(t * 1000).toISOString();
  const items: PlanItem[] = [];
  // 景點規劃（2026-12-08）：改過的、新加的店家照表單的順序重新編第幾站
  const planTitle = module === 'sights' ? (before.map((b) => ((parseExtra(b.plan?.extra) ?? b.draft?.extra)?.plan as { title?: unknown } | undefined)?.title).find((t): t is string => typeof t === 'string') ?? null) : null;
  let stopNo = 0;
  for (const [group, a] of acts.entries()) {
    const judged = a.ref !== null && a.ref !== undefined ? before[a.ref] : undefined;
    const p = judged?.plan ?? null;
    // 貼文缺地點或時間、沒排出來的（2026-12-17）：種類、費用這些照讀到的
    const d = p ? undefined : judged?.draft;
    // 個人頁的回報都是店家（美食品味的也是）；寵物友善照表單那一筆的種類
    const dogKind = module === 'dog' && a.kind && DOG_EDIT_EXTRA[a.kind] ? a.kind : null;
    const base = module === 'current' ? null : post.source === 'profile' ? EDIT_BASE.taipai : dogKind ? { kind: dogKind, extra: DOG_EDIT_EXTRA[dogKind] ?? {} } : EDIT_BASE[module];
    const kind = p?.kind ?? d?.kind ?? base?.kind ?? 'activity';
    // 約的時段、防詐提醒重新算
    const { play_at: _at, play_end: _end, risks: _risks, ...extra } = parseExtra(p?.extra) ?? d?.extra ?? base?.extra ?? {};
    const tags = a.tags ?? tagsOf(p?.extra ?? d?.extra ?? null);
    const samePlace = !!p && placeKey(p.place_text) === placeKey(a.place);
    const located: Located | undefined =
      a.lat !== null && a.lng !== null
        ? { point: { lat: a.lat, lng: a.lng, displayName: a.place }, approxArea: null }
        : samePlace && p.lat !== null && p.lng !== null
          ? { point: { lat: p.lat, lng: p.lng, displayName: p.place_text }, approxArea: p.approx_area }
          : undefined;
    const ex: ExtractedEvent = {
      kind,
      title: a.title,
      item: p?.item ?? d?.item ?? null,
      start_at: iso(a.startAt),
      end_at: a.endAt === null ? null : iso(a.endAt),
      place_text: a.place,
      place_query: samePlace ? p.place_query : a.place,
      confidence: 1,
      spot: false,
      until: null,
      // 寵物友善的活動：表單填的主題照用（2026-12-03）
      extra: { ...extra, ...(module === 'dog' && kind === 'activity' && a.topic ? { topic: a.topic } : {}), tags },
    };
    if (kind === 'store') {
      // 店家：名稱、地點、營業時間、類型、細類照填的（營業時間重新讀成每週的時段；舊版網頁沒送細類就沿用判讀出來的，不是新類型的細類不收）
      const sub = a.storeSub !== undefined ? a.storeSub : extra.sub;
      // 公民雷達同一件事的其他地點（2026-12-13）照判讀的留著
      const more = Array.isArray(extra.more_places) ? { more_places: extra.more_places } : {};
      // 公民雷達沒寫地點的（2026-12-22）：地點填「沒寫地點（先放在台北市政府）」的放在市政府大樓裡面（拖過位置的照拖的）
      const noPlace = module === 'party' && placeKey(a.place) === placeKey(NO_PLACE_TEXT);
      const store = { ...ex, extra: { ...storeExtra(a.storeType ?? extra.type, a.hours !== undefined ? a.hours : str(extra.hours), storeTypesOf(module), sub, module), tags, ...more, ...(noPlace ? { no_place: true } : {}), ...(planTitle ? { plan: { title: planTitle, n: ++stopNo } } : {}) } };
      items.push(...(await planStores(env, [store], now, group, [located ?? (noPlace ? { point: cityHallSpot(`${post.id}#${group}`), approxArea: null } : undefined)])));
    } else if (kind === 'job') {
      const job: JobInfo = {
        role: extra.role === 'offer' ? 'offer' : 'hire',
        work_from: taipeiDate(a.startAt),
        work_to: a.endAt === null ? null : taipeiDate(a.endAt),
        slots: Array.isArray(extra.slots) ? extra.slots.filter((x): x is string => typeof x === 'string') : [],
        pay: str(extra.pay),
        employer: str(extra.employer),
        contact: str(extra.contact),
        requirements: str(extra.requirements),
      };
      const [it] = await planJobs(env, post, [{ ...ex, start_at: null, end_at: null, job, extra: { tags } }], now, JOB_DAYS[module === 'dog' ? 'dog' : 'work'], [located]);
      items.push({ ...it, group });
    } else if (kind === 'notice') {
      // 走失協尋、送養：只標到區，標的位置、沿用的位置都不用（不能走 planPostings：沒有約的時段，play_at 會把結束算成 3 小時後）
      items.push(...(await planNotices(env, post, [{ ...ex, start_at: null, end_at: null, extra: { ...extra, tags } }], now, group)));
    } else if (POSTING_DAYS[String(extra.role)] !== undefined) {
      items.push(...(await planPostings(env, post, [ex], now, group, [located])));
    } else {
      items.push({ group, ...(await planEvent(env, ex, now, deadline, undefined, located, undefined, undefined, module)) });
    }
  }
  // 景點規劃的後續貼文：接在規劃最後面編號
  const follow = module === 'sights' && post.plan_of ? await planInfo(env, post.plan_of, post.id) : null;
  return follow ? attachToPlan(items, follow) : items;
}

/** 車掃、掃街、車隊：貼文有這些字、同一天讀出好幾站的，合成一條路線 */
export const ROUTE_RE = ROUTE_WORDS;
/** 車掃的每一站：預計經過前 10 分鐘到經過後 15 分鐘算「經過中」 */
export const ROUTE_LEAD_SEC = 10 * 60;
export const ROUTE_KEEP_SEC = 15 * 60;

/** 台北時間的日期「2026-10-27」 */
const taipeiDate = (unix: number): string => new Date((unix + 8 * 3600) * 1000).toISOString().slice(0, 10);

/**
 * 貼文寫了車掃、掃街、車隊，同一天又有兩站以上（有時間、有地點）：合成一條路線（PlanItem.route）。
 * 每一站的事件改成預計經過前 ROUTE_LEAD_SEC 到經過後 ROUTE_KEEP_SEC（不是一般活動的兩小時），標題改成「路線名稱・站名」；
 * 只定位到鄉鎮區、路的站不放上雷達（記成 approximate，路線上也不畫），回報的人在地圖上標出位置才放；
 * 已經經過的站留在時間表上。一站都放不上雷達的就不算路線，照一般活動。
 * retitle = false：回報的人自己填的標題照用
 */
export function markRoutes(items: PlanItem[], text: string, routeTitle: string | null, now: number, retitle = true): PlanItem[] {
  const kw = ROUTE_RE.exec(text)?.[0];
  if (!kw) return items;
  // place 是這一站的地點（place_text）；name 是站名，通常就是地點，管理者手動改過地點名稱的照原本判讀出來的
  const stops: Array<{ it: PlanItem; at: number; name: string; place: string }> = [];
  for (const it of items) {
    const p = it.plan;
    const f = it.fail;
    const from = it.manualPlace?.from ?? null;
    // 國外的不算（時間是當地的）
    if (p && !p.spot && !p.tz) stops.push({ it, at: p.start_at, name: from ?? p.place_text, place: p.place_text });
    else if (!p && f && (f.reason === 'unlocated' || f.reason === 'already_over') && f.startAt !== undefined && f.place && !f.tz) stops.push({ it, at: f.startAt, name: from ?? f.place, place: f.place });
  }
  const days = new Map<string, typeof stops>();
  for (const st of stops) days.set(taipeiDate(st.at), [...(days.get(taipeiDate(st.at)) ?? []), st]);
  const title = routeTitle?.trim() || `${kw}路線`;
  for (const [key, list] of days) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.at - b.at);
    // 各站都是同一個時間（貼文只寫出發時間）：照順序和距離推算預計經過的時間（v1.538 使用者選「A 推算」）
    if (list.length >= 3 && list.every((st) => st.at === list[0].at)) estimateStopTimes(list, kw);
    // 兩個不同的站定位在同一點（40 m 內）：其中一站多半查錯了（模型把別站的地名套過來）。
    // 查詢沒寫到自己站名的那站不放上雷達，請回報的人標位置；分不出來就算後面那站
    const core = (name: string): string => [...name].slice(-3).join('');
    for (const [i, a] of list.entries()) {
      for (const b of list.slice(i + 1)) {
        const pa = a.it.plan;
        const pb = b.it.plan;
        if (!pa || !pb || pa.lat === null || pa.lng === null || pb.lat === null || pb.lng === null || pa.approx_area || pb.approx_area || a.name === b.name) continue;
        // 管理者手動標的位置不算查錯
        if (a.it.manualPlace || b.it.manualPlace) continue;
        if (distM({ lat: pa.lat, lng: pa.lng }, { lat: pb.lat, lng: pb.lng }) > 40) continue;
        const aOk = pa.place_query.includes(core(a.name));
        const bOk = pb.place_query.includes(core(b.name));
        const [bad, good] = aOk && !bOk ? [b, a] : !aOk && bOk ? [a, b] : [b, a];
        const title = bad === a ? pa.title : pb.title;
        bad.it.plan = null;
        bad.it.reason = 'unlocated';
        bad.it.fail = { title, place: bad.name, topic: topicOf(bad === a ? pa.extra : pb.extra), reason: 'unlocated', sameAs: good.name, startAt: bad.at, endOpen: true };
      }
    }
    // 至少一站放得上雷達（有確切位置、還沒經過）
    if (!list.some((st) => st.it.plan && st.it.plan.lat !== null && !st.it.plan.approx_area && st.at + ROUTE_KEEP_SEC > now)) continue;
    list.forEach((st, i) => {
      const { it, at, name, place } = st;
      const p = it.plan;
      const own = p?.title ?? it.fail?.title ?? null;
      const stopTitle = retitle || !own ? `${title}・${name}` : own;
      // 時間表寫站名：回報的人自己填的標題「路線名稱・蘇巧慧鶯歌服務處」取站名，地點填地址時另外列
      const stopName = retitle ? name : stopNameOf(stopTitle, title, name);
      const query = p?.place_query ?? place;
      const route: RouteStopPlan = {
        key,
        title,
        seq: i + 1,
        kind: i === 0 ? 'start' : i === list.length - 1 ? 'end' : 'cheer',
        name: stopName,
        ...(stopName !== place ? { place } : {}),
        stopTitle,
        at,
        lat: null,
        lng: null,
        ...(query !== place ? { query } : {}),
      };
      it.route = route;
      if (p && p.approx_area) {
        // 只定位到鄉鎮區、路：不放上雷達，請回報的人標位置（帶著約略位置，地圖從那裡開始）
        it.plan = null;
        it.reason = 'approximate';
        it.fail = { title: stopTitle, place, topic: topicOf(p.extra), reason: 'approximate', area: p.approx_area, startAt: at, endOpen: true, ...(p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : {}) };
        return;
      }
      if (p && p.lat !== null && p.lng !== null) {
        route.lat = p.lat;
        route.lng = p.lng;
        if (at + ROUTE_KEEP_SEC <= now) {
          // 車隊已經經過：留在時間表上，不放上雷達
          it.plan = null;
          it.reason = 'already_over';
          return;
        }
        Object.assign(p, { title: stopTitle, start_at: at - ROUTE_LEAD_SEC, end_at: at + ROUTE_KEEP_SEC, end_open: false });
        return;
      }
      if (it.fail) it.fail = { ...it.fail, title: stopTitle, ...(it.fail.startAt !== undefined ? { startAt: at } : {}) };
    });
  }
  return items;
}

/** 推算各站時間：騎車時速 12 km、健走 4 km、其他（車掃、掃街、車隊）15 km；直線距離乘 1.3 當作路上的距離，每一站停 10 分鐘；沒有位置的站當作 1.5 km */
const ROUTE_KMH = (kw: string): number => (/順騎|騎車|單車|騎行|鐵馬/.test(kw) ? 12 : /健走/.test(kw) ? 4 : 15);
const ROUTE_DWELL_SEC = 10 * 60;
/**
 * 路線各站都只寫了出發時間：第一站是出發時間，後面照順序、距離推算預計經過的時間（時間表上寫「約 08:35」）。
 * 第一站以外沒有位置的站（查不到、只定位到鄉鎮區）也推算時間，距離當作 1.5 km
 */
export function estimateStopTimes(list: Array<{ it: PlanItem; at: number }>, kw: string): void {
  const kmh = ROUTE_KMH(kw);
  const ll = (it: PlanItem): { lat: number; lng: number } | null => {
    const p = it.plan;
    return p && p.lat !== null && p.lng !== null && !p.approx_area ? { lat: p.lat, lng: p.lng } : null;
  };
  let t = list[0].at;
  let prev = ll(list[0].it);
  for (let i = 1; i < list.length; i++) {
    const cur = ll(list[i].it);
    const km = prev && cur ? (distM(prev, cur) / 1000) * 1.3 : 1.5;
    t += Math.round((km / kmh) * 3600) + (i > 1 ? ROUTE_DWELL_SEC : 0);
    list[i].at = t;
    if (cur) prev = cur;
  }
}

/**
 * 時間表上的站名：標題「路線名稱・站名」（或「…・站名」）取「・」後面；標題就是路線名稱、取不出來的用地點
 */
export function stopNameOf(stopTitle: string, routeTitle: string, place: string): string {
  const rest = stopTitle.startsWith(`${routeTitle}・`) ? stopTitle.slice(routeTitle.length + 1) : stopTitle.includes('・') ? stopTitle.slice(stopTitle.lastIndexOf('・') + 1) : stopTitle === routeTitle ? '' : stopTitle;
  return rest.trim() || place;
}

/** routes.stops 存的一站 */
interface StoredRouteStop {
  kind: 'start' | 'cheer' | 'end';
  title: string;
  /** 站名 */
  name: string;
  /** 地點（地址），跟站名不一樣時才有 */
  place?: string;
  lat: number | null;
  lng: number | null;
  at: number | null;
  query?: string;
  /** 排程上次重查位置的時間 */
  checkedAt?: number;
}

/** 路線上的一站：標題一樣、預計經過時間在 window 裡（null 就只看標題） */
type StopWindow = { from: number; to: number } | null;
const isStop = (st: { title: string; at: number | null }, title: string, win: StopWindow): boolean =>
  st.title === title && (win === null || (st.at !== null && st.at >= win.from && st.at <= win.to));

/** 路線拿掉一站：其他站照順序，第一站改成出發、最後一站改成抵達；沒有這一站回傳 null */
export function withoutStop<T extends { kind: 'start' | 'cheer' | 'end'; title: string; at: number | null }>(stops: T[], title: string, win: StopWindow): T[] | null {
  const keep = stops.filter((st) => !isStop(st, title, win));
  if (keep.length === stops.length) return null;
  return keep.map((st, i) => ({ ...st, kind: i === 0 ? 'start' : i === keep.length - 1 ? 'end' : 'cheer' }));
}

/** 回報的車掃路線上的一站（問題回報指定哪一站時用） */
export async function findRouteStop(env: Env, postId: string, title: string, at: number | null): Promise<StoredRouteStop | null> {
  const { results } = await env.DB.prepare('SELECT stops FROM routes WHERE post_id = ?').bind(postId).all<{ stops: string }>();
  for (const r of results) {
    const st = (JSON.parse(r.stops) as StoredRouteStop[]).find((s) => isStop(s, title, at === null ? null : { from: at, to: at }));
    if (st) return st;
  }
  return null;
}

/**
 * 從回報的車掃路線拿掉一站：時間表、路線的連線、出發和抵達時間跟著改（一站都不剩就刪掉路線），
 * 雷達上那一站的點也下架。回傳下架幾個點、拿掉幾站
 */
export async function removeRouteStop(env: Env, postId: string, title: string, win: StopWindow, now: number): Promise<{ events: number; stops: number }> {
  const { results } = await env.DB.prepare('SELECT id, stops FROM routes WHERE post_id = ?').bind(postId).all<{ id: string; stops: string }>();
  const stmts: D1PreparedStatement[] = [];
  let stops = 0;
  for (const r of results) {
    const list = JSON.parse(r.stops) as StoredRouteStop[];
    const keep = withoutStop(list, title, win);
    if (!keep) continue;
    stops += list.length - keep.length;
    if (keep.length === 0) {
      stmts.push(env.DB.prepare('DELETE FROM routes WHERE id = ?').bind(r.id));
      continue;
    }
    const first = keep[0];
    const last = keep[keep.length - 1];
    stmts.push(
      env.DB.prepare('UPDATE routes SET stops = ?, segments = ?, depart_at = ?, arrive_at = ?, show_until = ?, updated_at = ? WHERE id = ?').bind(
        JSON.stringify(keep),
        JSON.stringify(routeSegments(keep)),
        first.at,
        last.at,
        (last.at ?? now) + ROUTE_KEEP_SEC,
        now,
        r.id,
      ),
    );
  }
  if (stmts.length > 0) await env.DB.batch(stmts);
  // 雷達上那一站的點：同一則貼文、同一個標題、預計經過時間在那一場裡
  const ev = await env.DB.prepare(
    `UPDATE events SET status = 'ended', ended_reason = 'feedback', updated_at = ?
      WHERE post_id = ? AND title = ? AND status IN ('upcoming', 'active', 'unlocated')${win ? ' AND start_at <= ? AND end_at >= ?' : ''}`,
  )
    .bind(now, postId, title, ...(win ? [win.to, win.from] : []))
    .run();
  return { events: ev.meta.changes ?? 0, stops };
}

/**
 * 改回報的車掃路線上一站的位置（管理者處理「地點錯誤」）：時間表、路線的連線跟著改；
 * 雷達上那一站的點改位置，原本不在雷達上（只有約略位置、查不到）的、車隊還沒經過的，放上雷達。
 * placeText 是新的地點文字（貼座標的是 null，地點文字不變）。回傳改了幾站
 */
export async function setRouteStopPlace(
  env: Env,
  postId: string,
  title: string,
  at: number | null,
  point: { lat: number; lng: number },
  placeText: string | null,
  now: number,
): Promise<number> {
  const { results } = await env.DB.prepare('SELECT id, stops FROM routes WHERE post_id = ?').bind(postId).all<{ id: string; stops: string }>();
  const win = at === null ? null : { from: at, to: at };
  let changed = 0;
  let stop: StoredRouteStop | null = null;
  let current: string | null = null;
  for (const r of results) {
    const list = JSON.parse(r.stops) as StoredRouteStop[];
    const st = list.find((s) => isStop(s, title, win));
    if (!st) continue;
    // 改之前的地點文字（雷達上那一站的 place_text）：重新判讀時照這個認出這一站
    current ??= st.place ?? st.name;
    st.lat = point.lat;
    st.lng = point.lng;
    if (placeText) st.place = placeText;
    stop = st;
    changed++;
    await env.DB.prepare('UPDATE routes SET stops = ?, segments = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(list), JSON.stringify(routeSegments(list)), now, r.id).run();
  }
  if (!stop || current === null) return 0;
  await savePlaceFix(env, postId, current, point, placeText, now);
  const place = placeText ?? stop.place ?? stop.name;
  const live = "status IN ('upcoming', 'active', 'unlocated')";
  const ev = await env.DB.prepare(
    `UPDATE events SET lat = ?, lng = ?, place_text = ?, place_query = ?, approx_area = NULL, status = CASE WHEN start_at <= ? THEN 'active' ELSE 'upcoming' END, updated_at = ?
      WHERE post_id = ? AND title = ? AND ${live}${stop.at !== null ? ' AND start_at <= ? AND end_at >= ?' : ''}`,
  )
    .bind(point.lat, point.lng, place, place, now, now, postId, title, ...(stop.at !== null ? [stop.at, stop.at] : []))
    .run();
  // 原本沒放上雷達的站：車隊還沒經過就放上去（預計經過前 10 分到後 15 分）
  if ((ev.meta.changes ?? 0) === 0 && stop.at !== null && stop.at + ROUTE_KEEP_SEC > now) {
    await insertPlanned(
      env,
      postId,
      { kind: 'activity', title, item: null, start_at: stop.at - ROUTE_LEAD_SEC, end_at: stop.at + ROUTE_KEEP_SEC, place_text: place, place_query: place, lat: point.lat, lng: point.lng, confidence: 1, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, tz: null, extra: null },
      now,
      true,
    );
  }
  return changed;
}

/**
 * 管理者改一個地點的位置（回報地點錯誤）：同一則貼文、同一個地點還沒結束的一起改（固定據點的每天時段、連續幾天的每一場），
 * 約略位置拿掉，原本找不到地點的放上雷達；placeText 有給就連地點名稱一起改（店家的時區也照新的地點）。記在 manual_fixes，重新判讀這則貼文照樣用
 */
export async function setEventPlace(env: Env, eventId: number, point: { lat: number; lng: number }, placeText: string | null, now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT post_id, place_text, kind FROM events WHERE id = ?').bind(eventId).first<{ post_id: string; place_text: string; kind: string | null }>();
  if (!ev) return 0;
  // 寵物友善的走失協尋、送養（只標到區）跟同一則其他種類的分開改：地點文字一樣也不會被一起移到確切位置
  const r = await env.DB.prepare(
    `UPDATE events SET lat = ?, lng = ?, place_text = COALESCE(?, place_text), place_query = COALESCE(?, place_query), approx_area = NULL,
       tz = CASE WHEN ? AND kind = 'store' THEN ? ELSE tz END,
       status = CASE WHEN status = 'unlocated' THEN (CASE WHEN start_at <= ? THEN 'active' ELSE 'upcoming' END) ELSE status END, updated_at = ?
     WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated') AND kind ${ev.kind === 'notice' ? "= 'notice'" : "IS NOT 'notice'"}`,
  )
    .bind(point.lat, point.lng, placeText, placeText, placeText ? 1 : 0, placeText ? storeAbroad({}, placeText).tz : null, now, now, ev.post_id, ev.place_text)
    .run();
  if (r.meta.changes) await savePlaceFix(env, ev.post_id, ev.place_text, point, placeText, now);
  return r.meta.changes ?? 0;
}

/**
 * 管理者改一則的時間（回報時間錯誤）：只改這一則；endAt 是 null 就是沒寫結束（從開始排 OPEN_END_SEC）。
 * 記在 manual_fixes，重新判讀這則貼文照樣用（補充改了時間、判讀出不一樣的開始時間就照新的）
 */
export async function setEventTime(env: Env, eventId: number, startAt: number, endAt: number | null, now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT post_id, place_text, start_at FROM events WHERE id = ?').bind(eventId).first<{ post_id: string; place_text: string; start_at: number }>();
  if (!ev) return 0;
  const r = await env.DB.prepare(
    `UPDATE events SET start_at = ?, end_at = ?, end_open = ?, status = CASE WHEN status = 'unlocated' THEN status WHEN ? <= ? THEN 'active' ELSE 'upcoming' END, updated_at = ?
      WHERE id = ? AND status IN ('upcoming', 'active', 'unlocated')`,
  )
    .bind(startAt, endAt ?? startAt + OPEN_END_SEC, endAt === null ? 1 : 0, startAt, now, now, eventId)
    .run();
  if (r.meta.changes) await saveTimeFix(env, ev.post_id, ev.place_text, ev.start_at, startAt, endAt, now);
  return r.meta.changes ?? 0;
}

/** 路線的站照預計經過時間重新排，第一站是出發、最後一站是抵達 */
export function sortStops<T extends { kind: 'start' | 'cheer' | 'end'; at: number | null }>(stops: T[]): T[] {
  const at = (st: T): number => st.at ?? Number.MAX_SAFE_INTEGER;
  return [...stops].sort((a, b) => at(a) - at(b)).map((st, i, all) => ({ ...st, kind: i === 0 ? 'start' : i === all.length - 1 ? 'end' : 'cheer' }));
}

/**
 * 改回報的車掃路線上一站的預計經過時間（管理者處理「時間錯誤」）：時間表照新的時間重新排、路線重新連線；
 * 雷達上那一站改成預計經過前 10 分到後 15 分，原本沒放上雷達的（已經經過）有確切位置就放上去。回傳改了幾站
 */
export async function setRouteStopTime(env: Env, postId: string, title: string, at: number | null, newAt: number, now: number): Promise<number> {
  const { results } = await env.DB.prepare('SELECT id, stops FROM routes WHERE post_id = ?').bind(postId).all<{ id: string; stops: string }>();
  const win = at === null ? null : { from: at, to: at };
  const stmts: D1PreparedStatement[] = [];
  let stop: StoredRouteStop | null = null;
  let oldAt: number | null = null;
  for (const r of results) {
    const list = JSON.parse(r.stops) as StoredRouteStop[];
    const st = list.find((s) => isStop(s, title, win));
    if (!st) continue;
    oldAt ??= st.at;
    st.at = newAt;
    stop = st;
    const sorted = sortStops(list);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    stmts.push(
      env.DB.prepare('UPDATE routes SET stops = ?, segments = ?, depart_at = ?, arrive_at = ?, show_until = ?, updated_at = ? WHERE id = ?').bind(
        JSON.stringify(sorted),
        JSON.stringify(routeSegments(sorted)),
        first.at,
        last.at,
        (last.at ?? now) + ROUTE_KEEP_SEC,
        now,
        r.id,
      ),
    );
  }
  if (!stop) return 0;
  // 同一站別人的回報跟著改時間（回報靠標題、預計經過時間找這一站）
  if (oldAt !== null) stmts.push(env.DB.prepare('UPDATE event_feedback SET stop_at = ? WHERE post_id = ? AND stop = ? AND stop_at = ?').bind(newAt, postId, title, oldAt));
  await env.DB.batch(stmts);
  const place = stop.place ?? stop.name;
  if (oldAt !== null) await saveTimeFix(env, postId, place, oldAt, newAt, null, now);
  const start = newAt - ROUTE_LEAD_SEC;
  const ev = await env.DB.prepare(
    `UPDATE events SET start_at = ?, end_at = ?, status = CASE WHEN status = 'unlocated' THEN status WHEN ? <= ? THEN 'active' ELSE 'upcoming' END, updated_at = ?
      WHERE post_id = ? AND title = ? AND status IN ('upcoming', 'active', 'unlocated')${oldAt !== null ? ' AND start_at <= ? AND end_at >= ?' : ''}`,
  )
    .bind(start, newAt + ROUTE_KEEP_SEC, start, now, now, postId, title, ...(oldAt !== null ? [oldAt, oldAt] : []))
    .run();
  // 原本沒在雷達上（已經經過、時間改到後面）：有確切位置、車隊還沒經過就放上去
  if ((ev.meta.changes ?? 0) === 0 && stop.lat !== null && stop.lng !== null && newAt + ROUTE_KEEP_SEC > now) {
    await insertPlanned(
      env,
      postId,
      { kind: 'activity', title, item: null, start_at: start, end_at: newAt + ROUTE_KEEP_SEC, place_text: place, place_query: stop.query ?? place, lat: stop.lat, lng: stop.lng, confidence: 1, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, tz: null, extra: null },
      now,
      true,
    );
  }
  return 1;
}

/** 管理者處理回報時手動改的地點、時間、類型、店家的關鍵字（manual_fixes）：重新判讀時套回去 */
export interface ManualFix {
  /** closed：管理者把政黨雷達的市政問題結案（2026-12-10），startAt 是結案的時間 */
  kind: 'place' | 'time' | 'topic' | 'tags' | 'closed';
  /** 判讀出來的地點文字（去掉空白） */
  placeKey: string;
  /** 改時間：判讀出來的開始時間（車掃的站是預計經過時間） */
  atKey: number;
  lat: number | null;
  lng: number | null;
  placeText: string | null;
  startAt: number | null;
  endAt: number | null;
  /** 改類型：這個地點的活動類型（「講座」）；店家是類型的 key */
  topic?: string | null;
  /** 改店家類型時一起選的細類（2026-12-03）：key；空字串是拿掉；null 是沒選（照判讀出來的，不是那個類型的細類就拿掉） */
  sub?: string | null;
  /** 改關鍵字：這個地點的整組關鍵字（全部拿掉是空的） */
  tags?: string[] | null;
}

/** 比對地點文字用：去掉空白 */
export const placeKeyOf = (s: string): string => s.replace(/\s+/g, '');

async function manualFixesOf(env: Env, postId: string): Promise<ManualFix[]> {
  const { results } = await env.DB.prepare('SELECT kind, place_key, at_key, lat, lng, place_text, start_at, end_at, topic, sub, tags FROM manual_fixes WHERE post_id = ?')
    .bind(postId)
    .all<{ kind: string; place_key: string; at_key: number; lat: number | null; lng: number | null; place_text: string | null; start_at: number | null; end_at: number | null; topic: string | null; sub?: string | null; tags: string | null }>();
  return results.map((r) => ({
    kind: r.kind === 'time' || r.kind === 'topic' || r.kind === 'tags' || r.kind === 'closed' ? r.kind : 'place',
    placeKey: r.place_key,
    atKey: r.at_key,
    lat: r.lat,
    lng: r.lng,
    placeText: r.place_text,
    startAt: r.start_at,
    endAt: r.end_at,
    topic: r.topic,
    sub: r.sub ?? null,
    tags: r.kind === 'tags' ? savedTagsOf({ tags: parseJson(r.tags) }) : null,
  }));
}

const parseJson = (s: string | null): unknown => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

/**
 * 判讀出來的一筆套用手動改過的：地點（地點文字或查詢文字一樣的）改成管理者標的位置，有改地點名稱就連名稱一起改；
 * 時間（同一個地點、開始時間一樣的）改成管理者給的；類型（同一個地點的）改成管理者選的；店家的關鍵字（同一個地點的）整組換成改過的。ex 直接改；回傳標的位置（沒改過是 null，照常查地圖）、
 * 地點名稱改了時原本判讀出來的地點文字、時間有沒有改。module 是哪個雷達：店家的細類（2026-12-03）照這個雷達、改過的類型檢查
 */
export function applyManualFixes(ex: ExtractedEvent, fixes: ManualFix[], module?: ModuleId): { point: GeoPoint | null; placeFrom: string | null; timeFixed: boolean } {
  if (fixes.length === 0) return { point: null, placeFrom: null, timeFixed: false };
  const before = [ex.place_text, ex.place_query].filter((v): v is string => !!v).map(placeKeyOf);
  const place = fixes.find((f) => f.kind === 'place' && f.lat !== null && f.lng !== null && before.includes(f.placeKey));
  const from = ex.place_text ?? ex.place_query;
  if (place?.placeText) {
    ex.place_text = place.placeText;
    ex.place_query = place.placeText;
  }
  // 時間：改地點之前、之後的地點文字都認（先改時間再改地點名稱、或反過來）
  const keys = [...before, ...(ex.place_text ? [placeKeyOf(ex.place_text)] : [])];
  const start = parseIsoToUnix(ex.start_at);
  const time = start === null ? undefined : fixes.find((f) => f.kind === 'time' && f.atKey === start && f.startAt !== null && keys.includes(f.placeKey));
  if (time?.startAt != null) {
    ex.start_at = new Date(time.startAt * 1000).toISOString();
    ex.end_at = time.endAt !== null ? new Date(time.endAt * 1000).toISOString() : null;
  }
  const topic = fixes.find((f) => f.kind === 'topic' && f.topic && keys.includes(f.placeKey));
  // 店家的類型存在 extra.type（v1.795 管理者改店家類型）
  if (topic?.topic) ex.extra = { ...(ex.extra ?? {}), [ex.kind === 'store' ? 'type' : 'topic']: topic.topic };
  // 店家的細類（2026-12-03）：改類型時選了細類就用選的、選了拿掉就拿掉；沒選照判讀出來的，不是改過的類型的細類就拿掉
  if (topic?.topic && ex.kind === 'store' && ex.extra) {
    const { sub: judged, ...rest } = ex.extra;
    const sub = topic.sub === '' ? null : module && isSubOf(module, topic.topic, topic.sub) ? topic.sub : judged;
    ex.extra = { ...rest, ...(module && isSubOf(module, topic.topic, sub) ? { sub } : {}) };
  }
  const tags = fixes.find((f) => f.kind === 'tags' && f.tags && keys.includes(f.placeKey));
  if (tags?.tags) ex.extra = { ...(ex.extra ?? {}), tags: tags.tags };
  // 市政問題結案了（2026-12-10）：重新判讀照樣是結案的
  const closed = fixes.find((f) => f.kind === 'closed' && f.startAt !== null && keys.includes(f.placeKey));
  if (closed?.startAt) ex.extra = { ...(ex.extra ?? {}), closed_at: closed.startAt };
  return {
    point: place && place.lat !== null && place.lng !== null ? { lat: place.lat, lng: place.lng, displayName: ex.place_text ?? '' } : null,
    placeFrom: place?.placeText && from && placeKeyOf(from) !== placeKeyOf(place.placeText) ? from : null,
    timeFixed: !!time,
  };
}

/**
 * 記下手動改的位置：current 是改之前的地點文字，placeText 是新的地點名稱（null 是不改）。
 * 之前改到 current 的（A 改成 B、現在又改 B）一起改；地點名稱改了，這個地點改過的時間跟著換地點文字
 */
async function savePlaceFix(env: Env, postId: string, current: string, point: { lat: number; lng: number }, placeText: string | null, now: number): Promise<void> {
  const cur = placeKeyOf(current);
  const next = placeText ? placeKeyOf(placeText) : cur;
  const keys = [...new Set([cur, next])].filter(Boolean);
  await env.DB.batch([
    env.DB.prepare("UPDATE manual_fixes SET lat = ?, lng = ?, place_text = COALESCE(?, place_text) WHERE post_id = ? AND kind = 'place' AND place_text = ?").bind(point.lat, point.lng, placeText, postId, current),
    ...keys.map((k) =>
      env.DB.prepare(
        `INSERT INTO manual_fixes (post_id, kind, place_key, at_key, lat, lng, place_text, created_at) VALUES (?, 'place', ?, 0, ?, ?, ?, ?)
         ON CONFLICT(post_id, kind, place_key, at_key) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, place_text = COALESCE(excluded.place_text, manual_fixes.place_text), created_at = excluded.created_at`,
      ).bind(postId, k, point.lat, point.lng, placeText, now),
    ),
    ...(next !== cur ? [env.DB.prepare("UPDATE OR REPLACE manual_fixes SET place_key = ? WHERE post_id = ? AND kind = 'time' AND place_key = ?").bind(next, postId, cur)] : []),
  ]);
}

/** 記下手動改的時間：place 是這一則的地點文字，atKey 是改之前的開始時間（車掃的站是預計經過時間）；之前改成 atKey 的一起改 */
async function saveTimeFix(env: Env, postId: string, place: string, atKey: number, startAt: number, endAt: number | null, now: number): Promise<void> {
  const key = placeKeyOf(place);
  await env.DB.batch([
    env.DB.prepare("UPDATE manual_fixes SET start_at = ?, end_at = ? WHERE post_id = ? AND kind = 'time' AND place_key = ? AND start_at = ?").bind(startAt, endAt, postId, key, atKey),
    env.DB.prepare(
      `INSERT INTO manual_fixes (post_id, kind, place_key, at_key, start_at, end_at, created_at) VALUES (?, 'time', ?, ?, ?, ?, ?)
       ON CONFLICT(post_id, kind, place_key, at_key) DO UPDATE SET start_at = excluded.start_at, end_at = excluded.end_at, created_at = excluded.created_at`,
    ).bind(postId, key, atKey, startAt, endAt, now),
  ]);
}

/** 有確切位置的站照順序用直線連起來（不知道實際走哪些路），沒有認領人數 */
function routeSegments(stops: Array<{ name: string; lat: number | null; lng: number | null; at: number | null }>) {
  const pts = stops.filter((st): st is typeof st & { lat: number; lng: number } => st.lat !== null && st.lng !== null);
  return pts.slice(1).map((b, i) => {
    const a = pts[i];
    return { seq: i + 1, from: a.name, to: b.name, path: [[a.lat, a.lng], [b.lat, b.lng]], lengthM: Math.round(distM(a, b)), people: 0, target: 0, toAt: b.at };
  });
}

/** 車掃路線上沒有確切位置、寫了門牌的站：每次排程最多查幾站、同一站隔多久再查 */
const ROUTE_RELOCATE_PER_RUN = 3;
const ROUTE_RELOCATE_EVERY_SEC = 20 * 60;

/**
 * 回報的車掃路線上，寫了門牌卻沒有確切位置的站（判讀、修改當時門牌查詢失敗或逾時，只退到路、鄉鎮區）定時重查：
 * 查到確切位置就放上雷達（預計經過前 10 分到後 15 分），路線補上這一站、重新連線。
 * 車隊已經經過的、雷達上這則貼文已經沒有東西的（下架、刪除）不查；沒寫門牌的（只有店名）重查也一樣，要回報的人標位置。
 * 有確切位置、還沒經過，卻從來沒放上雷達的站（以前同一則的站離不到 150 m 被當成重複）也在這裡補放上去
 */
export async function relocateRouteStops(env: Env, now: number): Promise<{ checked: number; located: number; restored: number }> {
  const { results } = await env.DB.prepare(
    `SELECT id, post_id, stops FROM routes WHERE (id LIKE 'link-%' OR id LIKE 'yt-%') AND show_until > ?
       AND EXISTS (SELECT 1 FROM events e WHERE e.post_id = routes.post_id AND e.status IN ('upcoming', 'active'))`,
  )
    .bind(now)
    .all<{ id: string; post_id: string; stops: string }>();
  let checked = 0;
  let located = 0;
  let restored = 0;
  for (const r of results) {
    const stops = JSON.parse(r.stops) as StoredRouteStop[];
    let changed = false;
    // 這則貼文每一站的點（不管狀態：已經下架、回報發完的不再放回去）
    const { results: evs } = await env.DB.prepare('SELECT title, start_at, end_at FROM events WHERE post_id = ?').bind(r.post_id).all<{ title: string; start_at: number; end_at: number }>();
    for (const st of stops) {
      if (st.at === null || st.at + ROUTE_KEEP_SEC <= now) continue;
      // 有確切位置、還沒經過，雷達上卻從來沒有這一站（以前同一則離太近的站被當成重複）：補放上去
      if (st.lat !== null && st.lng !== null) {
        const at = st.at;
        if (evs.some((e) => e.title === st.title && e.start_at <= at && e.end_at >= at)) continue;
        const place = st.place ?? st.name;
        const ins = await insertPlanned(
          env,
          r.post_id,
          { kind: 'activity', title: st.title, item: null, start_at: at - ROUTE_LEAD_SEC, end_at: at + ROUTE_KEEP_SEC, place_text: place, place_query: st.query ?? place, lat: st.lat, lng: st.lng, confidence: 1, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, tz: null, extra: null },
          now,
          true,
        );
        if (ins.event) restored++;
        continue;
      }
      if (checked >= ROUTE_RELOCATE_PER_RUN) continue;
      const place = st.place ?? st.name;
      if (!addressOf(st.query ?? place, place) || (st.checkedAt ?? 0) > now - ROUTE_RELOCATE_EVERY_SEC) continue;
      checked++;
      st.checkedAt = now;
      changed = true;
      const loc = await locatePlaceForEvent(env, st.query ?? place, place, Date.now() + ADDRESS_BUDGET_MS);
      if (!loc.point || loc.approxArea) continue;
      st.lat = loc.point.lat;
      st.lng = loc.point.lng;
      located++;
      // 雷達上已經有同一場（別人回報的）就不另外放，路線照樣連過去
      await insertPlanned(
        env,
        r.post_id,
        { kind: 'activity', title: st.title, item: null, start_at: st.at - ROUTE_LEAD_SEC, end_at: st.at + ROUTE_KEEP_SEC, place_text: place, place_query: st.query ?? place, lat: st.lat, lng: st.lng, confidence: 1, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, tz: null, extra: null },
        now,
        true,
      );
    }
    if (changed) {
      await env.DB.prepare('UPDATE routes SET stops = ?, segments = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(stops), JSON.stringify(routeSegments(stops)), now, r.id).run();
    }
  }
  return { checked, located, restored };
}

/** 兩點的直線距離（公尺） */
function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * 回報的車掃路線寫進 routes（id 是「貼文 id-日期」）：每一站的預計時間，有確切位置的站照順序用直線連起來
 * （不知道實際走哪些路），沒有認領人數。同一則貼文舊的路線先刪掉
 */
async function saveRoutes(env: Env, postId: string, items: PlanItem[], now: number): Promise<void> {
  const byKey = new Map<string, RouteStopPlan[]>();
  for (const it of items) if (it.route) byKey.set(it.route.key, [...(byKey.get(it.route.key) ?? []), it.route]);
  if (byKey.size === 0) return;
  const stmts = [env.DB.prepare('DELETE FROM routes WHERE post_id = ?').bind(postId)];
  for (const [key, list] of byKey) {
    const stops = [...list].sort((a, b) => a.seq - b.seq);
    const segments = routeSegments(stops);
    const first = stops[0];
    const last = stops[stops.length - 1];
    stmts.push(
      env.DB.prepare(
        `INSERT OR REPLACE INTO routes (id, post_id, title, day_start, depart_at, arrive_at, show_until, claim_url, stops, segments, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).bind(
        `${postId}-${key}`,
        postId,
        first.title,
        Math.floor(Date.parse(`${key}T00:00:00+08:00`) / 1000),
        first.at,
        last.at,
        last.at + ROUTE_KEEP_SEC,
        JSON.stringify(stops.map((st): StoredRouteStop => ({ kind: st.kind, title: st.stopTitle, name: st.name, ...(st.place ? { place: st.place } : {}), lat: st.lat, lng: st.lng, at: st.at, ...(st.query ? { query: st.query } : {}) }))),
        JSON.stringify(segments),
        now,
      ),
    );
  }
  await env.DB.batch(stmts);
}

/** planEvent 沒排上去的原因換成回報結果用的說明；重複的不算（回報結果會列出雷達上的那一場） */
function failOf(r: { reason: string; start?: number; end?: number; tz?: string | null }, which: Pick<FailedItem, 'title' | 'place' | 'topic' | 'tags'>, endOpen: boolean): FailedItem | undefined {
  if (r.reason === 'low_confidence') return { ...which, reason: 'low_confidence' };
  if (r.reason !== 'already_over' && r.reason !== 'too_far_in_future') return undefined;
  return {
    ...which,
    reason: r.reason,
    startAt: r.start,
    endAt: r.end,
    endOpen,
    tz: r.tz ?? null,
    ...(r.reason === 'too_far_in_future' && r.start !== undefined ? { reportFrom: r.start - MAX_FUTURE_SEC } : {}),
  };
}

/**
 * 固定據點自己的那段文字：只有一個固定據點（可以有好幾個時段）就是整則貼文加補充；
 * 好幾個地點時，從這個地點在貼文出現的地方，到下一個別的地點為止。找不到回傳 null。
 */
export function spotScope(text: string, ex: Pick<ExtractedEvent, 'place_text' | 'place_query'>, all: Array<Pick<ExtractedEvent, 'spot' | 'place_text' | 'place_query'>>): string | null {
  const key = (e: Pick<ExtractedEvent, 'place_text' | 'place_query'>): string | null => e.place_query ?? e.place_text;
  const others = [...new Set(all.filter((e) => e.spot && key(e) !== key(ex)).map((e) => e.place_text).filter((p): p is string => !!p))];
  if (others.length === 0) return text;
  const at = ex.place_text ? text.indexOf(ex.place_text) : -1;
  if (at < 0) return null;
  const next = others.map((p) => text.indexOf(p, at + 1)).filter((i) => i > at);
  return text.slice(at, next.length > 0 ? Math.min(...next) : undefined);
}

/**
 * 用目前的判讀與定位規則重跑一則貼文：還沒結束的舊事件先刪掉；管理者重跑就是確認過了
 * （之後有人再貼這則，不會再要人確認、重複放一次）
 */
export async function reprocessPost(env: Env, id: string, now: number): Promise<ProcessResult> {
  const post = await getPost(env, id);
  if (!post) throw new Error('post not found');
  if (post.source === 'official') throw new Error('官方航線由同步程式產生，不能重新判讀');
  // 新聞判讀後只留標題加摘要，重跑會因為內容不完整而判讀錯
  if (post.source === 'news') throw new Error('新聞只保存標題與摘要，不能重新判讀');
  // 活動頁的回報照活動頁排（每 30 分鐘重讀），AI 判讀內文會多出名稱、地點寫法不一樣的同一場
  if (['accupass', 'opentix', 'peatix', 'luma', 'kktix'].includes(post.source)) throw new Error('活動頁的回報照活動頁排，不能重新判讀');
  // 管理者改過的標題：重新判讀後，同一個地點的照樣用
  const { results: manual } = await env.DB.prepare(
    "SELECT DISTINCT place_text, title FROM events WHERE post_id = ? AND title_manual = 1 AND status IN ('upcoming', 'active', 'unlocated')",
  )
    .bind(id)
    .all<{ place_text: string; title: string }>();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ended_reports WHERE event_id IN (SELECT id FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated'))").bind(id),
    env.DB.prepare("DELETE FROM events WHERE post_id = ? AND status IN ('upcoming', 'active', 'unlocated')").bind(id),
  ]);
  const result = await processPost(env, post, now);
  if (manual.length > 0) {
    await env.DB.batch(
      manual.map((m) =>
        env.DB.prepare("UPDATE events SET title = ?, title_manual = 1 WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')").bind(m.title, id, m.place_text),
      ),
    );
  }
  await env.DB.prepare("UPDATE posts SET confirm_state = 'confirmed', confirm_plan = NULL WHERE id = ? AND confirm_state IS NOT NULL").bind(id).run();
  // 公民雷達：重新判讀後地點換了（例如同一件事好幾個地點合成一點），後續進度搬到還在的那一點
  if (moduleOf(post.module) === 'party') await rekeyIssueUpdates(env, id);
  return result;
}

/** 管理者直接改標題：同一則貼文、同一個地點還沒結束的（固定據點的每天時段）都改，回傳改了幾筆 */
export async function setManualTitle(env: Env, eventId: number, title: string, now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT post_id, place_text FROM events WHERE id = ?').bind(eventId).first<{ post_id: string; place_text: string }>();
  if (!ev) return 0;
  const r = await env.DB.prepare(
    "UPDATE events SET title = ?, title_manual = 1, updated_at = ? WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')",
  )
    .bind(title, now, ev.post_id, ev.place_text)
    .run();
  return r.meta.changes ?? 0;
}

/**
 * 管理者改活動的主題（同一則貼文、同一個地點還沒結束的一起改；v1.675 使用者說「政治主題 Open Mic」歸類到講座，
 * v1.753 回報問題的「類型錯誤」也用這個）：存在 extra.topic，雷達、地圖的小圖示、清單的標籤、類型按鈕照這個。
 * 記在 manual_fixes，重新判讀這則貼文照樣用
 */
export async function setTopic(env: Env, eventId: number, topic: string, now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT post_id, place_text FROM events WHERE id = ?').bind(eventId).first<{ post_id: string; place_text: string }>();
  if (!ev) return 0;
  const [r] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE events SET extra = json_set(COALESCE(NULLIF(extra, ''), '{}'), '$.topic', ?), updated_at = ? WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')",
    ).bind(topic, now, ev.post_id, ev.place_text),
    env.DB.prepare(
      `INSERT INTO manual_fixes (post_id, kind, place_key, at_key, topic, created_at) VALUES (?, 'topic', ?, 0, ?, ?)
       ON CONFLICT(post_id, kind, place_key, at_key) DO UPDATE SET topic = excluded.topic, created_at = excluded.created_at`,
    ).bind(ev.post_id, placeKeyOf(ev.place_text), topic, now),
  ]);
  return r.meta.changes ?? 0;
}

/**
 * 管理者改店家類型（v1.795 使用者說樂樂桌遊休閒館改成桌遊、且未豆花改成咖啡甜點）：存在 extra.type（雷達、地圖的小圖示、類型按鈕照這個），
 * 同一則貼文、同一個地點還沒下架的一起改；記在 manual_fixes（kind 'topic'，applyManualFixes 對店家改 type），重新判讀照樣用。
 * 細類（2026-12-03 使用者說餐廳、美容分細類，存在 extra.sub）：sub 給了細類的 key 就改成那個（不是這個雷達新類型的細類不收，當成沒給）；
 * 給 null 或空字串是拿掉；沒給（undefined）照舊，但原本的細類不是新類型的就拿掉。
 * 有給細類（包括拿掉）記下 sub_checked：人看過了，背景自動分細類（storeSubs.ts）不再動它
 */
export async function setStoreType(env: Env, eventId: number, type: string, now: number, sub?: string | null): Promise<number> {
  const ev = await env.DB.prepare('SELECT e.post_id, e.place_text, e.kind, e.extra, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?')
    .bind(eventId)
    .first<{ post_id: string; place_text: string; kind: string; extra?: string | null; module?: string | null }>();
  if (!ev || ev.kind !== 'store') return 0;
  const module = moduleOf(ev.module);
  const given = sub === undefined ? undefined : typeof sub === 'string' && isSubOf(module, type, sub) ? sub : sub === null || sub === '' ? null : undefined;
  const old = parseExtra(ev.extra ?? null)?.sub;
  // 最後的細類：給了照給的；沒給留原本的（還是新類型的細類才留）
  const next = given !== undefined ? given : isSubOf(module, type, old) ? old : null;
  const set = next ? ", '$.sub', ?" : '';
  const checked = given !== undefined ? ", '$.sub_checked', ?" : '';
  const base = "COALESCE(NULLIF(extra, ''), '{}')";
  const extraSql = `json_set(${next ? base : `json_remove(${base}, '$.sub')`}, '$.type', ?${set}${checked})`;
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE events SET extra = ${extraSql}, updated_at = ? WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')`).bind(
      type,
      ...(next ? [next] : []),
      ...(given !== undefined ? [now] : []),
      now,
      ev.post_id,
      ev.place_text,
    ),
    // 細類：選了記 key、選了拿掉記空字串、沒選記 null（之前選過的留著；重新判讀時不是那個類型的細類就照判讀出來的）
    env.DB.prepare(
      `INSERT INTO manual_fixes (post_id, kind, place_key, at_key, topic, sub, created_at) VALUES (?, 'topic', ?, 0, ?, ?, ?)
       ON CONFLICT(post_id, kind, place_key, at_key) DO UPDATE SET topic = excluded.topic, sub = COALESCE(excluded.sub, manual_fixes.sub), created_at = excluded.created_at`,
    ).bind(ev.post_id, placeKeyOf(ev.place_text), type, given === undefined ? null : (given ?? ''), now),
  ]);
  return r.meta.changes ?? 0;
}

/**
 * 市政問題結案、重新開啟（2026-12-10 使用者說政黨雷達的市政問題提供管理員結案，結案後雷達上改成灰階、卡片收在「市政問題結案」）：
 * 照樣留在雷達上，extra.closed_at 記結案的時間（重新開啟拿掉），同一則貼文、同一個地點還沒下架的一起改；
 * 記在 manual_fixes（kind 'closed'，start_at 是結案時間），重新判讀照樣是結案的。只有政黨雷達的市政問題（店家那套）可以
 */
export async function setIssueClosed(env: Env, eventId: number, closed: boolean, now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT e.post_id, e.place_text, e.kind, p.module FROM events e LEFT JOIN posts p ON p.id = e.post_id WHERE e.id = ?')
    .bind(eventId)
    .first<{ post_id: string; place_text: string; kind: string; module?: string | null }>();
  if (!ev || ev.kind !== 'store' || moduleOf(ev.module) !== 'party') return 0;
  const base = "COALESCE(NULLIF(extra, ''), '{}')";
  const where = "post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')";
  const key = placeKeyOf(ev.place_text);
  const [r] = await env.DB.batch(
    closed
      ? [
          env.DB.prepare(`UPDATE events SET extra = json_set(${base}, '$.closed_at', ?), updated_at = ? WHERE ${where}`).bind(now, now, ev.post_id, ev.place_text),
          env.DB.prepare(
            `INSERT INTO manual_fixes (post_id, kind, place_key, at_key, start_at, created_at) VALUES (?, 'closed', ?, 0, ?, ?)
             ON CONFLICT(post_id, kind, place_key, at_key) DO UPDATE SET start_at = excluded.start_at, created_at = excluded.created_at`,
          ).bind(ev.post_id, key, now, now),
        ]
      : [
          env.DB.prepare(`UPDATE events SET extra = json_remove(${base}, '$.closed_at'), updated_at = ? WHERE ${where}`).bind(now, ev.post_id, ev.place_text),
          env.DB.prepare("DELETE FROM manual_fixes WHERE post_id = ? AND kind = 'closed' AND place_key = ?").bind(ev.post_id, key),
        ],
  );
  return r.meta.changes ?? 0;
}

/**
 * 改店家的關鍵字（2026-11-30 使用者說台派雷達回報問題可以增加標籤；回報的人、管理者直接改，其他人送管理者）：
 * extra.tags 整組換掉（可以加也可以拿掉，全部拿掉是空的），同一則貼文、同一個地點還沒下架的一起改；
 * 記在 manual_fixes（kind 'tags'），重新判讀照樣用
 */
export async function setStoreTags(env: Env, eventId: number, tags: string[], now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT post_id, place_text, kind FROM events WHERE id = ?').bind(eventId).first<{ post_id: string; place_text: string; kind: string }>();
  if (!ev || ev.kind !== 'store') return 0;
  const json = JSON.stringify(tags);
  const [r] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE events SET extra = json_set(COALESCE(NULLIF(extra, ''), '{}'), '$.tags', json(?)), updated_at = ? WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')",
    ).bind(json, now, ev.post_id, ev.place_text),
    env.DB.prepare(
      `INSERT INTO manual_fixes (post_id, kind, place_key, at_key, tags, created_at) VALUES (?, 'tags', ?, 0, ?, ?)
       ON CONFLICT(post_id, kind, place_key, at_key) DO UPDATE SET tags = excluded.tags, created_at = excluded.created_at`,
    ).bind(ev.post_id, placeKeyOf(ev.place_text), json, now),
  ]);
  return r.meta.changes ?? 0;
}

/**
 * 台派店家的補充貼文算進台派分數時（管理者直接補充、管理頁按通過），補充那則讀到、店家沒有的標籤補到店家上
 * （2026-12-14 使用者說「補充台派 如果有新的標籤也幫我補進去」）：原本的照順序在前、新的接在後面，總共最多 MAX_TAGS 個；
 * 台派用詞、選舉字照判讀的規則再擋一次、店名的一部分不收（「木木商號」的「商號」；常見詞「咖啡」照收）。有補到才改（setStoreTags：記在 manual_fixes，重新判讀照樣在）。
 * 店家照貼文＋地點找（卡片編號重新判讀會換）；回傳補了哪些
 */
export async function mergeStoreTags(env: Env, postId: string, placeKey: string, add: string[], now: number): Promise<string[]> {
  if (add.length === 0) return [];
  const { results } = await env.DB.prepare("SELECT id, title, place_text, extra FROM events WHERE post_id = ? AND kind = 'store' AND status IN ('upcoming', 'active') ORDER BY id")
    .bind(postId)
    .all<{ id: number; title: string; place_text: string; extra: string | null }>();
  const ev = results.find((r) => placeKeyOf(r.place_text) === placeKey);
  if (!ev) return [];
  const have = stringList(parseExtra(ev.extra)?.tags);
  const added = await newStoreTags(env, have, ev.title, add);
  if (added.length === 0) return [];
  await setStoreTags(env, ev.id, [...have, ...added], now);
  return added;
}

/**
 * 補充貼文讀到的標籤裡，這家店會補上的（mergeStoreTags 的規則：店家沒有的、台派用詞選舉字不收、店名的一部分不收、補到最多 MAX_TAGS 個）。
 * 回報結果先列給回報的人看、拿掉不適合的（2026-12-14 使用者說補上去前讓 user 有機會拿掉不適合的）
 */
export async function newStoreTags(env: Env, have: string[], title: string, add: string[]): Promise<string[]> {
  if (add.length === 0) return [];
  const common = [...MODULE_TAGS.taipai, ...(await adoptedTags(env, 'taipai'))];
  const name = storeKey(title);
  const fresh = storeFeatureTags(cleanTags(add), await allTaipaiWords(env), common).filter((t) => !have.includes(t) && (common.includes(t) || !name.includes(storeKey(t))));
  return fresh.slice(0, Math.max(0, MAX_TAGS - have.length));
}
const stringList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []);

/**
 * 管理者補店家的營業時間（2026-11-29 使用者說市民之夜的店家補上營業時間；資料從 OpenStreetMap 來）：
 * extra 的 hours、open（讀成每週的時段）、hours_from（營業時間是哪裡來的，卡片上寫）；同一則貼文、同一個地點還沒下架的一起改。
 * 讀不懂的營業時間不收（不然雷達不知道有沒有開）。存的是讀好的時段寫回的說明（formatHours），不存原文
 * （2026-11-30 使用者說不要直接貼回報內容，改成可讀性比較高的說明）；回傳改了幾筆和存的說明
 */
export async function setStoreHours(env: Env, eventId: number, hours: string, from: string | null, now: number): Promise<{ changed: number; hours: string }> {
  const ev = await env.DB.prepare('SELECT post_id, place_text, kind FROM events WHERE id = ?').bind(eventId).first<{ post_id: string; place_text: string; kind: string }>();
  if (!ev || ev.kind !== 'store') return { changed: 0, hours };
  // Google 地圖複製的「星期一 休息 星期二 …」也讀得懂（hours.ts joinDayLines）
  const open = parseHours(hours);
  if (!open) throw new Error('看不懂這個營業時間');
  hours = formatHours(open);
  const r = await env.DB.prepare(
    `UPDATE events SET extra = json_set(COALESCE(NULLIF(extra, ''), '{}'), '$.hours', ?, '$.open', json(?), '$.hours_from', ?), updated_at = ?
      WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')`,
  )
    .bind(hours, JSON.stringify(open), from, now, ev.post_id, ev.place_text)
    .run();
  return { changed: r.meta.changes ?? 0, hours };
}

/**
 * 從雷達下架：scope = 'post' 整則貼文的；'event' 只有這一則（固定據點連同同一個地點的每天時段）。回傳下架幾筆
 */
export async function takeDown(env: Env, eventId: number, scope: 'event' | 'post', reason: string, now: number): Promise<number> {
  const ev = await env.DB.prepare('SELECT id, post_id, title, place_text, spot, start_at, end_at FROM events WHERE id = ?')
    .bind(eventId)
    .first<{ id: number; post_id: string; title: string; place_text: string; spot: number; start_at: number; end_at: number }>();
  if (!ev) return 0;
  // 車掃的一站：時間表、路線也拿掉這一站
  if (scope === 'event' && !ev.spot) {
    const r = await removeRouteStop(env, ev.post_id, ev.title, { from: ev.start_at, to: ev.end_at }, now);
    if (r.stops > 0) return r.events;
  }
  const live = "status IN ('upcoming', 'active', 'unlocated')";
  const r =
    scope === 'post'
      ? await env.DB.prepare(`UPDATE events SET status = 'ended', ended_reason = ?, updated_at = ? WHERE post_id = ? AND ${live}`).bind(reason, now, ev.post_id).run()
      : ev.spot
        ? await env.DB.prepare(`UPDATE events SET status = 'ended', ended_reason = ?, updated_at = ? WHERE post_id = ? AND place_text = ? AND ${live}`).bind(reason, now, ev.post_id, ev.place_text).run()
        : await env.DB.prepare(`UPDATE events SET status = 'ended', ended_reason = ?, updated_at = ? WHERE id = ? AND ${live}`).bind(reason, now, ev.id).run();
  return r.meta.changes ?? 0;
}

/**
 * 管理者把同一件事的幾個市政問題合成一個點（2026-12-13 使用者說公民雷達的遮陽傘是同一個問題、合成一個點，點放在最主要的地點；
 * 新判讀的照 party.ts 的規則自己合，這個給已經放上雷達、分成好幾點的）。
 * 留 keepId 那一點，其他點的地點（和它們的其他地點）寫進留下那一點的 extra.more_places，其他點下架（ended_reason merged），
 * 附在其他點的後續進度搬到留下的那一點；title 有給一起改標題（管理者改的標題）。
 * 別則貼文的點（2026-12-14 使用者說營養午餐那兩則也合成一個點，是兩則貼文）：那則貼文變成留下那一點的一則後續進度（標題用它原本的標題、連到它的原文），
 * 它自己的後續進度也搬過來
 */
export async function mergeIssues(env: Env, keepId: number, ids: number[], title: string | null, now: number): Promise<{ kept: number; merged: number; morePlaces: string[]; movedUpdates: number }> {
  const all = [...new Set([keepId, ...ids])];
  const { results: rows } = await env.DB.prepare(
    `SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.extra, p.module, p.permalink, p.username, p.posted_at FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.id IN (${all.map(() => '?').join(',')}) AND e.status IN ('upcoming', 'active')`,
  )
    .bind(...all)
    .all<{ id: number; post_id: string; kind: string; title: string; place_text: string; extra: string | null; module: string | null; permalink: string | null; username: string | null; posted_at: number }>();
  const keep = rows.find((r) => r.id === keepId);
  if (!keep) throw new Error('找不到要留下的那一點，可能已經下架了');
  const others = rows.filter((r) => r.id !== keepId);
  if (others.length === 0 || others.length !== all.length - 1) throw new Error('要合併的點有的找不到（可能已經下架了）');
  if (rows.some((r) => moduleOf(r.module) !== 'party' || r.kind !== 'store')) throw new Error('只能合併公民雷達的市政問題');
  const moreOf = (extra: string | null): string[] => {
    const v = parseExtra(extra)?.more_places;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  };
  const more = otherPlaces([...moreOf(keep.extra), ...others.flatMap((o) => [o.place_text, ...moreOf(o.extra)])], keep.place_text);
  const extra = { ...(parseExtra(keep.extra) ?? {}), more_places: more };
  await env.DB.batch([
    env.DB.prepare('UPDATE events SET extra = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(extra), now, keepId),
    env.DB.prepare(`UPDATE events SET status = 'ended', ended_reason = 'merged', updated_at = ? WHERE id IN (${others.map(() => '?').join(',')})`).bind(now, ...others.map((o) => o.id)),
  ]);
  if (title) await setManualTitle(env, keepId, title, now);
  const to = { postId: keep.post_id, placeText: keep.place_text, eventId: keepId, issueTitle: title ?? keep.title };
  let movedUpdates = 0;
  // 別則貼文的點：那則貼文當成一則後續進度（同一則貼文的點不用，原文就是同一則），它的後續進度也搬過來
  for (const postId of [...new Set(others.filter((o) => o.post_id !== keep.post_id).map((o) => o.post_id))]) {
    const o = others.find((x) => x.post_id === postId)!;
    await addMergedPost(env, to, { postId, title: o.title, permalink: o.permalink, username: o.username, postedAt: o.posted_at }, now);
    movedUpdates += await moveIssueUpdates(env, postId, to);
  }
  movedUpdates += await rekeyIssueUpdates(env, keep.post_id);
  return { kept: keepId, merged: others.length, morePlaces: more, movedUpdates };
}

/**
 * 台派雷達重複的店家合成一家（2026-12-25 使用者說 OA咖啡、參拾捌號咖啡、杏源咖啡各有兩筆，都合併）：留 keepId 那一家（店名、地點、營業時間照它的），
 * 其他家的貼文、和它們審核通過的補充貼文都算進留下那家的台派分數，標籤照補充貼文的規則補上，然後下架（ended_reason merged）。
 * 搬了哪些補充貼文記在下架那一筆的 extra.merged_to，要還原照著搬回去。dry 只回傳會怎樣，不寫進去
 */
export async function mergeStores(env: Env, keepId: number, ids: number[], dry: boolean, now: number): Promise<{ kept: number; title: string; merged: number[]; posts: string[]; movedSupports: number[]; tagsAdded: string[]; score: number; dry: boolean }> {
  const all = [...new Set([keepId, ...ids])];
  const { results: rows } = await env.DB.prepare(
    `SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.extra, p.module, p.permalink, p.username, p.posted_at, p.text FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.id IN (${all.map(() => '?').join(',')}) AND e.status IN ('upcoming', 'active')`,
  )
    .bind(...all)
    .all<{ id: number; post_id: string; kind: string; title: string; place_text: string; extra: string | null; module: string | null; permalink: string | null; username: string | null; posted_at: number; text: string | null }>();
  const keep = rows.find((r) => r.id === keepId);
  if (!keep) throw new Error('找不到要留下的那一家，可能已經下架了');
  const others = rows.filter((r) => r.id !== keepId);
  if (others.length === 0 || others.length !== all.length - 1) throw new Error('要合併的店家有的找不到（可能已經下架了）');
  if (rows.some((r) => moduleOf(r.module) !== 'taipai' || r.kind !== 'store' || isPlanStop(r.extra))) throw new Error('只能合併台派雷達的店家');
  const supportsAt = async (r: { post_id: string; place_text: string }): Promise<Array<{ id: number; support_id: string }>> =>
    (
      await env.DB.prepare("SELECT id, support_id FROM taipai_supports WHERE post_id = ? AND place_key = ? AND status IN ('pending', 'approved') ORDER BY id")
        .bind(r.post_id, placeKeyOf(r.place_text))
        .all<{ id: number; support_id: string }>()
    ).results;
  const keepKey = placeKeyOf(keep.place_text);
  const had = await supportsAt(keep);
  // 同一則貼文只算一次：留下那家原本的貼文、已經補充過的不再加
  const counted = new Set([keep.post_id, ...had.map((s) => s.support_id)]);
  const posts: string[] = [];
  const movedSupports: number[] = [];
  const writes: D1PreparedStatement[] = [];
  for (const o of others) {
    const moved: number[] = [];
    for (const s of await supportsAt(o)) {
      if (counted.has(s.support_id)) continue;
      counted.add(s.support_id);
      moved.push(s.id);
      writes.push(env.DB.prepare('UPDATE taipai_supports SET post_id = ?, place_key = ?, event_id = ?, store_title = ? WHERE id = ?').bind(keep.post_id, keepKey, keepId, keep.title, s.id));
    }
    movedSupports.push(...moved);
    if (o.permalink && !counted.has(o.post_id)) {
      counted.add(o.post_id);
      posts.push(o.post_id);
      writes.push(
        env.DB.prepare(
          `INSERT INTO taipai_supports (post_id, place_key, event_id, store_title, support_id, permalink, username, text, word, posted_at, status, device, ip, created_at, reviewed_at, tags, unsure)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'approved', NULL, NULL, ?, ?, ?, NULL)`,
        ).bind(keep.post_id, keepKey, keepId, keep.title, o.post_id, o.permalink, o.username, [...(o.text ?? '')].slice(0, 1000).join('') || null, o.posted_at, now, now, JSON.stringify(tagsOf(o.extra))),
      );
    }
    writes.push(
      env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = 'merged', extra = json_set(COALESCE(NULLIF(extra, ''), '{}'), '$.merged_to', json(?)), updated_at = ? WHERE id = ?").bind(JSON.stringify({ id: keepId, supports: moved }), now, o.id),
    );
  }
  writes.push(env.DB.prepare('UPDATE events SET updated_at = ? WHERE id = ?').bind(now, keepId));
  const have = tagsOf(keep.extra);
  const tagsAdded = await newStoreTags(env, have, keep.title, others.flatMap((o) => tagsOf(o.extra)));
  if (!dry) {
    await env.DB.batch(writes);
    if (tagsAdded.length > 0) await setStoreTags(env, keepId, [...have, ...tagsAdded], now);
  }
  return { kept: keepId, title: keep.title, merged: others.map((o) => o.id), posts, movedSupports, tagsAdded, score: 1 + had.length + movedSupports.length + posts.length, dry };
}

/**
 * 還原合併（2026-12-15 使用者說把合併的市政問題還原）：ids 是當初併進 keepId、已經下架（ended_reason merged）的點，放回雷達（編號、標題、結案照舊）。
 * 留下的那一點拿掉它們的地點、拿掉合併時自動加的那則後續進度（addMergedPost）；合併時搬走的後續進度沒記原本是誰的，
 * 由 updates 指定（{ 點的編號: [後續進度的編號] }），沒指定的留在原地。先全部檢查過才一次寫進去，有一筆不對就都不動
 */
export async function unmergeIssues(env: Env, keepId: number, ids: number[], updates: Record<number, number[]>, now: number): Promise<{ kept: number; restored: number[]; morePlaces: string[]; movedUpdates: number; removedUpdates: number }> {
  const back = [...new Set(ids)].filter((id) => id !== keepId);
  if (back.length === 0) throw new Error('沒有要還原的點');
  const all = [keepId, ...back];
  const { results: rows } = await env.DB.prepare(
    `SELECT e.id, e.post_id, e.kind, e.title, e.place_text, e.extra, e.status, e.ended_reason, e.end_at, p.module FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id IN (${all.map(() => '?').join(',')})`,
  )
    .bind(...all)
    .all<{ id: number; post_id: string; kind: string; title: string; place_text: string; extra: string | null; status: string; ended_reason: string | null; end_at: number; module: string | null }>();
  const keep = rows.find((r) => r.id === keepId && (r.status === 'upcoming' || r.status === 'active'));
  if (!keep) throw new Error('找不到留下的那一點，可能已經下架了');
  const others = back.map((id) => rows.find((r) => r.id === id));
  if (!others.every((o) => o !== undefined && o.status === 'ended' && o.ended_reason === 'merged' && o.end_at > now)) throw new Error('要還原的點有的不是合併下架的');
  if (rows.some((r) => moduleOf(r.module) !== 'party' || r.kind !== 'store')) throw new Error('只能還原公民雷達的市政問題');
  const restored = others as Array<(typeof rows)[number]>;
  // 後續進度要還給誰：都要還在留下的那一點上，同一則不能還給兩個點
  const moves = Object.entries(updates).flatMap(([id, list]) => list.map((u) => ({ to: restored.find((o) => o.id === Number(id)), u })));
  if (moves.some((m) => !m.to)) throw new Error('後續進度只能還給這次還原的點');
  const uids = moves.map((m) => m.u);
  if (new Set(uids).size !== uids.length) throw new Error('同一則後續進度不能還給兩個點');
  const keepKey = placeKeyOfIssue(keep.place_text);
  if (uids.length > 0) {
    const { results: found } = await env.DB.prepare(`SELECT id FROM issue_updates WHERE post_id = ? AND place_key = ? AND id IN (${uids.map(() => '?').join(',')})`)
      .bind(keep.post_id, keepKey, ...uids)
      .all<{ id: number }>();
    if (found.length !== uids.length) throw new Error('有的後續進度不在留下的那一點上');
  }
  const moreOf = (extra: string | null): string[] => otherPlaces(parseExtra(extra)?.more_places, null);
  const gone = new Set(restored.flatMap((o) => [...otherPlaces([o.place_text], null), ...moreOf(o.extra)]).map(placeKeyOfIssue));
  const more = moreOf(keep.extra).filter((p) => !gone.has(placeKeyOfIssue(p)));
  const { more_places: _old, ...rest } = parseExtra(keep.extra) ?? {};
  const extra = more.length > 0 ? { ...rest, more_places: more } : rest;
  // 合併時自動加的那則（那則貼文自己）：沒有內文、不是別人新增的；要還給點的不刪
  const codes = [...new Set(restored.filter((o) => o.post_id !== keep.post_id).map((o) => issuePostCode(o.post_id) ?? o.post_id))];
  const res = await env.DB.batch([
    env.DB.prepare('UPDATE events SET extra = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(extra), now, keepId),
    env.DB.prepare(
      `UPDATE events SET status = CASE WHEN start_at <= ? THEN 'active' ELSE 'upcoming' END, ended_reason = NULL, updated_at = ? WHERE ended_reason = 'merged' AND id IN (${back.map(() => '?').join(',')})`,
    ).bind(now, now, ...back),
    ...moves.map(({ to, u }) =>
      env.DB.prepare('UPDATE issue_updates SET post_id = ?, place_key = ?, event_id = ?, issue_title = ? WHERE id = ?').bind(to!.post_id, placeKeyOfIssue(to!.place_text), to!.id, to!.title, u),
    ),
    ...codes.map((code) => env.DB.prepare('DELETE FROM issue_updates WHERE post_id = ? AND place_key = ? AND code = ? AND text IS NULL AND device IS NULL').bind(keep.post_id, keepKey, code)),
  ]);
  return { kept: keepId, restored: back, morePlaces: more, movedUpdates: moves.length, removedUpdates: res.slice(2 + moves.length).reduce((n, x) => n + (x.meta.changes ?? 0), 0) };
}

/** 職缺沒寫工作期間時，在雷達上留幾天；有寫也最多留到發文後幾天（貼文最多存 30 天） */
/** 職缺沒寫工作期間時留幾天、最多留幾天：狗狗陪伴（寵物友善的照顧寵物）14、30 天，找工作 30、60 天（使用者定的） */
const JOB_DAYS: Record<'dog' | 'work', { default: number; max: number }> = { dog: { default: 14, max: 30 }, work: { default: 30, max: 60 } };
/** 單次的職缺最多連續幾天（v1.617：其他雷達只收單次的，沒寫哪天、超過這麼多天的算長期，不放上雷達） */
const ONE_OFF_DAYS = 7;
/** 長期的不收：PlanItem 的 group 從這裡開始編（不跟判讀出來的那幾筆撞號） */
const LONG_TERM_GROUP = 1000;

/** 「2026-11-30」台北時間那天 00:00 */
export const taipeiDayOf = (d: string | null | undefined): number | null => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00+08:00`) / 1000 : null);

/**
 * 寵物友善的照顧寵物（原本的狗狗陪伴）、找工作：每個工作地點一筆。從發文開始就算「徵才中」，到工作期間最後一天結束（沒寫就留 days.default 天，最多 days.max 天），
 * 工作期間、每天時段、薪資、雇主、怎麼應徵、防詐提醒放在 extra
 */
async function planJobs(env: Env, post: PostRow, jobs: ExtractedEvent[], now: number, days: { default: number; max: number }, located: Array<Located | undefined> = [], groupFrom = 0): Promise<PlanItem[]> {
  const items: PlanItem[] = [];
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  for (const [i, ex] of jobs.entries()) {
    const group = groupFrom + i;
    if (ex.confidence < MIN_CONFIDENCE) {
      items.push({ group, plan: null, reason: 'low_confidence' });
      continue;
    }
    const job = ex.job ?? { role: 'hire' as const, work_from: null, work_to: null, slots: [], pay: null, employer: null, contact: null, requirements: null };
    // 只收單次的（v1.617）：要寫哪天開始做，最多連續 ONE_OFF_DAYS 天；沒寫哪天（長期徵人、求職）、做好幾週的不收
    const from = taipeiDayOf(job.work_from);
    const to = taipeiDayOf(job.work_to);
    const draft = draftOf(ex, { ...ex.extra, ...job });
    if (from === null || (to !== null && to - from >= ONE_OFF_DAYS * DAY_SEC)) {
      items.push({ group, plan: null, reason: 'long_term', ...(from === null ? draft : {}) });
      continue;
    }
    const start = Math.min(post.posted_at, now);
    const lastDay = taipeiDayOf(job.work_to) ?? taipeiDayOf(job.work_from);
    const end = Math.min(lastDay !== null ? lastDay + DAY_SEC : post.posted_at + days.default * DAY_SEC, post.posted_at + days.max * DAY_SEC);
    if (end <= now) {
      items.push({ group, plan: null, reason: 'already_over', start, end });
      continue;
    }
    const placeQuery = ex.place_query ?? ex.place_text;
    const placeText = ex.place_text ?? ex.place_query;
    if (!placeQuery || !placeText) {
      items.push({ group, plan: null, reason: 'no_place', ...draft });
      continue;
    }
    // 修改表單：標了位置、地點沒改的照那個位置
    const { point, approxArea } = located[i] ?? (await locateOrCity(env, placeQuery, placeText, ex.place_text, deadline));
    items.push({
      group,
      reason: 'planned',
      plan: {
        kind: 'job',
        title: ex.title,
        item: job.pay,
        start_at: start,
        end_at: end,
        place_text: placeText,
        place_query: placeQuery,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        confidence: ex.confidence,
        all_day: false,
        spot: false,
        approx_area: approxArea,
        end_open: lastDay === null,
        until_open: false,
        weekdays: null,
        tz: null,
        extra: JSON.stringify({ ...job, risks: jobRisks(job, post.text), ...(Array.isArray(ex.extra?.tags) ? { tags: ex.extra.tags } : {}) }),
      },
    });
  }
  return items;
}

/** 定位；只寫到縣市（「台中市區」）的刊登常這樣寫：放在縣市中心、標成約略位置 */
export async function locateOrCity(env: Env, placeQuery: string, placeText: string, rawText: string | null, deadline: number): Promise<Located> {
  const loc = await locatePlaceForEvent(env, placeQuery, rawText, deadline);
  if (loc.point) return loc;
  const city = cityLevel(placeQuery) ?? cityLevel(placeText);
  const p = city ? await geocode(env, city) : null;
  return p && city ? { point: p, approxArea: city } : loc;
}

/**
 * 刊登（不是場次）的角色，沒寫確切時間時在雷達上留幾天：
 * 找臨打（羽球臨打）7 天、網友推薦（美食品味）14 天、揪團吃飯 3 天
 */
const POSTING_DAYS: Record<string, number> = { seek: 7, recommend: 14, meetup: 3 };

/**
 * 刊登（找臨打、網友推薦、揪團吃飯）：從發文開始就算刊登中；寫了約的時段（想打、約吃飯）就到那個時段結束，
 * 沒寫留 POSTING_DAYS 天。約的時段放在 extra 的 play_at、play_end
 */
async function planPostings(env: Env, post: PostRow, list: ExtractedEvent[], now: number, groupFrom: number, located: Array<Located | undefined> = []): Promise<PlanItem[]> {
  const items: PlanItem[] = [];
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  for (const [i, ex] of list.entries()) {
    const group = groupFrom + i;
    if (ex.confidence < MIN_CONFIDENCE) {
      items.push({ group, plan: null, reason: 'low_confidence' });
      continue;
    }
    const playAt = parseIsoToUnix(ex.start_at);
    const playEnd = playAt !== null ? (parseIsoToUnix(ex.end_at) ?? playAt + 3 * 3600) : null;
    const start = Math.min(post.posted_at, now);
    const end = playEnd ?? post.posted_at + (POSTING_DAYS[String(ex.extra?.role)] ?? 7) * DAY_SEC;
    if (end <= now) {
      items.push({ group, plan: null, reason: 'already_over', start: playAt ?? start, end });
      continue;
    }
    const placeQuery = ex.place_query ?? ex.place_text;
    const placeText = ex.place_text ?? ex.place_query;
    if (!placeQuery || !placeText) {
      items.push({ group, plan: null, reason: 'no_place', ...draftOf(ex) });
      continue;
    }
    const { point, approxArea } = located[i] ?? (await locateOrCity(env, placeQuery, placeText, ex.place_text, deadline));
    items.push({
      group,
      reason: 'planned',
      plan: {
        kind: ex.kind,
        title: ex.title,
        // 找臨打的卡片寫程度，其他寫吃什麼
        item: ex.kind === 'session' ? ((ex.extra?.level as string | null | undefined) ?? null) : ex.item,
        start_at: start,
        end_at: end,
        place_text: placeText,
        place_query: placeQuery,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        confidence: ex.confidence,
        all_day: false,
        spot: false,
        approx_area: approxArea,
        end_open: playEnd === null,
        until_open: false,
        weekdays: null,
        tz: null,
        extra: JSON.stringify({ ...ex.extra, play_at: playAt, play_end: playAt !== null ? playEnd : null }),
      },
    });
  }
  return items;
}

/**
 * 台派雷達、書店雷達的店家：從現在起顯示 STORE_DAYS 天（不是單次的，沒有開始、結束時間）；營業時間放在 extra（hours.ts 讀成每週的時段），
 * 雷達照這個標營業中、休息中。查不到門牌退到鄉鎮區（約略位置），回報的人可以在雷達上標
 */
async function planStores(env: Env, list: ExtractedEvent[], now: number, groupFrom: number, located: Array<Located | undefined> = []): Promise<PlanItem[]> {
  const items: PlanItem[] = [];
  const deadline = Date.now() + ADDRESS_BUDGET_MS;
  for (const [i, ex] of list.entries()) {
    const group = groupFrom + i;
    const placeQuery = ex.place_query ?? ex.place_text;
    const placeText = ex.place_text ?? ex.place_query;
    if (ex.confidence < MIN_CONFIDENCE) {
      // 不確定是哪一家，常是因為沒寫地點：讀到的留給補充資料的表單。只有店名時地點是拿店名去查的（taipai.ts），表單的地點空著
      // （2026-12-20 貼個人頁沒寫地址的，以前整筆丟掉、結果是空白的）
      const { draft } = draftOf(ex);
      items.push({ group, plan: null, reason: 'low_confidence', draft: draft.place === ex.title ? { ...draft, place: '' } : draft });
      continue;
    }
    if (!placeQuery || !placeText) {
      items.push({ group, plan: null, reason: 'no_place', storeTitle: ex.title, ...draftOf(ex) });
      continue;
    }
    const loc = located[i] ?? (await locateOrCity(env, placeQuery, placeText, ex.place_text, deadline));
    const { point, approxArea } = loc;
    items.push({
      group,
      reason: 'planned',
      plan: {
        kind: 'store',
        title: ex.title,
        item: null,
        start_at: now,
        end_at: now + STORE_DAYS * DAY_SEC,
        place_text: placeText,
        place_query: placeQuery,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        confidence: ex.confidence,
        all_day: false,
        spot: false,
        approx_area: approxArea,
        end_open: true,
        until_open: false,
        weekdays: null,
        ...storeAbroad(loc, placeText, placeQuery),
        extra: JSON.stringify(ex.extra ?? {}),
      },
    });
  }
  return items;
}

/**
 * 寵物友善（2026-12-03 使用者說狗狗陪伴改成寵物友善）：同一則貼文可能有店家、活動、照顧寵物、協尋送養，各照各的排。
 * 每一種的 group 各從不同的號碼開始（店家 0、照顧寵物 100、活動 200、協尋送養 300），預覽合併同一個地點的時段時不會混在一起
 */
async function planPets(env: Env, post: PostRow, events: ExtractedEvent[], text: string, now: number, profileHint: string | null): Promise<PlanItem[]> {
  const of = (kind: EventKind): ExtractedEvent[] => events.filter((e) => e.kind === kind);
  const stores = of('store');
  const items: PlanItem[] = [];
  if (stores.length > 0) {
    // 跟台派、書店雷達一樣：沒給帳號簡介時，判讀說「從簡介讀的」不算；回報的人、管理者改過的位置、類型、關鍵字重新判讀照樣用
    if (!profileHint) for (const e of stores) delete e.extra?.from_profile;
    const fixes = await manualFixesOf(env, post.id);
    const located = stores.map((ex) => {
      const fix = applyManualFixes(ex, fixes, 'dog');
      return fix.point ? { point: fix.point, approxArea: null } : undefined;
    });
    items.push(...(await planStores(env, stores, now, 0, located)));
  }
  const jobs = of('job');
  if (jobs.length > 0) items.push(...(await planJobs(env, post, jobs, now, JOB_DAYS.dog, [], 100)));
  const acts = of('activity');
  if (acts.length > 0) items.push(...(await planOneOffs(env, post, acts, text, now, 200, 'dog')));
  const notices = of('notice');
  // 模型常把付款的 Line Pay 當成用 LINE 聯絡：貼文只有 Line Pay 的不算
  if (!/(?:line|賴)(?!\s*pay)/i.test(text)) for (const e of notices) if (e.extra?.contact === 'line') e.extra.contact = null;
  if (notices.length > 0) items.push(...(await planNotices(env, post, notices, now, 300)));
  return items;
}

/** 走失協尋、撿到留 14 天，送養留 30 天（2026-12-03 使用者說的） */
export const NOTICE_DAYS: Record<string, number> = { lost: 14, found: 14, adopt: 30 };
const DISTRICT_RE = /([\u4e00-\u9fff]{1,2}[區鄉鎮])/;

/** 走失協尋、送養標在哪一區：「臺北市大安區」；只看得出縣市的是縣市，都看不出是 null。只寫區沒寫縣市的，全台只有一個同名區才補上縣市 */
export async function noticeArea(env: Env, placeQuery: string | null, placeText: string | null): Promise<string | null> {
  const area = adminArea(placeQuery, placeText);
  if (area) return area;
  for (const s of [placeQuery, placeText]) {
    const d = DISTRICT_RE.exec(s ?? '')?.[1];
    const city = d ? await cityOfDistrict(env, d).catch(() => null) : null;
    if (d && city) return `${city}${d}`;
  }
  return cityLevel(placeQuery) ?? cityLevel(placeText);
}

/**
 * 寵物友善的走失協尋、撿到、送養（2026-12-03）：位置只標到區（保護隱私，不管貼文、表單寫了多詳細、標了哪裡），地點文字也只寫區。
 * 從發文開始顯示，走失、撿到留 14 天，送養留 30 天；貼文已經寫找到了、送出去了的不收（already_over）
 */
export async function planNotices(env: Env, post: PostRow, list: ExtractedEvent[], now: number, groupFrom: number): Promise<PlanItem[]> {
  const items: PlanItem[] = [];
  for (const [i, ex] of list.entries()) {
    const group = groupFrom + i;
    if (ex.confidence < MIN_CONFIDENCE) {
      items.push({ group, plan: null, reason: 'low_confidence' });
      continue;
    }
    const start = Math.min(post.posted_at, now);
    const end = post.posted_at + (NOTICE_DAYS[String(ex.extra?.role)] ?? NOTICE_DAYS.lost) * DAY_SEC;
    if (end <= now || PET_ENDED_RE.test(post.text)) {
      items.push({ group, plan: null, reason: 'already_over', start, end });
      continue;
    }
    const area = await noticeArea(env, ex.place_query, ex.place_text);
    if (!area) {
      items.push({ group, plan: null, reason: 'no_place', ...draftOf(ex) });
      continue;
    }
    const point = await geocode(env, area);
    items.push({
      group,
      reason: 'planned',
      plan: {
        kind: 'notice',
        title: ex.title,
        item: ex.item,
        start_at: start,
        end_at: end,
        place_text: area,
        place_query: area,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        confidence: ex.confidence,
        all_day: false,
        spot: false,
        approx_area: area,
        end_open: false,
        until_open: false,
        weekdays: null,
        tz: null,
        extra: JSON.stringify(ex.extra ?? {}),
      },
    });
  }
  return items;
}

/** 線上活動（2026-12-08 使用者說支援沒有地點、只有線上的活動）：extra.online，沒有位置 */
export function isOnline(extra: string | Record<string, unknown> | null | undefined): boolean {
  const x = typeof extra === 'string' || extra == null ? parseExtra(extra) : extra;
  return x?.online === true;
}

/** 景點規劃的一站（2026-12-08，extra.plan = { title, n }）：不跟雷達上的景點、店家比重複，別人回報同一個景點也不算跟這一站重複 */
export function isPlanStop(extra: string | Record<string, unknown> | null | undefined): boolean {
  const x = typeof extra === 'string' || extra == null ? parseExtra(extra) : extra;
  const plan = x?.plan as { title?: unknown; n?: unknown } | undefined;
  return !!plan && typeof plan === 'object' && typeof plan.title === 'string' && typeof plan.n === 'number';
}

/**
 * 景點規劃的後續貼文（2026-12-08 使用者說後續還有貼文可以用補充的方式加進去；選了同一個帳號發的誰都可以直接加、只從規劃卡片的按鈕加）：
 * 規劃現在在雷達上的每一站（規劃第一則貼文的，和 extra.plan.of 是它的後續貼文的），名稱、最後一站是第幾站、發文的帳號。
 * except：算的時候不算這則（後續貼文自己）。規劃整個不在雷達上了是 null
 */
export interface PlanInfo {
  root: string;
  title: string;
  maxN: number;
  username: string | null;
  /** 規劃有哪些貼文（第一則和後續的） */
  posts: string[];
}
export async function planInfo(env: Env, root: string, except: string | null = null): Promise<PlanInfo | null> {
  const rows = await env.DB.prepare("SELECT post_id, extra FROM events WHERE kind = 'store' AND status IN ('upcoming', 'active') AND (post_id = ? OR extra LIKE ?)")
    .bind(root, `%"of":"${root}"%`)
    .all<{ post_id: string; extra: string | null }>();
  let title: string | null = null;
  let maxN = 0;
  const posts = new Set<string>();
  for (const r of rows.results ?? []) {
    if (r.post_id === except) continue;
    const p = parseExtra(r.extra)?.plan as { title?: unknown; n?: unknown; of?: unknown } | undefined;
    if (!p || typeof p.title !== 'string' || typeof p.n !== 'number') continue;
    if ((typeof p.of === 'string' ? p.of : r.post_id) !== root) continue;
    // 名稱照第一則貼文的（後續的一樣是這個名稱）
    if (title === null || r.post_id === root) title = p.title;
    maxN = Math.max(maxN, p.n);
    posts.add(r.post_id);
  }
  if (title === null) return null;
  const user = await env.DB.prepare('SELECT username FROM posts WHERE id = ?').bind(root).first<{ username: string | null }>();
  return { root, title, maxN, username: user?.username ?? null, posts: [...posts] };
}
/** 後續貼文的每一站（店家那套）照順序接在規劃最後一站後面編號，記是哪個規劃 */
export function attachToPlan(items: PlanItem[], info: Pick<PlanInfo, 'root' | 'title' | 'maxN'>): PlanItem[] {
  let n = info.maxN;
  return items.map((it) => {
    if (!it.plan || it.plan.kind !== 'store') return it;
    const extra = parseExtra(it.plan.extra) ?? {};
    return { ...it, plan: { ...it.plan, extra: JSON.stringify({ ...extra, plan: { title: info.title, n: ++n, of: info.root } }) } };
  });
}
/** 判讀後續貼文時接在貼文後面給 AI 看：是哪個規劃的後續、每一站都要列 */
export function followHint(title: string): string {
  return `【景點規劃的後續貼文】這則是同一個帳號的景點規劃「${title}」的後續貼文：貼文寫到要去的每一站都要列（is_event 為 true），照走的順序；咖啡、餐廳、小吃、商店也算一站，住宿不列。plan_title 寫「${title}」。`;
}

/** 雷達上的一家店（比對同一家店用）：username 是放上雷達的那則貼文的帳號 */
interface RadarStore {
  id: number;
  title: string;
  lat: number | null;
  lng: number | null;
  username: string | null;
}
type LatLng = { lat: number; lng: number };

/** 同一個雷達上的店家（景點規劃的一站不算），不算這則貼文自己的；near 給了只找那裡約 150 m 內的 */
async function radarStores(env: Env, postId: string, module: ModuleId, near?: LatLng): Promise<RadarStore[]> {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.title, e.lat, e.lng, p.username FROM events e JOIN posts p ON p.id = e.post_id
     WHERE e.status IN ('upcoming', 'active') AND e.kind = 'store' AND (e.extra IS NULL OR e.extra NOT LIKE '%"plan":{%')
       AND e.post_id != ? AND p.module = ?${near ? ' AND e.lat BETWEEN ? AND ? AND e.lng BETWEEN ? AND ?' : ''} ORDER BY e.id LIMIT 2000`,
  )
    .bind(postId, module, ...(near ? [near.lat - DUP_DEG, near.lat + DUP_DEG, near.lng - DUP_DEG, near.lng + DUP_DEG] : []))
    .all<RadarStore>();
  return results;
}

const within = (r: { lat: number | null; lng: number | null }, at: LatLng, deg: number): boolean => r.lat !== null && r.lng !== null && Math.abs(r.lat - at.lat) <= deg && Math.abs(r.lng - at.lng) <= deg;

/** 好幾家的時候用最近的；不知道位置（at 是 null）就用最早放上雷達的 */
function nearestStore(stores: RadarStore[], at: LatLng | null): RadarStore | null {
  const away = (r: RadarStore): number => (at && r.lat !== null && r.lng !== null ? Math.hypot(r.lat - at.lat, r.lng - at.lng) : Infinity);
  return stores.reduce<RadarStore | null>((best, r) => (best === null || away(r) < away(best) ? r : best), null);
}

/** 店名一樣（只差大小寫、空白、符號、臺台）；一個包含另一個的不算（「索菲烤布蕾」和「索菲烤布蕾－景美店」是兩家分店） */
const exactStoreName = (a: string, b: string): boolean => {
  const k = storeKey(a);
  return [...k].length >= 2 && k === storeKey(b);
};

/**
 * 台派雷達：兩個店名都寫了同一個分店，前面一個是另一個的開頭（「牛下來 寧夏店」和「牛下來牛滷飯店 寧夏店」），是同一家
 * （2026-12-25 使用者說牛下來沒有判讀出重複：誰也不包含誰）。分店名要用空白、括號、「－」隔開，才知道從哪裡開始；有一邊隔開就好
 */
export function sameBranch(a: string, b: string): boolean {
  const branch = (t: string): string => storeKey(/[\s(（|｜·・\-－–—]([^\s()（）|｜·・\-－–—]{1,8}店)[)）]?\s*$/.exec(t.trim())?.[1] ?? '');
  const [x, y] = [storeKey(a), storeKey(b)];
  return [branch(a), branch(b)].some((k) => {
    if (!k || !x.endsWith(k) || !y.endsWith(k)) return false;
    const [short, long] = [x.slice(0, -k.length), y.slice(0, -k.length)].sort((p, q) => p.length - q.length);
    return brandLong(short) && long.startsWith(short);
  });
}
/** 店名夠不夠長，可以只看開頭認出是同一家：4 個字，或 3 個中文字（「牛下來」；「厝邊」「CUP」不夠） */
const brandLong = (k: string): boolean => [...k].length >= NAME_ONLY_MIN || /^\p{Script=Han}{3}$/u.test(k);
/** 台派雷達，不比位置也算同一家的：店名一樣，或同一個分店 */
const sameTitle = (a: string, b: string): boolean => exactStoreName(a, b) || sameBranch(a, b);
/** 台派雷達的 sameStoreName：3 個中文字的店名，另一個以它開頭也算（「牛下來」和「牛下來牛滷飯店 寧夏店」）；景點不行（「大稻埕」和「大稻埕戲苑」） */
export function sameTaipaiName(a: string, b: string): boolean {
  if (sameStoreName(a, b) || sameBranch(a, b)) return true;
  const [short, long] = [storeKey(a), storeKey(b)].sort((p, q) => p.length - q.length);
  return brandLong(short) && long.startsWith(short);
}

/**
 * 台派雷達：地點跟店名一起看（2026-12-25 使用者說的）。位置在附近（約 500 m：貼文常常只寫「寧夏夜市」，離店家 250 m）時店名不用整個包含：
 * 拿掉通用的字之後一樣（「杏源咖啡」和「杏源珈琲 Sing yuan coffee」），或開頭 3 個中文字一樣（「牛下來滷肉飯」和「牛下來牛滷飯店」）；
 * 位置幾乎一樣（約 50 m）時，哪一段 3 個中文字一樣都算（「叄拾捌號咖啡店」和「參拾捌號咖啡」）。
 * away 是離多遠（度，經緯度差比較大的那個）
 */
export function alikeNearby(a: string, b: string, away: number): boolean {
  const [x, y] = [nameCore(a), nameCore(b)];
  if (x.length < 2 || y.length < 2) return false;
  // 只剩 2 個字的（「厝邊」）要在約 150 m 內
  if (x === y) return brandLong(x) || away <= DUP_DEG;
  const runs = Array.from({ length: Math.max(0, x.length - 2) }, (_, i) => x.slice(i, i + 3)).filter((r) => /^\p{Script=Han}{3}$/u.test(r));
  return away <= TYPO_NEAR_DEG ? runs.some((r) => y.includes(r)) : runs.length > 0 && x.startsWith(runs[0]) && y.startsWith(runs[0]);
}

/** 台派雷達：店名一個包含另一個，多近算同一家（約 500 m，2026-12-16 使用者說 150 m 可以再拉大一點；當時雷達上這種的最近也離 2 km） */
const TAIPAI_NAME_DEG = 0.0045;

/**
 * 同一個雷達上同一家店（約 150 m 內、店名一樣或一個包含另一個），不算這則貼文自己的；台派雷達、書店雷達各放各的。
 * 台派雷達（2026-12-16 使用者說店名一樣應該可以直接判斷重複）：店名一樣就算，不管多遠；一個包含另一個的放寬到約 500 m
 * （超過 150 m 的，短的那個至少 4 個字、或 3 個中文字開頭才算，sameTaipaiName）。真的是另一家分店，回報的人把店名加上分店名就放得上去。
 * module 沒給就照這則貼文的雷達（貼文還沒寫進去時要給，例如市民之夜的店家先試放）
 */
export async function findSameStore(env: Env, title: string, lat: number, lng: number, postId: string, module?: ModuleId): Promise<number | null> {
  const k = storeKey(title);
  if (!k) return null;
  const at = { lat, lng };
  const m = module ?? (await moduleOfPost(env, postId));
  const taipai = m === 'taipai';
  const stores = await radarStores(env, postId, m, taipai ? undefined : at);
  const near = stores.filter((r) => within(r, at, DUP_DEG));
  const byName = near.find((r) => {
    const o = storeKey(r.title);
    return !!o && (o.includes(k) || k.includes(o));
  });
  if (byName) return byName.id;
  if (taipai) {
    const same =
      nearestStore(stores.filter((r) => sameTitle(title, r.title)), at) ?? nearestStore(stores.filter((r) => within(r, at, TAIPAI_NAME_DEG) && sameTaipaiName(title, r.title)), at) ??
      nearestStore(stores.filter((r) => within(r, at, TAIPAI_NAME_DEG) && alikeNearby(title, r.title, Math.max(Math.abs(r.lat! - lat), Math.abs(r.lng! - lng)))), at);
    if (same) return same.id;
  }
  if (near.length === 0) return null;
  // 店名對不上的（2026-12-14 使用者說 Miss Mini 判讀時沒發現重複：貼文把「Miss Mimi」打成「Miss Mini」，有標 @miss.mimi2.0）：
  // 這則貼文標了店家自己的帳號（或就是那個帳號發的）、附近剛好一家是那個帳號放上雷達的；
  // 或位置幾乎一樣（約 50 m 內）、店名只差一個字（打錯字）的剛好一家。
  // 這兩種都只看 150 m 內的：有人用同一個帳號回報附近好幾家店，放寬會認錯
  const handles = await postHandles(env, postId);
  const byHandle = near.filter((r) => r.username && handles.has(r.username.toLowerCase()));
  if (byHandle.length === 1) return byHandle[0].id;
  const typo = near.filter((r) => within(r, at, TYPO_NEAR_DEG) && oneTypoApart(k, storeKey(r.title)));
  return typo.length === 1 ? typo[0].id : null;
}

async function moduleOfPost(env: Env, postId: string): Promise<ModuleId> {
  return moduleOf((await env.DB.prepare('SELECT module FROM posts WHERE id = ?').bind(postId).first<{ module: string | null }>())?.module);
}

/** 離得遠不遠（超過約 150 m） */
export const farApart = (a: LatLng, b: LatLng): boolean => !within(a, b, DUP_DEG);

/** 台派雷達沒有位置、只有約略位置的店家要寫進雷達時：店名一樣的那一家（2026-12-16）；其他雷達不比 */
async function findSameTitleStore(env: Env, title: string, postId: string): Promise<number | null> {
  const m = await moduleOfPost(env, postId);
  if (m !== 'taipai') return null;
  return (await radarStores(env, postId, m)).find((r) => sameTitle(title, r.title))?.id ?? null;
}

/** 店名只差一個字也算同一家的距離（約 50 m，同一個地址查出來的位置） */
const TYPO_NEAR_DEG = 0.00045;
/** 店名只差一個字（多一個、少一個、換一個）：兩個都至少 6 個字才算（短的差一個字多半是不同的店） */
export function oneTypoApart(a: string, b: string): boolean {
  const x = [...a];
  const y = [...b];
  if (a === b || x.length < 6 || y.length < 6 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const tail = (dx: number, dy: number): boolean => x.slice(i + dx).join('') === y.slice(i + dy).join('');
  return x.length === y.length ? tail(1, 1) : x.length > y.length ? tail(1, 0) : tail(0, 1);
}

/** 貼文標的帳號（「@miss.mimi2.0」，email 不算）和發文的帳號，小寫 */
async function postHandles(env: Env, postId: string): Promise<Set<string>> {
  const post = await env.DB.prepare('SELECT text, username FROM posts WHERE id = ?').bind(postId).first<{ text: string | null; username: string | null }>();
  const out = new Set<string>();
  if (post?.username) out.add(post.username.toLowerCase());
  for (const m of (post?.text ?? '').matchAll(/(?<![\w.@])@([A-Za-z0-9._]{1,30})/g)) {
    const h = m[1].replace(/\.+$/, '').toLowerCase();
    if (h) out.add(h);
  }
  return out;
}

/** 只比店名時，一個包含另一個的話短的那個至少幾個字（「咖啡」「小店」這種太短的不算） */
const NAME_ONLY_MIN = 4;
/**
 * 店名一樣嗎（只比店名、不比位置時用）：一樣的、或一個包含另一個而且短的那個至少 NAME_ONLY_MIN 個字
 * （「hytta kaffe 咖啡」和「hytta kaffe」算一樣）
 */
export function sameStoreName(a: string, b: string): boolean {
  const x = storeKey(a);
  const y = storeKey(b);
  if ([...x].length < 2 || [...y].length < 2) return false;
  if (x === y) return true;
  const [short, long] = [...x].length <= [...y].length ? [x, y] : [y, x];
  return [...short].length >= NAME_ONLY_MIN && long.includes(short);
}

/**
 * 判讀出來的店家沒有位置（貼文沒寫地址、只定位到鄉鎮區）時，只比店名找同一個雷達上的同一家
 * （2026-12-14 使用者說 @obshui 寫 hytta kaffe 的貼文判讀之後沒辦法立刻判斷重複：沒有位置就不會比）：
 * 店名一樣（sameStoreName）的剛好一家才算，好幾家同名的不算（分不出是哪一家）；不算這則貼文自己的。
 * 台派雷達先看店名完全一樣的，有就是那一家（2026-12-16）：有「索菲烤布蕾」和「索菲烤布蕾－景美店」時，寫「索菲烤布蕾」的是前面那家
 */
export async function findSameStoreByName(env: Env, title: string, postId: string, module: ModuleId): Promise<number | null> {
  if ([...storeKey(title)].length < 2) return null;
  const stores = await radarStores(env, postId, module);
  const same = module === 'taipai' ? stores.find((r) => exactStoreName(title, r.title)) : undefined;
  if (same) return same.id;
  const hits = stores.filter((r) => (module === 'taipai' ? sameTaipaiName : sameStoreName)(title, r.title));
  return hits.length === 1 ? hits[0].id : null;
}

/** extra 欄位（JSON）讀出來；壞掉的當沒有 */
/** 洋流的活動的關鍵字（events.extra 的 tags）；沒有是空的 */
export function tagsOf(extra: Record<string, unknown> | string | null | undefined): string[] {
  return savedTagsOf(extra) ?? [];
}

/** 記下來的關鍵字（回報的人全部拿掉的是空的）；從來沒記過是 null */
export function savedTagsOf(extra: Record<string, unknown> | string | null | undefined): string[] | null {
  const o = typeof extra === 'string' ? parseExtra(extra) : extra;
  return Array.isArray(o?.tags) ? o.tags.filter((t): t is string => typeof t === 'string') : null;
}

/** 洋流的活動的主題（events.extra 的 topic）；沒有是 null */
export function topicOf(extra: Record<string, unknown> | string | null | undefined): string | null {
  const o = typeof extra === 'string' ? parseExtra(extra) : extra;
  return typeof o?.topic === 'string' && o.topic ? o.topic : null;
}

export function parseExtra(v: string | null | undefined): Record<string, unknown> | null {
  if (!v) return null;
  try {
    const o = JSON.parse(v) as unknown;
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 把判讀好的寫進雷達，回傳跟 processPost 一樣的結果 */
export async function commitPlan(env: Env, postId: string, items: PlanItem[], now: number): Promise<ProcessResult> {
  const out: ProcessResult = { events: [], reasons: [] };
  const replaced = new Set<string>();
  for (const it of items) {
    // 別人的貼文：不另外放，附在雷達上那個據點
    if (it.merge?.mode === 'attach') {
      await env.DB.prepare("UPDATE posts SET linked_to = ?, link_role = 'related' WHERE id = ?").bind(it.merge.postId, postId).run();
      out.reasons.push(`attached_to_${it.merge.eventId}`);
      continue;
    }
    if (!it.plan) {
      out.reasons.push(it.reason);
      continue;
    }
    // 同一個帳號的新貼文：舊據點還沒開完的時段下架，舊貼文（和附在它上面的）改掛到新貼文
    if (it.merge?.mode === 'replace' && it.plan.end_at > now && !replaced.has(it.merge.postId)) {
      replaced.add(it.merge.postId);
      const m = it.merge;
      await env.DB.batch([
        env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = 'replaced', updated_at = ? WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active')").bind(now, m.postId, m.placeText),
        env.DB.prepare('UPDATE posts SET linked_to = ? WHERE linked_to = ?').bind(postId, m.postId),
        env.DB.prepare("UPDATE posts SET linked_to = ?, link_role = 'previous' WHERE id = ?").bind(postId, m.postId),
      ]);
    }
    const r = await insertPlanned(env, postId, it.plan, now, !!it.route);
    if (r.event) out.events.push(r.event);
    out.reasons.push(r.reason);
  }
  // 車掃、掃街、車隊：路線（每一站的時間、連線）另外存，雷達和地圖畫成路線
  if (out.events.length > 0) await saveRoutes(env, postId, items, now);
  return out;
}

/** 對單一貼文跑 LLM 抽取，每個地點或時段各建一個事件（排程搜尋到的貼文、回報的貼文內容改了，直接寫進雷達） */
export async function processPost(env: Env, post: PostRow, now = nowSec()): Promise<ProcessResult> {
  const { items, early } = await planPost(env, post, now);
  if (early) return { events: [], reasons: [early] };
  return commitPlan(env, post.id, items, now);
}

export interface IngestResult {
  keyword: string;
  fetched: number;
  created: number;
  errors: string[];
}

export async function ingestKeyword(env: Env, client: ThreadsClient, kw: KeywordRow, now = nowSec()): Promise<IngestResult> {
  const since = kw.last_since ?? now - LOOKBACK_SEC;
  const posts = await client.keywordSearch({ q: kw.term, since, searchType: 'RECENT', limit: 100 });
  const result: IngestResult = { keyword: kw.term, fetched: posts.length, created: 0, errors: [] };
  let maxTs = since;

  for (const p of posts) {
    let postedAt = now;
    try {
      postedAt = parseThreadsTimestamp(p.timestamp);
    } catch {
      /* 時間壞掉就當作現在 */
    }
    maxTs = Math.max(maxTs, postedAt);
    const inserted = await storePost(
      env,
      { id: p.id, username: p.username ?? null, text: p.text, permalink: p.permalink ?? null, posted_at: postedAt, keyword: kw.term, source: 'threads' },
      now,
    );
    if (!inserted) continue;
    const row = await getPost(env, p.id);
    if (!row) continue;
    try {
      const r = await processPost(env, row, now);
      result.created += locatedCount(r);
    } catch (e) {
      result.errors.push(`${p.id}: ${String(e)}`);
    }
  }

  // 留 5 分鐘重疊避免漏掉邊界貼文，重複的貼文靠 INSERT OR IGNORE 擋掉
  await env.DB.prepare('UPDATE keywords SET last_since = ? WHERE id = ?').bind(Math.max(since, maxTs - 300), kw.id).run();
  return result;
}

/** dropBacklogCopies 做過了（settings 的 key） */
const BACKLOG_COPIES_DONE = 'cleanup:page-backlog-copies';

/**
 * 清掉活動頁的回報被補判讀多存的那幾筆（v1.741，只做一次）：補判讀那一刻存的（events.created_at = posts.processed_at）、還沒結束的拿掉，
 * processed_at、extraction 清回 NULL。活動頁的回報只有補判讀會寫 processed_at，照活動頁排的那幾筆時間不一樣，不會被刪到
 */
export async function dropBacklogCopies(env: Env, now = nowSec()): Promise<number | null> {
  if (await env.DB.prepare('SELECT 1 AS ok FROM settings WHERE key = ?').bind(BACKLOG_COPIES_DONE).first()) return null;
  const copies = `SELECT e.id FROM events e JOIN posts p ON p.id = e.post_id WHERE p.source IN (${PAGE_SOURCES_SQL}) AND p.processed_at IS NOT NULL AND e.created_at = p.processed_at AND e.status IN ('upcoming', 'active', 'unlocated')`;
  const r = await env.DB.batch([
    env.DB.prepare(`DELETE FROM ended_reports WHERE event_id IN (${copies})`),
    env.DB.prepare(`DELETE FROM events WHERE id IN (${copies})`),
    env.DB.prepare(`UPDATE posts SET processed_at = NULL, extraction = NULL WHERE source IN (${PAGE_SOURCES_SQL}) AND processed_at IS NOT NULL`),
    env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING').bind(BACKLOG_COPIES_DONE, String(now), now),
  ]);
  return r[1].meta.changes ?? 0;
}

export interface BacklogResult {
  processed: number;
  created: number;
  errors: string[];
}

/** 活動頁的回報（活動通、OPENTIX、Peatix、Luma）：時間地點照活動頁排、沒有 processed_at，不用 AI 判讀內文 */
const PAGE_SOURCES_SQL = "'accupass', 'opentix', 'peatix', 'luma', 'kktix'";

/** 重新處理之前沒成功抽取的貼文（例如 Workers AI 暫時出錯），只看最近 24 小時發的或收到的 */
export async function processBacklog(env: Env, now = nowSec(), limit = 20): Promise<BacklogResult> {
  // 使用者回報、還在等他確認的不自動判讀（他重貼一次就會再判讀）；
  // 活動頁的回報不判讀（v1.741：以前確認後會被這裡用 AI 再判讀一次，AI 整理過的名稱跟活動頁不一樣，同一場就多一筆）
  const rows = await env.DB.prepare(
    `SELECT * FROM posts WHERE processed_at IS NULL AND (confirm_state IS NULL OR confirm_state = 'confirmed') AND source NOT IN (${PAGE_SOURCES_SQL}) AND (posted_at > ? OR fetched_at > ?) ORDER BY posted_at ASC LIMIT ?`,
  )
    .bind(now - LOOKBACK_SEC, now - LOOKBACK_SEC, limit)
    .all<PostRow>();
  const out: BacklogResult = { processed: 0, created: 0, errors: [] };
  for (const post of rows.results) {
    try {
      const r = await processPost(env, post, now);
      out.processed++;
      out.created += locatedCount(r);
    } catch (e) {
      out.errors.push(`${post.id}: ${String(e)}`);
    }
  }
  return out;
}

export async function ingestAll(env: Env, client: ThreadsClient, now = nowSec()): Promise<IngestResult[]> {
  const out: IngestResult[] = [];
  for (const kw of await listActiveKeywords(env, now)) {
    try {
      out.push(await ingestKeyword(env, client, kw, now));
    } catch (e) {
      out.push({ keyword: kw.term, fetched: 0, created: 0, errors: [String(e)] });
    }
  }
  return out;
}

export interface LifecycleResult {
  promoted: number;
  expired: number;
  checked: number;
  endedByAuthor: number;
}

interface RecheckRow {
  id: number;
  post_id: string;
  username: string | null;
  keyword: string | null;
  posted_at: number;
  source: string;
}

/** 推進事件狀態：到時間就 active、過期就 ended、作者說發完也 ended */
export async function updateLifecycle(env: Env, client: ThreadsClient, now = nowSec()): Promise<LifecycleResult> {
  const promoted = await env.DB.prepare("UPDATE events SET status = 'active', updated_at = ? WHERE status = 'upcoming' AND start_at <= ?")
    .bind(now, now)
    .run();
  const expired = await env.DB.prepare(
    "UPDATE events SET status = 'ended', ended_reason = 'expired', updated_at = ? WHERE status IN ('upcoming', 'active', 'unlocated') AND end_at <= ?",
  )
    .bind(now, now)
    .run();

  const rows = await env.DB.prepare(
    `SELECT e.id, e.post_id, p.username, p.keyword, p.posted_at, p.source
     FROM events e JOIN posts p ON p.id = e.post_id
     WHERE e.status = 'active' AND (e.last_checked_at IS NULL OR e.last_checked_at <= ?)
     ORDER BY e.last_checked_at ASC LIMIT ?`,
  )
    .bind(now - RECHECK_INTERVAL_SEC, RECHECK_BATCH)
    .all<RecheckRow>();

  let endedByAuthor = 0;
  for (const r of rows.results) {
    const texts: string[] = [];
    if (r.source === 'threads') {
      try {
        const reps = await client.replies(r.post_id);
        texts.push(...reps.filter((x) => !r.username || x.username === r.username).map((x) => x.text));
      } catch (e) {
        console.warn(`replies failed for ${r.post_id}: ${String(e)}`);
      }
      if (r.username && r.keyword) {
        try {
          const follow = await client.keywordSearch({ q: r.keyword, authorUsername: r.username, since: r.posted_at + 1, searchType: 'RECENT', limit: 10 });
          texts.push(...follow.map((x) => x.text));
        } catch (e) {
          console.warn(`follow-up search failed for ${r.post_id}: ${String(e)}`);
        }
      }
    }
    if (texts.some((t) => detectEnded(t))) {
      await env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = 'author', last_checked_at = ?, updated_at = ? WHERE id = ?")
        .bind(now, now, r.id)
        .run();
      endedByAuthor++;
    } else {
      await env.DB.prepare('UPDATE events SET last_checked_at = ?, updated_at = ? WHERE id = ?').bind(now, now, r.id).run();
    }
  }

  return { promoted: promoted.meta.changes ?? 0, expired: expired.meta.changes ?? 0, checked: rows.results.length, endedByAuthor };
}

export interface ListQuery {
  lat?: number;
  lng?: number;
  radiusKm: number;
  now: number;
  horizonSec: number;
  /** 只回傳這些關鍵字的事件；貼文是用該關鍵字搜到的，或內文含有該關鍵字 */
  keywords?: string[];
  /** 哪個模組的，沒給就是洋流 */
  module?: ModuleId;
}

type JoinedRow = EventRow & { username: string | null; permalink: string | null; text: string; supplement?: string | null; posted_at: number; keyword: string | null; source: string; ended_reports: number | null; has_route?: number | null };

const JOINED_SELECT = `SELECT e.*, p.username, p.permalink, p.text, p.supplement, p.posted_at, p.keyword, p.source,
    (SELECT COUNT(*) FROM ended_reports r WHERE r.event_id = e.id) AS ended_reports,
    (SELECT 1 FROM routes rt WHERE rt.post_id = e.post_id LIMIT 1) AS has_route
  FROM events e JOIN posts p ON p.id = e.post_id`;

export function toEventOut(r: JoinedRow, now: number): EventOut {
  return {
    id: r.id,
    kind: r.kind ?? 'giveaway',
    title: r.title,
    item: r.item,
    startAt: r.start_at,
    endAt: r.end_at,
    placeText: r.place_text,
    lat: r.lat as number,
    lng: r.lng as number,
    status: r.start_at <= now ? 'active' : 'upcoming',
    confidence: r.confidence,
    keyword: r.keyword,
    allDay: r.all_day === 1,
    endOpen: r.end_open === 1,
    untilOpen: r.until_open === 1,
    endedReports: r.ended_reports ?? 0,
    spot: r.spot === 1,
    approxArea: r.approx_area ?? null,
    weekdays: r.weekdays ? r.weekdays.split(',').map(Number) : null,
    tz: r.tz ?? null,
    manualTitle: r.title_manual === 1,
    extra: parseExtra(r.extra),
    // 只給摘錄（著作權：只做必要的引用），完整內容請人看原文
    // 走失協尋、送養只標到區：摘錄也不留門牌、巷弄、電話（noticeExcerpt）
    post: { id: r.post_id, source: r.source, username: r.username, permalink: r.permalink, postedAt: r.posted_at, text: r.kind === 'notice' ? noticeExcerpt(r.text) : postExcerpt(r.text, r.source), supplement: r.supplement ?? null },
    ...(r.has_route ? { route: true as const } : {}),
  };
}

/** 寫時間、日期、地點的行（摘錄優先留這些） */
const TIME_PLACE_RE = /\d{1,2}\s*[:：]\s*\d{2}|\d{1,2}\s*(?:\/|月)\s*\d{1,2}|📍|⏰|🕐|🕑|🕒|🕓|🕔|🕕|地點|地址|時間|日期|今天|明天|後天|今日|明日|每天|每日|週[一二三四五六日]|周[一二三四五六日]|星期|[路街巷弄]|\d+號|站/;
/** 寫發什麼、怎麼領的行（時間地點不夠時補） */
const GIVE_LINE_RE = /發放|領取|索取|免費|限量|數量/;
/** 詳細資料引用原文的上限（字），最後一行可以超出一點，不從中間截斷 */
const EXCERPT_MAX = 90;
const EXCERPT_SLACK = 20;

/**
 * 詳細資料上引用的原文：只留寫時間、地點的幾行（不夠再補寫發什麼的），約 90 字，省略的地方寫「…」，
 * 完整內容請人看原文（著作權：只做必要的引用）。新聞只留標題。給 API 的就是摘錄，不回傳全文。
 */
export function postExcerpt(text: string, source: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (source === 'news') return [...(lines[0] ?? '')].slice(0, EXCERPT_MAX).join('');
  const len = (l: string): number => [...l].length;
  const strong = lines.filter((l) => TIME_PLACE_RE.test(l));
  const strongLen = strong.reduce((n, l) => n + len(l), 0);
  // 時間地點的行不多時，補上寫發什麼、怎麼領的行；照原文順序
  const keep = new Set(strongLen >= EXCERPT_MAX / 2 ? strong : lines.filter((l) => TIME_PLACE_RE.test(l) || GIVE_LINE_RE.test(l)));
  const pick = keep.size > 0 ? lines.filter((l) => keep.has(l)) : lines.slice(0, 1);
  const out: string[] = [];
  let used = 0;
  for (const l of pick) {
    if (used + len(l) <= EXCERPT_MAX + EXCERPT_SLACK) {
      out.push(l);
      used += len(l);
    } else if (out.length === 0) {
      out.push(`${[...l].slice(0, EXCERPT_MAX).join('')}…`);
      used = EXCERPT_MAX;
    }
    if (used >= EXCERPT_MAX) break;
  }
  const whole = out.join('\n');
  return out.length < lines.length || whole !== lines.join('\n') ? `${whole}\n…` : whole;
}

/** 門牌、巷弄、電話（走失協尋、送養的摘錄不留這幾行） */
const NOTICE_PRIVATE_RE = /[\d０-９一二三四五六七八九十百]+\s*[號巷弄]|0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,4}|09\d{2}[-\s]?\d{3}[-\s]?\d{3}/;

/**
 * 寵物友善的走失協尋、撿到、送養（2026-12-03）：位置只標到區，摘錄也拿掉寫門牌、巷弄、電話的行
 * （postExcerpt 會優先留寫地址的行），完整內容請人看原文
 */
export function noticeExcerpt(text: string): string {
  const lines = text.split('\n');
  const kept = lines.filter((l) => !NOTICE_PRIVATE_RE.test(l));
  const out = postExcerpt(kept.join('\n'), 'link');
  // 拿掉了幾行：照樣寫「…」，看的人知道還有沒引用的
  if (kept.length === lines.length || out.endsWith('…')) return out;
  return out ? `${out}\n…` : '…';
}

/**
 * 一次最多回傳幾筆：固定據點每天一筆，20 個據點排 21 天就 400 多筆，200 筆時比較晚開始的活動會被擠掉（v1.851 起收 60 天內的、2026-12-09 起 90 天，固定據點照舊最多排 14 天）。
 * 回應有壓縮，1000 筆大約 50 KB
 */
const LIST_LIMIT = 1000;

/**
 * 經度範圍的條件：超過 ±180 要繞回去（「全球」時從台北往東 199 度就是加州的 −122 度）；
 * 寬到繞一圈以上就不限經度（回傳 null）
 */
export function lngRange(lng: number, dLng: number): { sql: string; binds: number[] } | null {
  const lo = lng - dLng;
  const hi = lng + dLng;
  if (hi - lo >= 360) return null;
  if (lo < -180) return { sql: '(e.lng >= ? OR e.lng <= ?)', binds: [lo + 360, hi] };
  if (hi > 180) return { sql: '(e.lng >= ? OR e.lng <= ?)', binds: [lo, hi - 360] };
  return { sql: 'e.lng BETWEEN ? AND ?', binds: [lo, hi] };
}

/** 經度在不在範圍內（跨過 ±180 度的也算），跟 lngRange 一樣 */
export function inLngRange(x: number, lng: number, dLng: number): boolean {
  const lo = lng - dLng;
  const hi = lng + dLng;
  if (hi - lo >= 360) return true;
  if (lo < -180) return x >= lo + 360 || x <= hi;
  if (hi > 180) return x >= lo || x <= hi - 360;
  return x >= lo && x <= hi;
}

/**
 * 一個模組還沒結束的事件（不分位置、關鍵字），連同固定據點的第一天、相關貼文，暫存在這個 isolate：
 * 每個開著的網頁每分鐘重抓一次，每次都查 D1 要讀上千列（免費方案每天 500 萬列）。
 * 事件有新增或更新（最大的 id、updated_at 變了）、或超過 SNAPSHOT_TTL_MS 才重讀，平常每次只讀幾列
 */
interface ModuleSnapshot {
  version: string;
  at: number;
  /** 讀的時候的 now；之後的請求照自己的 now 再篩 */
  now: number;
  rows: JoinedRow[];
  first: Map<string, number>;
  related: Map<string, RelatedPost[]>;
  linked: Map<string, RelatedPost[]>;
  /** 政黨雷達的市政問題：後續進度（key 是 updateKey） */
  updates: Map<string, IssueUpdate[]>;
  /** 台派雷達的店家：審核通過的補充貼文（key 是 updateKey） */
  supports: Map<string, TaipaiSupport[]>;
}
const SNAPSHOT_TTL_MS = 5 * 60_000;
const snapshots = new Map<string, ModuleSnapshot>();

/** 有寫入（回報、確認、管理者修改）的請求之後清掉，下一次重讀 */
export function clearEventSnapshots(): void {
  snapshots.clear();
}

async function eventsVersion(env: Env): Promise<string> {
  const v = await env.DB.prepare('SELECT (SELECT MAX(id) FROM events) AS id, (SELECT MAX(updated_at) FROM events) AS u').first<{ id: number | null; u: number | null }>();
  return `${v?.id ?? 0}|${v?.u ?? 0}`;
}

async function moduleSnapshot(env: Env, module: ModuleId, now: number): Promise<ModuleSnapshot> {
  const version = await eventsVersion(env);
  const cached = snapshots.get(module);
  if (cached && cached.version === version && Date.now() - cached.at < SNAPSHOT_TTL_MS) return cached;
  // 併進官方車掃的不單獨列，改放在官方那一場的相關報導
  const r = await env.DB.prepare(
    `${JOINED_SELECT}
    WHERE e.status IN ('upcoming', 'active') AND e.end_at > ? AND e.start_at <= ? AND e.lat IS NOT NULL AND e.lng IS NOT NULL AND e.merged_into IS NULL AND p.module = ?
    ORDER BY e.start_at ASC LIMIT ${SNAPSHOT_LIMIT}`,
  )
    .bind(now, now + MAX_FUTURE_SEC, module)
    .all<JoinedRow>();
  // 線上活動（2026-12-08）：沒有位置，不分遠近都列（放在最前面，清單的「線上」一段）
  const online =
    module === DEFAULT_MODULE
      ? (
          await env.DB.prepare(
            `${JOINED_SELECT}
    WHERE e.status IN ('upcoming', 'active') AND e.end_at > ? AND e.start_at <= ? AND e.lat IS NULL AND e.extra LIKE '%"online":true%' AND e.merged_into IS NULL AND p.module = ?
    ORDER BY e.start_at ASC LIMIT ${ONLINE_LIMIT}`,
          )
            .bind(now, now + MAX_FUTURE_SEC, module)
            .all<JoinedRow>()
        ).results.filter((x) => isOnline(x.extra))
      : [];
  const rows = [...online, ...r.results];
  const spotPairs = [...new Map(rows.filter((x) => x.spot).map((x) => [`${x.post_id}|${x.place_text}`, x])).values()];
  const official = [...new Set(rows.filter((x) => x.source === 'official').map((x) => x.post_id))];
  const spotPosts = [...new Set(spotPairs.map((x) => x.post_id))];
  const snap: ModuleSnapshot = {
    version,
    at: Date.now(),
    now,
    rows,
    first: await firstStarts(env, spotPairs),
    related: official.length > 0 ? await relatedPosts(env, official) : new Map(),
    linked: spotPosts.length > 0 ? await linkedPosts(env, spotPosts) : new Map(),
    // 後續進度審核通過、刪掉時會更新問題那幾筆的 updated_at，暫存照樣重讀
    updates: module === 'party' && rows.length > 0 ? await approvedUpdates(env, rows.map((x) => x.post_id)) : new Map(),
    // 補充貼文審核通過、刪掉時也會更新店家那幾筆的 updated_at
    supports: module === 'taipai' && rows.length > 0 ? await approvedSupports(env) : new Map(),
  };
  snapshots.set(module, snap);
  return snap;
}

/** 前端用：附近、還沒結束、horizon 內會開始的事件 */
export async function listEvents(env: Env, q: ListQuery): Promise<EventOut[]> {
  const module = q.module ?? DEFAULT_MODULE;
  const snap = await moduleSnapshot(env, module, q.now);
  const box =
    q.lat !== undefined && q.lng !== undefined
      ? { lat: q.lat, lng: q.lng, dLat: q.radiusKm / 111, dLng: q.radiusKm / (111 * Math.max(0.2, Math.cos((q.lat * Math.PI) / 180))) }
      : null;
  // 關鍵字是洋流的（Threads 搜尋用），其他模組不篩；使用者主動回報的貼文、審核通過的固定據點不一定有寫關鍵字，一律顯示
  const kws = q.keywords && q.keywords.length > 0 && module === DEFAULT_MODULE ? q.keywords.map((k) => k.toLowerCase()) : null;
  const rows = snap.rows
    .filter((r) => r.end_at > q.now && r.start_at <= q.now + q.horizonSec)
    // 線上活動沒有位置：不管在哪都列
    .filter((r) => !box || r.lat === null || (Math.abs((r.lat ?? 0) - box.lat) <= box.dLat && inLngRange(r.lng ?? 0, box.lng, box.dLng)))
    .filter((r) => !kws || r.source === 'link' || r.source === 'youtube' || r.source === 'spot' || r.source === 'note' || r.source === 'accupass' || r.source === 'opentix' || r.source === 'peatix' || r.source === 'luma' || r.source === 'kktix' || kws.some((k) => r.keyword?.toLowerCase() === k || r.text.toLowerCase().includes(k)))
    .slice(0, LIST_LIMIT);
  const out = rows.map((row) => toEventOut(row, q.now));
  for (const e of out) {
    if (e.spot) e.firstStartAt = snap.first.get(`${e.post.id}|${e.placeText}`) ?? e.startAt;
    if (e.post.source === 'official' && snap.related.has(e.post.id)) e.related = snap.related.get(e.post.id);
    if (e.spot && snap.linked.has(e.post.id)) e.related = snap.linked.get(e.post.id);
    const updates = snap.updates.get(updateKey(e.post.id, e.placeText));
    if (updates) e.updates = updates;
    const supports = e.kind === 'store' ? snap.supports.get(updateKey(e.post.id, e.placeText)) : undefined;
    if (supports) e.supports = supports;
  }
  return out;
}

/** 線上活動最多列幾場 */
const ONLINE_LIMIT = 100;
/** 暫存的時候多抓一些（不分位置），每個人再照自己的範圍篩到 LIST_LIMIT */
const SNAPSHOT_LIMIT = 3000;

/**
 * 固定據點第一個時段的開始時間：已經過去的時段不在清單裡，要另外查（同一則貼文、同一地點）。
 * 每個地點各查一次 MIN（用 post_id、place_text、start_at 的索引，只讀一列），不用把每個據點所有時段都讀過
 */
async function firstStarts(env: Env, pairs: Array<{ post_id: string; place_text: string }>): Promise<Map<string, number>> {
  const first = new Map<string, number>();
  for (let i = 0; i < pairs.length; i += 50) {
    const chunk = pairs.slice(i, i + 50);
    const rs = await env.DB.batch(
      chunk.map((x) => env.DB.prepare('SELECT MIN(start_at) AS first FROM events WHERE post_id = ? AND place_text = ? AND spot = 1').bind(x.post_id, x.place_text)),
    );
    chunk.forEach((x, j) => {
      const v = (rs[j].results[0] as { first: number | null } | undefined)?.first;
      if (v) first.set(`${x.post_id}|${x.place_text}`, v);
    });
  }
  return first;
}

/** 固定據點的其他貼文：同一個帳號之前的（已被取代）、別人提到這個據點的，新的在前 */
async function linkedPosts(env: Env, spotPostIds: string[]): Promise<Map<string, RelatedPost[]>> {
  const r = await env.DB.prepare(
    `SELECT id, source, username, permalink, text, posted_at, linked_to, link_role FROM posts
      WHERE linked_to IN (${spotPostIds.map(() => '?').join(',')}) ORDER BY posted_at DESC`,
  )
    .bind(...spotPostIds)
    .all<{ id: string; source: string; username: string | null; permalink: string | null; text: string; posted_at: number; linked_to: string; link_role: string | null }>();
  const map = new Map<string, RelatedPost[]>();
  for (const row of r.results) {
    const first = row.text.split('\n')[0].trim();
    const role = row.link_role === 'previous' ? 'previous' : 'related';
    map.set(row.linked_to, [...(map.get(row.linked_to) ?? []), { id: row.id, source: row.source, title: `@${row.username ?? ''}：${first.slice(0, 40)}`, url: row.permalink, postedAt: row.posted_at, role }]);
  }
  return map;
}

/** 併進各官方貼文的新聞、Threads 貼文，同一則貼文只列一次 */
async function relatedPosts(env: Env, officialIds: string[]): Promise<Map<string, RelatedPost[]>> {
  const r = await env.DB.prepare(
    `SELECT DISTINCT e.merged_into, p.id, p.source, p.username, p.permalink, p.text, p.posted_at
       FROM events e JOIN posts p ON p.id = e.post_id
      WHERE e.merged_into IN (${officialIds.map(() => '?').join(',')})
      ORDER BY p.posted_at DESC`,
  )
    .bind(...officialIds)
    .all<{ merged_into: string; id: string; source: string; username: string | null; permalink: string | null; text: string; posted_at: number }>();
  const map = new Map<string, RelatedPost[]>();
  for (const row of r.results) {
    const list = map.get(row.merged_into) ?? [];
    if (list.some((x) => x.id === row.id)) continue;
    // 新聞用標題（第一行），貼文用作者加開頭幾個字
    const first = row.text.split('\n')[0].trim();
    const title = row.source === 'news' ? first : `@${row.username ?? ''}：${first.slice(0, 40)}`;
    list.push({ id: row.id, source: row.source, title, url: row.permalink, postedAt: row.posted_at });
    map.set(row.merged_into, list);
  }
  return map;
}

export async function getEvent(env: Env, id: number, now: number): Promise<EventOut | null> {
  // 線上活動（2026-12-08）沒有位置也讀得到（回報結果、我的回報、分享）
  const row = await env.DB.prepare(`${JOINED_SELECT} WHERE e.id = ? AND (e.lat IS NOT NULL OR e.extra LIKE '%"online":true%')`)
    .bind(id)
    .first<JoinedRow>();
  if (!row) return null;
  const out = toEventOut(row, now);
  // 市政問題（店家那套）的後續進度
  if (row.kind === 'store') {
    const updates = (await approvedUpdates(env, [row.post_id])).get(updateKey(row.post_id, row.place_text));
    if (updates) out.updates = updates;
    // 台派雷達的店家：補充貼文（別的雷達的店家查不到，沒有）
    const supports = await supportsOf(env, row.post_id, row.place_text);
    if (supports.length > 0) out.supports = supports;
  }
  return out;
}
