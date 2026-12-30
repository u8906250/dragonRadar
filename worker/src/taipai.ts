/**
 * 台派雷達：台派店家（店家自己表態、或網友推薦、整理的台派店家）。
 * 每家店只記名稱、地點、營業時間和店家類型；不是單次的活動，放上雷達後一直顯示（STORE_DAYS），
 * 原貼文刪除、回報問題由管理者下架才拿掉。營業時間讀成每週的時段（hours.ts），雷達照這個標營業中、休息中。
 * 是店家但看不出是台派的（v1.771 使用者說「如果無法判斷為台派店家，可回報給管理員判斷」）：照樣讀出店家資料，
 * 回報的人可以送給管理者判斷（NOT_TAIPAI），通過才放上雷達。
 */
import { ABROAD_RULE, aiTags, conf, isSelfPlace, parseLoose, str, TAGS_SCHEMA, type ExtractedEvent, type Extraction, type ExtractSpec } from './extract';
import { customTypeOptions, withCustomTypes } from './customTypes';
import { isAdminOnly } from './geocode';
import { joinDayLines, parseHours } from './hours';
import type { ModuleId } from './modules';
import { BEAUTY_SUBS, CUISINE_SUBS, isSubOf, SHOP_SUBS, subPromptList, subSchema } from './subtypes';
import { cleanTaipaiWord, SEED_TAIPAI_WORDS, type TaipaiWordLists } from './taipaiWords';

/** 一則貼文最多幾家（「台派店家推薦」這種清單） */
export const MAX_STORES = 10;
/** 看不出是台派時，AI 抓幾個可能是台派的說法給管理者判斷 */
export const MAX_HINTS = 3;
/** 放上雷達後顯示多久：一年後店家還在的話再回報一次 */
export const STORE_DAYS = 365;
/** 判讀結果的 early：是店家，但看不出是台派，要送給管理者判斷才放得上雷達 */
export const NOT_TAIPAI = 'not_taipai';

/** 店家類型（雷達、地圖的小圖示和類型按鈕照這個分；跟網頁的 topic-icons.ts STORE_TYPES 一樣） */
export const STORE_TYPES: Record<string, string> = {
  // 2026-12-01 使用者說「餐廳小吃」改「餐廳」、「咖啡甜點」改「咖啡」：代碼照舊，小吃、甜點店照舊判成這兩類
  // 2026-12-03 使用者說餐廳、美容分細類（subtypes.ts）：冰品、早午餐改算餐廳（原本算咖啡）
  eat: '餐廳',
  cafe: '咖啡',
  drink: '飲料',
  bar: '酒吧',
  book: '書店',
  shop: '選物雜貨',
  // v1.795 使用者說美髮美容改成美容、新增桌遊
  beauty: '美容',
  stay: '住宿',
  clinic: '醫療',
  // v1.797 使用者說新增健身（波力路器械皮拉提斯）
  fitness: '瑜伽健身', // v1.902 使用者說改名
  game: '桌遊',
  // 2026-11-29 使用者說可以新增類型：藝廊、劇場、戲院這些藝文空間（市民之夜的店家有展覽間、戲院）
  arts: '藝文展演',
  // 2026-11-27 使用者說新增場地租借（場租空間、活動空間）
  venue: '場地租借',
  other: '其他',
};
/** 店家類型加上管理者新增的（customTypes.ts，排在「其他」前面） */
export const storeTypes = (): Record<string, string> => withCustomTypes(STORE_TYPES, 'taipai');
export const isStoreType = (v: unknown): v is string => typeof v === 'string' && Object.prototype.hasOwnProperty.call(storeTypes(), v);

const quoted = (words: string[]): string => words.map((w) => `「${w}」`).join('');

/**
 * 台派雷達的判讀說明：哪些說法算台派照管理者在管理頁決定的台派用詞（taipaiWords.ts）；
 * 飄帶是 v1.769 使用者決定算的，管理者改成不算台派時，發飄帶的說明也拿掉
 */
