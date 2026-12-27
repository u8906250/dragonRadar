/**
 * giveaway 發放、activity 活動（洋流）；job 職缺（工作雷達、寵物友善的照顧寵物）；session 臨打（羽球臨打）；food 吃的（美食品味）；store 店家；
 * notice 寵物友善的走失協尋、撿到、送養（2026-12-03，只標到區，extra.role 是 lost、found、adopt）
 */
export type EventKind = 'giveaway' | 'activity' | 'job' | 'session' | 'food' | 'store' | 'notice';

export interface RelatedPost {
  id: string;
  /** news、threads、link */
  source: string;
  title: string;
  url: string | null;
  postedAt: number;
  /** 固定據點才有：previous 同一個帳號之前的貼文（已被取代），related 別人提到這個據點的貼文 */
  role?: 'previous' | 'related';
}

/** 市政問題的一筆後續進度（2026-12-08）：Threads 貼文、標題（新增的人寫的，沒寫是 AI 摘的） */
export interface IssueUpdate {
  id: number;
  title: string;
  permalink: string;
  username: string | null;
  postedAt: number;
}

/** 台派雷達店家的一則補充貼文（2026-12-13）：審核通過的才有，台派分數 = 1 + 幾則 */
export interface TaipaiSupport {
  id: number;
  permalink: string;
  username: string | null;
  postedAt: number;
  /** AI 判成台派的依據（「飄帶」「台派」） */
  word: string | null;
}

/** 回報結果：這則可以補充到雷達上已經有的哪一家店、現在的狀態 */
export interface SupportOffer {
  eventId: number;
  status: 'new' | 'pending' | 'approved' | 'rejected';
  /** 店名（送審核後的結果不附 events） */
  title?: string;
  /** AI 看不出這則寫了是台派（2026-12-16）：一樣可以補充，由管理者決定 */
  unsure?: boolean;
  /** 還沒補充的：這則讀到、會一起補到這家店的新標籤（回報的人可以拿掉不適合的） */
  tags?: string[];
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
  allDay?: boolean;
  /** 貼文沒寫結束時間：發放寫「發完為止」、活動只寫幾點開始，endAt 只是系統自動下架的時間 */
  endOpen?: boolean;
  /** 固定據點沒寫最後一天：畫面寫「發完為止」 */
  untilOpen?: boolean;
  /** 有幾個人回報已發完／已結束 */
  endedReports?: number;
  /** 固定據點的其中一天 */
  spot?: boolean;
  /** 只定位到鄉鎮區中心時的區域名稱，例如「雲林縣虎尾鎮」 */
  approxArea?: string | null;
  /** 固定據點每週幾開（1 = 週一 … 7 = 週日），每天則 null */
  weekdays?: number[] | null;
  /** 國外活動的當地時區（IANA），時間用當地時間顯示；台灣是 null */
  tz?: string | null;
  /** 管理者直接改過標題：顯示就用 title */
  manualTitle?: boolean;
  /** 模組自己的欄位，例如職缺的工作期間、薪資、防詐提醒 */
  extra?: Record<string, unknown> | null;
  /** 固定據點第一個時段開始的時間，還沒到就是「還沒開始」 */
  firstStartAt?: number;
  /** 官方行程才有：講同一場活動、已併進來的新聞與貼文 */
  related?: RelatedPost[];
  /** 政黨雷達的市政問題才有：審核通過的後續進度（照貼文時間由舊到新） */
  updates?: IssueUpdate[];
  /** 台派雷達的店家：審核通過的補充貼文（台派分數 = 1 + 幾則，2026-12-13） */
  supports?: TaipaiSupport[];
  /** 這則貼文有車掃路線（這一點可能是路線上的一站） */
  route?: boolean;
  post: {
    id: string;
    /** threads、news、official、manual、link（使用者貼的連結） */
    source?: string;
    username: string | null;
    permalink: string | null;
    postedAt: number;
    text: string;
    /** 回報的人補充的地點或時間（不是原貼文寫的） */
    supplement?: string | null;
  };
}

/** 車掃路線上的一站；title 跟對應事件的標題一樣 */
export interface RouteStop {
  kind: 'start' | 'cheer' | 'end';
  title: string;
  name: string;
  /** 回報的車掃：這一站的地點（地址），跟站名不一樣時才有 */
  place?: string;
  lat: number | null;
  lng: number | null;
  /** 出發／預計經過／抵達時間 */
  at: number | null;
}

export interface RouteSegment {
  seq: number;
  from: string;
  to: string;
  path: Array<[number, number]>;
  lengthM: number;
  people: number;
  target: number;
  /** 回報的車掃：到這一段終點的預計時間（經過了畫淡一點） */
  toAt?: number | null;
}

/** 車掃路線（來自大洋流車掃地圖） */
export interface RouteOut {
  id: string;
  /** official 官方航線（車掃地圖，有實際路徑和認領人數）；report 回報的車掃貼文（各站直線連起來） */
  source?: 'official' | 'report';
  /** 畫法：rainbow 是彩虹（同志遊行：主辦單位公布的路線，有實際路徑、沒有認領）；沒有是車掃 */
  style?: 'rainbow';
  /** 事件掛在哪則官方貼文下，用來找出屬於這條路線的事件 */
  postId: string;
  title: string;
  departAt: number | null;
  arriveAt: number | null;
  showUntil: number;
  claimUrl: string | null;
  stops: RouteStop[];
  segments: RouteSegment[];
  updatedAt: number;
}

/** 漂流瓶：撿起來之前看不到內容。world：earth 在地球（丟的地方附近）、woof 漂到汪星的海上（lat、lng 是汪星的經緯度） */
export interface BottleOut {
  /** 也是瓶子的編號（No.000123） */
  id: number;
  world: 'earth' | 'woof';
  lat: number;
  lng: number;
  createdAt: number;
  expiresAt: number;
  /** 自己丟的 */
  mine: boolean;
  /** 自己撿過了 */
  picked: boolean;
  /** 被撿起來的次數 */
  picks: number;
  /** 已經被收藏了（誰收藏的都算；收藏後瓶子照樣留在雷達上，走到附近的人還是看得到內容） */
  taken?: boolean;
  /** 什麼時候被收藏的（還沒被收藏是 null；舊伺服器沒有這一欄） */
  takenAt?: number | null;
}

export interface PickedBottle {
  bottle: BottleOut;
  text: string;
  /** 有附照片（照片另外拿：fetchBottlePhoto） */
  photo: boolean;
  /** 署名：丟的人帳號的暱稱（v1.766；沒署名是 null，舊的伺服器沒有這欄） */
  signed?: string | null;
}

export interface MyBottles {
  /** 今天的額度（過去 24 小時） */
  quota: { used: number; limit: number; left: number; nextAt?: number | null };
  /** driftM：在地球上從丟下的地方漂了幾公尺；seaAt：漂到汪星海上的時間 */
  dropped: Array<{ id: number; text: string; photo: boolean; signed?: string | null; world: 'earth' | 'woof'; createdAt: number; expiresAt: number; seaAt: number | null; picks: number; pickedAt: number | null; status: 'active' | 'picked' | 'hidden' | 'deleted' | 'removed'; driftM: number }>;
  /** 漂流瓶收藏：撿到就收進來；world 是在哪裡撿到的 */
  letters: Array<{ id: number; text: string; photo: boolean; signed?: string | null; world: 'earth' | 'woof'; createdAt: number; pickedAt: number }>;
}

/** 瓶子證明：編號、丟的時間、內容的 SHA-256、伺服器簽章 */
export interface BottleProof {
  no: number;
  createdAt: number;
  sha256: string;
  sig: string;
}

export interface Origin {
  lat: number;
  lng: number;
  source: 'gps' | 'manual' | 'default';
}

/** active 進行中；soon 即將開始，顯示淡光點；later 不顯示；closed 固定據點休息中，顯示淡光點 */
export type Phase = 'active' | 'soon' | 'later' | 'closed';

/** 固定據點：同一則貼文、同一地點的每天時段合成一筆 */
export interface SpotInfo {
  key: string;
  /** 還沒結束的時段，依時間排序 */
  sessions: EventOut[];
}

export interface Item {
  /** 固定據點時是目前或下一個時段 */
  ev: EventOut;
  distanceKm: number;
  bearing: number;
  phase: Phase;
  spot?: SpotInfo;
  /** 同一則貼文、同名、同地點、只有日期不同的好幾場（照開始時間排，含 ev）：合成一張卡片，ev 是最近（或選到、篩選符合）的那一場 */
  sessions?: EventOut[];
}

export type { BlipStyle, SweepStyle } from './themes';

export interface KeywordRules {
  kinds?: Record<EventKind, string>;
  sources?: {
    threads: 'review' | 'approved';
    official: { name: string; url: string; mapName?: string; mapUrl?: string; intervalMin: number };
    news: { names: string[]; intervalMin: number };
    link?: { maxAgeDays: number; recheckMin: number; endedReportsNeeded: number };
    spot?: { maxAgeDays: number; autoReview?: boolean };
    bottles?: { enabled: boolean; maxWeight?: number; maxChars: number; pickRadiusM: number; seaHours?: number; woofDays?: number; perDay?: number; driftHours?: number; photos?: boolean; seeKm?: number };
  };
  intervalMin: number;
  defaultDurationMin: number;
  maxFutureDays: number;
  /** 沒寫最後一天的固定據點最多排到發文後幾天（隱私權政策：貼文最多留 30 天） */
  spotMaxDays?: number;
  minConfidence: number;
  endedWords: string[];
  region: string;
  timezone: string;
}