export function taipaiPrompt(words: TaipaiWordLists): string {
  const ribbon = !words.rejected.includes('飄帶');
  return `你是「台派雷達」的資料抽取器。你會收到一則台灣 Threads 貼文，判斷它是不是在介紹實體店家、看不看得出是台派店家，並抽出每一家店的資料。

台派店家：貼文寫出這家店是台派、挺台灣，可以是店家自己表態，也可以是網友推薦、整理的台派店家清單。${
    words.adopted.length > 0 ? `\n【台派用詞】管理者採用的說法，貼文寫到這些（或意思一樣的說法）就算台派：${quoted(words.adopted)}` : ''
  }${words.rejected.length > 0 ? `\n【不算台派的用詞】管理者決定不算台派的說法：${quoted(words.rejected)}；只靠這些說法（或意思一樣的說法）看不出是台派，taipai 填 false。` : ''}${
    ribbon ? '\n店家在店裡發飄帶（也寫成「漂帶」，例如「歡迎來拿飄帶」「店裡有飄帶可以索取」）也算台派；這種貼文收的是發飄帶的這家店本身（照店家的資料列），不是發放活動。' : ''
  }
店家自己的帳號發的貼文，內容不一定要介紹自己：表態（例如鼓勵回家投票、在店裡放小卡貼紙讓人索取）、公告、在自己店裡辦的活動（例如放映、直播放送、講座、聚會）都算這家店（is_event 為 true，照店家的資料列，店名、地址、營業時間可以用【帳號簡介】的，店名照下面 name 的寫法）；有沒有台派照上面判斷，貼文裡在店裡辦的活動、說的話（例如支持哪位候選人、「洋流好店」）也可以看。
【回報的人補充】寫了為什麼是台派的也算。
看不出是台派的店家（單純的美食心得、店家廣告、新開幕）照樣列出店家資料，taipai 填 false，之後由管理者判斷。

只輸出 JSON：
{
  "is_event": 是否在介紹實體店家（布林值；看不出是台派的店家也是 true）,
  "taipai": 看不看得出這些店家是台派（布林值）；is_event 為 false 時填 false,
  "reason": is_event 或 taipai 為 false 時，用一句話（20 字以內）說明，例如「沒寫這家店是台派」「是抵制名單」「沒寫店名」；都是 true 則 null,
  "taipai_by": taipai 為 true 時，判成台派的依據，一個 2～8 字的短詞：跟【台派用詞】意思一樣就照抄那個詞（例如「台派老闆」填「台派」、「歡迎來拿飄帶」填「飄帶」），都不像才照貼文的說法自己寫一個短詞；taipai 為 false 時填 null,
  "taipai_hints": is_event 為 true、taipai 為 false 時，貼文或店家簡介裡可能是在表態台派、可以讓管理者判斷算不算的說法，最多 3 個，照原文抄 2～10 字的短詞，例如「回家投票」「守護民主」「台灣加油」；不要抄店名、地名、商品、營業時間；完全沒有就填 []；其他情況填 [],
  "tags": 店家特色的關鍵字 3～6 個，每個 2～4 字、不含 #，只寫貼文、簡介裡提到的這家店賣什麼、是什麼店、有什麼設施服務，讓人搜尋得到，例如「咖啡」「早午餐」「司康」「寵物友善」「插座」「手作」；不要寫台派、選舉、政治、表態的字（例如「台派」「飄帶」「投票」「選舉」「應援」「民主」、候選人、政黨），也不要寫地名、店名、時間、人名、這次活動的字（例如「直播」「抽獎」「聚會」）,
  "events": [ 每家店一筆，最多 ${MAX_STORES} 筆 ]
}

events 每筆的欄位：
- name: 店名，照貼文寫的（不要加地點）。貼文沒寫店名、但「📍 貼文的地點標記」是一家店的名稱時，用標記的店名（介紹的就是那家店，信心不用因此降低）。「台派咖啡店」「我們店」「本店」「未知」這種泛稱不是店名，真的不知道就填 null。貼文沒寫店名、要用【帳號簡介】或個人頁的時候：先用那個帳號的「名稱」（帳號取的顯示名稱，多半就是店名），去掉表情符號和「｜」後面的介紹；名稱看不出是店名（只是人名、口號；只有一個英文名字或暱稱、看不出是哪種店的，例如「Amy」「阿明」，也算人名）或跟 @ 後面的帳號一樣時，才用簡介裡寫的店名；都沒有最後才用帳號（@ 後面的英文）
- type: 店家類型，只能選一個：eat（餐廳、小吃、便當、早餐店、早午餐、冰品、豆花甜湯）、cafe（咖啡廳、甜點、麵包）、drink（手搖飲、果汁、茶飲）、bar（酒吧、居酒屋、精釀啤酒）、book（書店、獨立書店）、shop（服飾、雜貨、文創、選物、花店、超市等賣東西的店）、beauty（美髮、美甲、美容、按摩）、stay（民宿、旅館、背包客棧）、clinic（診所、牙醫、藥局、動物醫院）、fitness（健身房、瑜伽、皮拉提斯、拳擊、運動教室）、game（桌遊店、桌遊休閒館、桌遊咖啡）、arts（藝文展演：藝廊、展覽空間、劇場、戲院、livehouse、表演場地）、venue（場地租借：場租空間、活動空間、會議室、攝影棚、派對空間）${customTypeOptions('taipai')}、other（其他）
- sub: 細類，只有 type 是 eat、beauty 或 shop 才填，其他類型填 null；照店名、貼文、簡介看得出來的選一個，看不出來填 null，不要猜：
  - eat 的料理：${subPromptList(CUISINE_SUBS)}
  - beauty：${subPromptList(BEAUTY_SUBS)}
  - shop（主要賣什麼）：${subPromptList(SHOP_SUBS)}
- hours: 營業時間，照貼文（或店家帳號的簡介）寫的整理成一行，例如「週二至週日 11:00–20:00，週一公休」「平日 09:30–20:30，假日 10:00–18:00」；沒寫則 null，不要自己猜
- place_text: 貼文原文中的店址、地點。只寫「本店」「店裡」「門市」「現場」這種不算地點，place_text、place_query 都給 null（不要只填縣市）
- place_query: 給地圖搜尋用：有門牌就用門牌；貼文寫了縣市才加縣市，例如「台北市大安區復興南路一段 100 號」；沒寫門牌時用店名加路名或地標（例如「慢工咖啡 師大路」），不要只填路名；只寫店名就只填店名，不要自己猜縣市；沒寫則 null
- from_profile: 這一家哪些資料是從【帳號簡介】讀的（貼文沒寫、簡介寫了）："taipai"（是台派）、"name"（店名）、"hours"（營業時間）、"place"（地點）；都是貼文寫的則空陣列
- confidence: 0 到 1 的信心分數

規則：
${ABROAD_RULE}
- 單純的美食心得、店家廣告、新開幕，沒寫跟台派有關的：is_event 為 true、taipai 為 false，照樣列出每一家店。
- 抵制、黑名單、批評某家店（「不要去 xx」「xx 是紅色店家」）不收，is_event 為 false。
- 沒有實體店面的（網拍、外送、線上課程）不收；市集擺攤、別人辦的活動、在別的地方辦的活動不收。店家自己的帳號說在自己店裡辦的活動收的是這家店（照上面）。
- 攤車、行動咖啡、常跑市集的店家，有寫固定的落腳地點（例如「暫時落腳於…」「駐點在…」「固定在…」某條街、巷弄、地址）和營業時間或店休日的，算實體店家（is_event 為 true），地點用那個固定地點；只有跑市集、出攤看公告、沒有固定地點的照舊不收。
- 介紹好幾家店時，沒寫店名也沒寫地點的那一家不要列；整則只有一家的照樣列，不知道的 name、place_text、place_query 給 null，回報的人會補；只有店名的也可以列，confidence 低一點。
- 內文沒寫這家店的地點、但最後有「📍 貼文的地點標記：XX」時（發文時選的地點），用標記的地點：place_text、place_query 都填「XX」。有【帳號簡介】而且那是這家店自己的帳號、簡介寫了地址的，用簡介的地址。標記只有縣市、鄉鎮區（例如「台北市」「Taipei, Taiwan」）的不是店址，place_text 不要填它；貼文介紹好幾家店、看不出標記是哪一家的，也不要用。
- 不要編造貼文裡沒有的店名、地點、營業時間。
- 貼文最後如果有「【帳號簡介】」，那是發文帳號、貼文標記的帳號的名稱和簡介。帳號是這家店自己的（帳號名稱或簡介跟店名對得上）時：
  - 簡介寫了這家店是台派、挺台灣${ribbon ? '，或寫了店裡發飄帶' : ''}，也算台派；
  - 貼文沒寫的店名、地址、營業時間，可以用簡介寫的；
  - 貼文自己寫了以貼文為準。
  不是這家店自己的帳號（例如推薦的網友自己的帳號）：簡介寫台派也不算這家店是台派，簡介的地址、營業時間也不要用。
- 內容開頭是「【Threads 個人頁】」時：回報的人貼的是帳號的個人頁，沒有貼文，下面的名稱、簡介就是這家店自己的帳號。照名稱、簡介判斷是不是實體店家（is_event）、店名（照 name 的寫法，先用名稱）、類型、地點、營業時間；是不是台派也只看簡介，簡介寫了台派、挺台灣才算，只看名稱看不出來的 taipai 填 false（之後由管理者判斷）。只會有這一家，events 最多一筆，from_profile 照簡介讀到的填。`;
}