export interface KeywordInfo {
  term: string;
  pinned: boolean;
}

/**
 * 台派雷達看不出是台派的店家：needs_review 可以送給管理者判斷（preview 是讀出來的店家）；
 * in_review 送給管理者審核了還沒處理（2026-12-11 起台派雷達管理者以外的回報按確認也是送審核）、refused 管理者審核沒通過
 */
export type LinkOutcome = 'preview' | 'added' | 'duplicate' | 'attached' | 'no_place' | 'not_listed' | 'not_event' | 'needs_review' | 'in_review' | 'refused' | 'failed';

/** 判讀結果的預覽：一個地點或時段（固定據點的好幾天合成一筆） */
export interface PreviewItem {
  kind: EventKind;
  /** 模組自己的欄位，例如職缺的工作期間、薪資、防詐提醒 */
  extra?: Record<string, unknown> | null;
  title: string;
  item: string | null;
  placeText: string;
  /** null：找不到地點 */
  lat: number | null;
  lng: number | null;
  /** 只定位到鄉鎮區 */
  approxArea: string | null;
  /** 固定據點每週幾開（1 = 週一 … 7 = 週日），每天則 null */
  weekdays?: number[] | null;
  /** 國外活動的當地時區（IANA）；台灣是 null */
  tz?: string | null;
  spot: boolean;
  startAt: number;
  endAt: number;
  allDay: boolean;
  endOpen: boolean;
  untilOpen: boolean;
  days: number;
  lastStartAt: number;
  /** 好幾天、每天同一個時段的活動合成一筆（web/src/edit-days.ts）：最後一天那一場的開始 */
  lastAt?: number | null;
  /** 雷達上已經有這個據點：replace 同一個帳號，確認後以這則為準；attach 別人發的，確認後只附上去 */
  update?: { mode: 'replace' | 'attach'; title: string };
  /** 貼文沒寫地點，地點是從這些帳號（「@luguocafe」）的名稱、簡介推的 */
  profileHint?: string;
  /** 同一個地點一天有好幾個時段：每個時段的開始、結束時間 */
  slots?: Array<{ startAt: number; endAt: number; endOpen?: boolean }>;
}

/** 我的回報（用同一個瀏覽器回報、確認放上雷達、30 天內的）：on_radar 在雷達上、attached 附在別的據點、not_listed 已結束或沒放上 */
export interface MyReport {
  postId: string;
  permalink: string;
  username: string | null;
  title: string;
  state: 'on_radar' | 'attached' | 'not_listed';
  events: number;
  eventId: number | null;
  reportedAt: number;
  /** 回報在哪個模組 */
  module?: string;
}

export interface SubmitResult {
  existed: boolean;
  outcome: LinkOutcome;
  reasons: string[];
  events: EventOut[];
  permalink: string;
  /** outcome = 'preview'：判讀結果，確認了才放上雷達 */
  preview?: PreviewItem[];
  /** 還沒放上雷達的回報：確認、說判讀錯了、補充資料都用這組代碼 */
  confirm?: { postId: string; token: string };
  /** 回報的人補充過的資料 */
  supplement?: string | null;
  /** 洋流的活動：沒放上雷達的每一場和原因 */
  failures?: FailedItem[];
  /** 判讀成不是活動（台派雷達：看不出是台派）時，AI 說的理由 */
  note?: string;
  /** 管理者審核沒通過的原因（沒寫就沒有） */
  reviewNote?: string;
  /** outcome = 'preview'：按確認是送給管理者審核，通過才放上雷達（台派雷達管理者以外的人，2026-12-11 使用者說的） */
  reviewFirst?: boolean;
  /** 洋流的活動：補充資料表單預先填好的每一場，回報的人直接改 */
  edit?: EditItem[];
  /** 車掃、掃街、車隊合成的路線：每一站的時間、會不會放上雷達 */
  routes?: RoutePreview[];
  /** outcome = 'not_listed' 而且原因確定時：直接講是哪個原因 */
  why?: {
    reason: 'already_over' | 'too_far_in_future' | 'no_start_time' | 'incomplete' | 'long_term' | 'low_confidence';
    /** reason = 'incomplete'（洋流的活動）：缺了哪些 */
    missing?: Array<'content' | 'place' | 'start'>;
    startAt?: number;
    endAt?: number;
    /** 國外活動的當地時區 */
    tz?: string | null;
    /** 太久以後才開始的：這天之後再貼就收得到 */
    reportFrom?: number;
  };
  /** 確認後放上雷達了：回報的累計（滿 5 則拿到肉乾卡、每一則一枚順幣；舊的 picks 已經不給；今天算滿了 capped） */
  reward?: {
    credits: number;
    card?: import('./api').CardClaim;
    items: import('./api').ItemCount[];
    picks?: number;
    capped?: boolean;
  };
  /** 用哪個模型判讀、花了幾秒（v1.831；活動頁、舊的回報沒有） */
  judge?: { model: string; seconds: number | null; backup?: 'credit' | 'error' };
  /** 台派雷達：判成台派、雷達上已經有這家店（不同貼文），可以補充到那家店、台派分數 +1（2026-12-13） */
  supports?: SupportOffer[];
  /** 台派雷達 outcome = 'duplicate'：店名一樣、地點離得遠，可能是另一家分店（2026-12-16） */
  elsewhere?: boolean;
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
  /** 好幾天、每天同一個時段的合成一場（web/src/edit-days.ts，2026-12-28）：最後一天那一場的開始；伺服器送來的還是一天一筆 */
  lastAt?: number | null;
  place: string;
  lat: number | null;
  lng: number | null;
  /** 只定位到鄉鎮區、路（約略位置） */
  approxArea?: string | null;
  /** 國外活動的當地時區：表單的時間照當地時間顯示 */
  tz?: string | null;
  /** 判讀結果的第幾筆（洋流以外的雷達送回去，伺服器照那一筆的種類、費用、薪資這些欄位排） */
  ref?: number;
  /** 照顧寵物、找工作：時間是工作期間的第一天、最後一天（endAt 是最後一天，同一天是 null） */
  days?: boolean;
  /** 台派雷達的店家：營業時間（沒寫是 null）、店家類型（topic-icons.ts 的 STORE_TYPES）；沒有時間 */
  hours?: string | null;
  storeType?: string;
  /** 店家的細類（2026-12-03 使用者說餐廳、美容分細類，modules.ts 的 subTypes）；沒分是 null */
  storeSub?: string | null;
  /** 這一筆是哪一種（寵物友善一則貼文可以有店家、活動、照顧寵物、走失協尋，2026-12-03）；沒有的照雷達 */
  kind?: EventKind;
  /** 寵物友善的走失協尋、撿到、送養：沒有時間（startAt、endAt 是 null），地點只到區、不能在雷達上標 */
  notice?: boolean;
}

/** 修改資料送出的一場：lat、lng 是在地圖上標的位置，沒標是 null（照地點查） */
export interface EditInput {
  title: string;
  /** 主題；沒填是 null */
  topic: string | null;
  /** 關鍵字（不含 #）；全部拿掉是空的 */
  tags: string[];
  startAt: number;
  endAt: number | null;
  /** 好幾天、每天同一個時段的：最後一天那一場的開始（伺服器拆成一天一場） */
  lastAt?: number | null;
  place: string;
  lat: number | null;
  lng: number | null;
  /** 判讀結果的第幾筆（EditItem.ref）；新加的是 null */
  ref: number | null;
  /** 台派雷達的店家：營業時間（沒填是 null）、店家類型 */
  hours?: string | null;
  storeType?: string;
  /** 店家的細類（2026-12-03）：選「不確定」或這個類型沒有細類是 null */
  storeSub?: string | null;
  /** 寵物友善：這一筆是哪一種（店家 store、活動 activity、照顧寵物 job、走失協尋 notice；2026-12-03） */
  kind?: EventKind;
}

/** 修改表單按「查地點」的結果 */
export interface LocateResult {
  found: boolean;
  lat: number | null;
  lng: number | null;
  /** 查到的地名（國外的是完整地址） */
  name: string | null;
  /** 只定位到鄉鎮區、路、城市（約略位置） */
  approxArea: string | null;
  /** 國外的當地時區 */
  tz: string | null;
}

/** 洋流的活動沒放上雷達的一場：哪一場（標題、地點）、為什麼 */
export interface FailedItem {
  title: string | null;
  place: string | null;
  /** incomplete 缺內容、地點或開始時間；unlocated 地點查不到；already_over、too_far_in_future 時間不對；low_confidence 不確定是不是活動 */
  reason: 'incomplete' | 'unlocated' | 'approximate' | 'already_over' | 'too_far_in_future' | 'low_confidence';
  missing?: Array<'content' | 'place' | 'start'>;
  /** reason = 'approximate'（車掃的站）：只定位到哪裡 */
  area?: string;
  /** reason = 'unlocated'（車掃的站）：跟另一站定位在同一點，可能查錯了 */
  sameAs?: string;
  /** 地點只寫了「本店」這類說法 */
  selfPlace?: string;
  /** 只寫了日期沒寫幾點：那天 */
  dateOnly?: number;
  startAt?: number;
  endAt?: number;
  /** 連續好幾天、原因一樣的合成一筆：最後一天那一場的開始 */
  lastAt?: number | null;
  /** 沒寫結束時間（發完為止） */
  endOpen?: boolean;
  tz?: string | null;
  reportFrom?: number;
}