const taipaiSchema = (): Record<string, unknown> => ({
  type: 'object',
  properties: {
    is_event: { type: 'boolean' },
    taipai: { type: 'boolean' },
    reason: { type: ['string', 'null'] },
    taipai_by: { type: ['string', 'null'] },
    taipai_hints: { type: 'array', maxItems: MAX_HINTS, items: { type: 'string' } },
    tags: TAGS_SCHEMA,
    events: {
      type: 'array',
      maxItems: MAX_STORES,
      items: {
        type: 'object',
        properties: {
          // 不知道店名可以留空（2026-12-23：只能填字的時候 AI 會填「未知」「台派咖啡店」）
          name: { type: ['string', 'null'] },
          type: { type: 'string', enum: Object.keys(storeTypes()) },
          // 2026-12-03 使用者說餐廳、美容分細類（subtypes.ts）
          sub: subSchema([...Object.keys(CUISINE_SUBS), ...Object.keys(BEAUTY_SUBS), ...Object.keys(SHOP_SUBS)]),
          hours: { type: ['string', 'null'] },
          from_profile: { type: 'array', items: { type: 'string', enum: ['taipai', 'name', 'hours', 'place'] } },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['name', 'type', 'sub', 'hours', 'place_text', 'place_query', 'from_profile', 'confidence'],
      },
    },
  },
  required: ['is_event', 'taipai', 'reason', 'taipai_by', 'taipai_hints', 'tags', 'events'],
});

/** 營業時間最多幾個字（AI 判讀的）；補充資料網友自己填的可以到 HOURS_TEXT_MAX（貼得下 Google 地圖複製的一整週，2026-11-30 使用者說的） */
export const HOURS_MAX = 100;
export const cleanHours = (v: unknown, max = HOURS_MAX): string | null => {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return t ? [...t].slice(0, max).join('') : null;
};

/**
 * 一家店存在 events.extra 的欄位：類型（types 是這個雷達的店家類型）、營業時間（原文和讀出來的每週時段）、
 * 細類（2026-12-03 使用者說餐廳、美容分細類；module 是哪個雷達，不是這個雷達這個類型的細類就不帶）
 */
export function storeExtra(type: unknown, hours: string | null, types: Record<string, string> = storeTypes(), sub: unknown = null, module: ModuleId = 'taipai'): Record<string, unknown> {
  // Google 地圖複製的「星期一 休息 星期二 …」先整理成「週一公休，…」（v1.880），卡片上好讀
  const h = hours ? joinDayLines(hours) : hours;
  const t = typeof type === 'string' && Object.prototype.hasOwnProperty.call(types, type) ? type : 'other';
  const s = typeof sub === 'string' ? sub.trim().toLowerCase() : null;
  return { type: t, ...(isSubOf(module, t, s) ? { sub: s } : {}), hours: h, open: parseHours(h) };
}

/** 從帳號簡介讀的是哪幾項（預覽、詳細資料寫明「店家帳號簡介寫的」）：沒有就不帶 */
export const PROFILE_FIELDS = ['taipai', 'name', 'hours', 'place'] as const;
export function profileFields(v: unknown): { from_profile?: string[] } {
  const list = Array.isArray(v) ? PROFILE_FIELDS.filter((f) => v.includes(f)) : [];
  return list.length > 0 ? { from_profile: list } : {};
}

/** AI 不知道店名時填的泛稱（2026-12-23）：「未知」「台派咖啡店」「這家店」，拿去查地圖會對到不相干的店 */
const GENERIC_NAME_RE = /^(?:未知|不明|不詳|未提供|沒寫|無|(?:未知|無名|台派|臺派|挺台|本土|這家|這間|一家|一間|某家|某間|我們|我們家)的?(?:店名|店家|小店|店|(?:咖啡|書|早餐|飲料|小吃|麵包|甜點)店|咖啡廳|咖啡館|餐廳|酒吧|民宿|工作室))$/;

/**
 * 判讀結果的每一家店（台派雷達、書店雷達共用）：沒寫店名也沒寫地點的不列，只有店名的拿店名去查；
 * types 是這個雷達的店家類型，fallback 是沒寫店名時的名稱，fromProfile 是這一家哪些資料是從帳號簡介讀的；
 * module 有給的雷達讀細類（sub，2026-12-03 台派、美食、寵物友善的餐廳、美容），不是那個類型的細類不收
 */
export function storeEvents(
  raw: unknown,
  types: Record<string, string>,
  fallback: string,
  fromProfile: (e: Record<string, unknown>) => unknown,
  module?: ModuleId,
  /** 這個雷達自己多記的欄位（公民雷達同一件事的其他地點，2026-12-13） */
  more?: (e: Record<string, unknown>) => Record<string, unknown>,
): ExtractedEvent[] {
  const list = Array.isArray(raw) ? raw.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e)).slice(0, MAX_STORES) : [];
  return list.flatMap((e): ExtractedEvent[] => {
    const name = module === 'taipai' && GENERIC_NAME_RE.test(str(e.name) ?? '') ? null : str(e.name);
    const placeText = str(e.place_text);
    const placeQuery = str(e.place_query);
    const blank = !name && !placeText && !placeQuery;
    // 台派雷達整則只有這一家的留著（2026-12-23）：會去讀帳號簡介，再沒有就請回報的人補店名、地點
    if (blank && !(module === 'taipai' && list.length === 1)) return [];
    const type = (str(e.type) ?? '').toLowerCase();
    return [
      {
        kind: 'store',
        title: blank ? '' : [...(name ?? placeText ?? fallback)].slice(0, 40).join(''),
        item: null,
        start_at: null,
        end_at: null,
        // 只有店名：拿店名去查
        place_text: placeText ?? name,
        place_query: placeQuery ?? (placeText ? null : name),
        confidence: conf(e.confidence),
        spot: false,
        until: null,
        // 沒寫店名（標題是地點或「台派店家」）：記著，回報的貼文會再去讀店家帳號的簡介找店名（v1.796 使用者說沒寫店名可以到簡介看）
        extra: { ...storeExtra(type, cleanHours(e.hours), types, module ? e.sub : null, module), ...profileFields(fromProfile(e)), ...(name ? {} : { no_name: true }), ...(more ? more(e) : {}) },
      },
    ];
  });
}

/**
 * 店家的地點只寫「本店」「店裡」（2026-12-23 使用者說活動雷達的這個檢查台派雷達也要）：當成沒寫地點，不拿「本店」去查地圖。
 * 有店名的跟只寫店名的一樣拿店名去查（AI 給的縣市、鄉鎮區留在前面）；店名也沒寫（或店名就填「本店」）的留空：
 * 會去讀帳號簡介，再沒有就請回報的人補。查詢有寫店名、地址的照用
 */
export function dropSelfStorePlace(ex: ExtractedEvent): boolean {
  const words = (ex.place_query ?? '').split(/\s+/).filter(Boolean);
  const rest = words.filter((w) => !isSelfPlace(w));
  const area = rest.join(' ');
  const textSelf = isSelfPlace(ex.place_text);
  if ((area && !isAdminOnly(area)) || (!textSelf && rest.length === words.length)) return false;
  const name = ex.extra?.no_name === true || isSelfPlace(ex.title) ? null : ex.title;
  const place = textSelf ? name : (ex.place_text ?? name);
  if (!name) ex.title = place ?? '';
  ex.place_text = place;
  ex.place_query = place && area ? `${area} ${place}` : place;
  return true;
}

/** AI 抓的可能是台派的說法：整理成短詞、去掉重複和管理者決定不算的 */
export function taipaiHints(v: unknown, rejected: string[] = []): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const w = cleanTaipaiWord(x);
    if (w && [...w].length >= 2 && !out.includes(w) && !rejected.includes(w)) out.push(w);
  }
  return out.slice(0, MAX_HINTS);
}

/** rejected 是管理者決定不算台派的用詞：只靠這些判成台派的當成看不出是台派（送管理者判斷） */
export function normalizeTaipai(raw: unknown, rejected: string[] = []): Extraction | null {
  const obj = parseLoose(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const isEvent = o.is_event === true || o.is_event === 'true';
  // 判成台派的依據（台派用詞）
  const word = cleanTaipaiWord(o.taipai_by);
  const refused = word !== null && rejected.includes(word);
  // 沒說是台派（漏了這一欄也算）、依據是管理者決定不算的：等管理者判斷
  const taipai = (o.taipai === true || o.taipai === 'true') && !refused;
  // 看不出是台派：「台派是從簡介讀的」不成立
  const events = storeEvents(o.events, storeTypes(), '台派店家', (e) => (taipai ? e.from_profile : Array.isArray(e.from_profile) ? e.from_profile.filter((f) => f !== 'taipai') : null), 'taipai');
  const sure = isEvent && taipai;
  // 看不出是台派：AI 抓的可能是台派的說法，管理者判斷時看（管理者決定不算的不列）
  const hints = isEvent && !taipai ? taipaiHints(o.taipai_hints, rejected) : [];
  return {
    is_event: isEvent,
    ...(isEvent && !taipai ? { not_taipai: true } : {}),
    reason: sure ? null : isEvent && refused ? `「${word}」管理者決定不算台派` : (str(o.reason)?.slice(0, 60) ?? null),
    ...(sure && word ? { taipai_word: word } : {}),
    ...(hints.length > 0 ? { taipai_hints: hints } : {}),
    events: isEvent ? events : [],
    tags: aiTags(o, isEvent),
  };
}

/** 台派雷達的判讀：照管理者決定的台派用詞 */
export const taipaiSpec = (words: TaipaiWordLists): ExtractSpec => ({ system: taipaiPrompt(words), schema: taipaiSchema(), normalize: (raw) => normalizeTaipai(raw, words.rejected) });
/** 台派雷達的判讀（原本的例子；實際判讀照資料庫裡的台派用詞） */
export const TAIPAI_SPEC: ExtractSpec = taipaiSpec(SEED_TAIPAI_WORDS);
