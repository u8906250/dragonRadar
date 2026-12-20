/**
 * 寵物友善雷達（module 代碼還是 dog）：2026-12-03 使用者說狗狗陪伴改成寵物友善，一個雷達收四種：
 * - 寵物友善店家、寵物服務（kind store）：跟台派、書店、景點雷達一樣記名稱、地點、營業時間、類型，放上雷達後一年內都顯示（STORE_DAYS）。
 *   餐廳、咖啡、住宿、商店、戶外場地要寫出歡迎帶寵物；寵物醫院、美容、旅館、用品店本身就算。店家廣告也收（使用者說的）
 * - 寵物活動（kind activity，extra.topic）：寵物市集、聚會、講座、義診、送養會…，只收單次的（跟其他雷達一樣）
 * - 照顧寵物（kind job）：原本狗狗陪伴的徵人、可照顧，規則照舊（要寫哪天、最多連續 7 天，防詐提醒）
 * - 走失協尋、撿到、送養（kind notice，extra.role 是 lost、found、adopt）：位置只標到區（保護隱私），
 *   走失、撿到留 14 天、送養留 30 天；原貼文改成已找到、已送養就下架，已經找到、送出去的不收，賣動物的不收
 */
import { ABROAD_RULE, activityEvent, aiTags, conf, parseLoose, str, TAGS_SCHEMA, type ExtractedEvent, type Extraction, type ExtractSpec } from './extract';
import { customTypeOptions, withCustomTypes } from './customTypes';
import { DOG_TITLES, JOB_ITEM_SCHEMA, jobEvent, jobList } from './jobs';
import { MAX_STORES, storeEvents } from './taipai';
import { CUISINE_SUBS, subPromptList, subSchema } from './subtypes';

/** 一則貼文最多幾場活動、幾則協尋送養 */
const MAX_PET_EVENTS = 6;
const MAX_NOTICES = 3;

/**
 * 寵物友善店家的類型（雷達的小圖示、類型按鈕照這個分；跟網頁的 topic-icons.ts PET_TYPES 一樣）。
 * 餐廳、咖啡、住宿跟台派雷達同名、共用 key 和圖示；其他的 key 不跟其他雷達的類型、活動主題、新增類型的圖示重複，「其他」共用
 */
export const PET_TYPES: Record<string, string> = {
  eat: '餐廳',
  cafe: '咖啡',
  stay: '住宿',
  goods: '商店',
  outdoor: '戶外場地',
  vet: '寵物醫院',
  groom: '寵物美容',
  pethotel: '寵物旅館',
  petsupply: '寵物用品',
  other: '其他',
};
/** 寵物友善店家的類型加上管理者新增的（customTypes.ts scope dog，排在「其他」前面） */
export const petTypes = (): Record<string, string> => withCustomTypes(PET_TYPES, 'dog');

/** 走失協尋、撿到、送養 */
export const NOTICE_ROLES = ['lost', 'found', 'adopt'] as const;
export type NoticeRole = (typeof NOTICE_ROLES)[number];
/** 模型沒給標題時用的 */
const NOTICE_TITLES: Record<NoticeRole, string> = { lost: '走失協尋', found: '撿到待認領', adopt: '送養' };
const CONTACTS = new Set(['form', 'line', 'dm', 'phone', 'email', 'other']);

const petPrompt = (): string => `你是「寵物友善雷達」的資料抽取器。你會收到一則台灣 Threads 貼文，判斷它是不是下面四種之一（一則可以同時有好幾種），並抽出資料：
1. stores（寵物友善店家、寵物服務）：歡迎帶寵物的餐廳、咖啡廳、民宿旅館、商店、戶外場地（公園、步道、寵物公園、露營區），還有寵物醫院、寵物美容、寵物旅館（住宿、安親）、寵物用品店。店家自己的廣告、網友推薦都收。
2. events（寵物活動）：在特定日期、時間、地點舉行，可以帶寵物或跟寵物有關的單次活動，例如寵物市集、毛孩聚會、講座、義診、送養會、運動會。
3. jobs（照顧寵物）：
   - hire（徵人）：飼主、店家在找人照顧、陪伴、遛狗或照顧其他寵物（寵物保姆、遛狗員、到府照顧、寄宿幫手）。
   - offer（可照顧）：個人說自己可以幫忙照顧、寄宿、寄養、遛狗、陪伴別人的寵物，免費或收費都算。
4. notices（走失協尋、撿到、送養）：
   - lost（走失協尋）：飼主的寵物走失了在找。
   - found（撿到待認領）：撿到、看到走失的寵物在找主人。
   - adopt（送養）：個人幫寵物找新家；收容所、狗園、中途之家刊登某一隻（或某幾隻）動物送養也算。
【回報的人補充】寫的店名、地點、營業時間、日期也可以用。

只輸出 JSON：
{
  "is_event": 是否至少有上面四種之一（布林值）,
  "reason": is_event 為 false 時，用一句話（20 字以內）說明，例如「沒寫歡迎寵物」「是賣幼犬」「已經找到了」「是心得分享」；true 則 null,
  "tags": 這則貼文的關鍵字 3～6 個，每個 2～4 字、不含 #，只寫貼文裡提到的（沒寫費用就不要寫免費），讓人搜尋得到，例如「寵物友善」「遛狗」「寄宿」「到府」「柴犬」「貓咪」「義診」「市集」「草皮」；不要寫地名、店名、日期、時間、人名、電話,
  "stores": [ 每家店一筆，最多 ${MAX_STORES} 筆 ],
  "events": [ 每一個「地點 + 時段」一筆，最多 ${MAX_PET_EVENTS} 筆 ],
  "jobs": [ 每個地點一筆，最多 6 筆 ],
  "notices": [ 每隻（或同一則一起送養的一群）動物一筆，最多 ${MAX_NOTICES} 筆 ]
}
沒有的那一種給空陣列。

stores 每筆的欄位：
- name: 店名，照貼文寫的（不要加地點）。貼文沒寫店名、要用【帳號簡介】的時候：先用那個帳號的「名稱」（帳號取的顯示名稱），去掉表情符號和「｜」後面的介紹；名稱看不出是店名（只是人名、口號；只有一個英文名字或暱稱、看不出是哪種店的也算）時才用簡介裡寫的店名；都沒有最後才用帳號（@ 後面的英文）
- type: 類型，只能選一個：eat（餐廳、小吃、早午餐）、cafe（咖啡廳、甜點）、stay（民宿、旅館、露營區等可以帶寵物住的）、goods（可以帶寵物進去的商店、商場、百貨）、outdoor（戶外場地：公園、步道、草地、寵物公園、海灘）、vet（寵物醫院、動物醫院）、groom（寵物美容、洗澡）、pethotel（寵物旅館、寵物安親、寵物寄宿的店）、petsupply（寵物用品店、寵物食品）${customTypeOptions('dog')}、other（其他）
- sub: 料理（細類），只有 type 是 eat 才填，其他類型填 null；照店名、貼文看得出來的選一個，看不出來填 null，不要猜：${subPromptList(CUISINE_SUBS)}
- hours: 營業時間，照貼文（或店家帳號的簡介）寫的整理成一行，例如「週二至週日 11:00–20:00，週一公休」；沒寫則 null，不要自己猜
- place_text: 貼文原文中的店址、地點
- place_query: 給地圖搜尋用：有門牌就用門牌；貼文寫了縣市才加縣市，例如「台北市大安區復興南路一段 100 號」；沒寫門牌時用店名加路名或地標（例如「汪喵咖啡 師大路」）；只寫店名就只填店名，不要自己猜縣市；沒寫則 null
- confidence: 0 到 1 的信心分數

events 每筆的欄位：
- topic: 這一場的主題，2～4 字，例如「市集」「聚會」「講座」「義診」「送養會」「運動會」「工作坊」；看不出來則 null，不要只寫「活動」
- title: 16 字以內的短標題，要有地點加做什麼，例如「華山寵物市集」「大安森林公園柯基聚會」
- start_at: 開始時間，ISO 8601 含時區，例如 2026-12-12T10:00:00+08:00；相對日期（今天、明天、週六）以「貼文發布時間」換算；沒寫則 null
- end_at: 結束時間，同格式；沒寫則 null
- place_text: 貼文原文中的地點
- place_query: 給地圖搜尋用：有地址就用地址；貼文寫了縣市才加縣市；沒寫則 null
- confidence: 0 到 1 的信心分數

jobs 每筆的欄位：
- role: "hire" 或 "offer"
- title: 16 字以內的短標題，地點加內容，例如「大安區狗狗陪伴員」「信義區遛狗員」「台中市區免費寄宿照顧」
- place_text: 貼文原文中的工作地點
- place_query: 給地圖搜尋用。有門牌就用門牌並補上縣市（例如「台北市大安區忠孝東路三段268號」）；只寫區就寫「台北市 大安區」；沒寫地點則 null
- work_from: 工作期間第一天，YYYY-MM-DD；「11/20-11/30」的第一天是 11/20；相對日期以發文時間換算；沒寫則 null
- work_to: 工作期間最後一天，YYYY-MM-DD；沒寫則 null
- slots: 每天的工作時段，24 小時制，例如「上午 9:00－12:00 下午 15:00－18:00」→ ["09:00-12:00", "15:00-18:00"]；沒寫則 []
- pay: 薪資或費用原文，例如「時薪 300 元」「一天 1500 元」「免費」；沒寫則 null
- employer: hire 填雇主、店家、公司或單位的名稱；offer 填提供照顧的店家或單位名稱（個人則 null）；只寫「僱主」「飼主」「我們」沒寫名字則 null
- contact: 怎麼聯絡：form（填表單、Google 表單）、line（加 LINE、LINE ID）、dm（私訊、留言）、phone（打電話）、email、other；沒寫則 null
- requirements: 工作內容與條件（offer 是可以照顧的方式與條件，例如「飼主自備飼料、用品」）的摘要，30 字以內；沒寫則 null
- confidence: 0 到 1 的信心分數

notices 每筆的欄位：
- role: "lost"、"found" 或 "adopt"
- title: 16 字以內的短標題，區加動物，例如「大安區走失柴犬」「信義區撿到橘貓」「中和送養三花貓」；不要寫路名、門牌、地標
- animal: 什麼動物，例如「柴犬」「橘貓」「米克斯幼犬」；沒寫則 null
- area_text: 貼文原文寫的走失、撿到、送養所在的縣市、區或鄉鎮（只抄這幾個字，例如「大安區」「新北市中和」）；只寫了路名、地標、沒寫區則 null
- area: 給地圖用的「縣市 區」，例如「台北市 大安區」「新北市 中和區」：照貼文寫的區；只寫了路名、地標時，照路名、地標判斷在哪一區；看不出區就只寫縣市；都看不出則 null。只能寫到區，不要寫路名、門牌、地標
- date: 走失、撿到的日期 YYYY-MM-DD（相對日期以發文時間換算）；送養或沒寫則 null
- features: 特徵摘要 30 字以內，例如「紅色項圈、有晶片、右耳缺角」「2 歲、已結紮、親人」；不要抄電話、地址、人名；沒寫則 null
- contact: 怎麼聯絡：form、line、dm、phone、email、other（同 jobs）；沒寫則 null
- confidence: 0 到 1 的信心分數

規則：
${ABROAD_RULE}
- 餐廳、咖啡、住宿、商店、戶外場地要寫出歡迎寵物（例如「寵物友善」「可以帶狗」「毛孩可入內」「有寵物餐」「不落地也可以」），只是一般的店、沒提到寵物的不收；寵物醫院、寵物美容、寵物旅館、寵物用品店本身就收。
- 賣寵物、繁殖、販售幼犬幼貓、收費的「送養」、想領養（徵求寵物）的不收。
- 已經找到、已經回家、已經送養、已經被領養的（例如「已尋獲」「已找到家」「送養成功」）不收。
- 活動只收單次的：每週固定的課程、長期的服務不收；寵物活動沒寫哪天、沒寫地點的 confidence 必須低於 0.5。
- jobs 的寵物旅館、美容、訓練等店家的服務是 stores，不是 jobs；寵物活動、心得分享不是 jobs。
- notices 只寫到區：area、area_text、title 都不要寫路名、巷弄、門牌、地標、社區名稱（保護隱私）。
- 心得分享、萌照、新聞、寵物知識、沒寫地點也沒寫店名的，is_event 為 false，全部給空陣列。
- 不要編造貼文裡沒有的店名、地點、時間、營業時間。
- 貼文最後如果有「【帳號簡介】」，那是發文帳號、貼文標記的帳號的名稱和簡介。帳號是這家店自己的（帳號名稱或簡介跟店名對得上）時：貼文沒寫的店名、地址、營業時間可以用簡介寫的，貼文自己寫了以貼文為準；不是這家店自己的帳號（例如推薦的網友）時，簡介的地址、營業時間不要用。
- 內容開頭是「【Threads 個人頁】」時：回報的人貼的是帳號的個人頁，沒有貼文，下面的名稱、簡介就是這家店自己的帳號。只判斷這個帳號是不是寵物友善店家或寵物服務：stores 最多一筆，events、jobs、notices 都給空陣列。店名照 name 的寫法（先用「名稱」那一行），類型、地點、營業時間照簡介寫的；餐廳、咖啡、住宿、商店、戶外場地一樣要名稱或簡介寫出歡迎寵物才收，寵物醫院、寵物美容、寵物旅館、寵物用品店本身就收；個人、網紅、寵物自己的帳號、網拍、沒有實體店面的不收。`;

const petSchema = (): Record<string, unknown> => ({
  type: 'object',
  properties: {
    is_event: { type: 'boolean' },
    reason: { type: ['string', 'null'] },
    tags: TAGS_SCHEMA,
    stores: {
      type: 'array',
      maxItems: MAX_STORES,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { type: 'string', enum: Object.keys(petTypes()) },
          // 2026-12-03 使用者說餐廳分細類（subtypes.ts）
          sub: subSchema(Object.keys(CUISINE_SUBS)),
          hours: { type: ['string', 'null'] },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['name', 'type', 'sub', 'hours', 'place_text', 'place_query', 'confidence'],
      },
    },
    events: {
      type: 'array',
      maxItems: MAX_PET_EVENTS,
      items: {
        type: 'object',
        properties: {
          topic: { type: ['string', 'null'] },
          title: { type: 'string' },
          start_at: { type: ['string', 'null'] },
          end_at: { type: ['string', 'null'] },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['topic', 'title', 'start_at', 'end_at', 'place_text', 'place_query', 'confidence'],
      },
    },
    jobs: { type: 'array', maxItems: 6, items: JOB_ITEM_SCHEMA },
    notices: {
      type: 'array',
      maxItems: MAX_NOTICES,
      items: {
        type: 'object',
        properties: {
          role: { type: 'string', enum: [...NOTICE_ROLES] },
          title: { type: 'string' },
          animal: { type: ['string', 'null'] },
          area_text: { type: ['string', 'null'] },
          area: { type: ['string', 'null'] },
          date: { type: ['string', 'null'] },
          features: { type: ['string', 'null'] },
          contact: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['role', 'title', 'animal', 'area_text', 'area', 'date', 'features', 'contact', 'confidence'],
      },
    },
  },
  required: ['is_event', 'reason', 'tags', 'stores', 'events', 'jobs', 'notices'],
});

const objects = (v: unknown, max: number): Array<Record<string, unknown>> =>
  Array.isArray(v) ? v.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e)).slice(0, max) : [];

/**
 * 一則走失協尋、撿到、送養：place_text 是貼文自己寫的區（判讀亂碼的檢查 placeFidelity 看它有沒有出現在原文），
 * place_query 是 AI 整理的「縣市 區」；放上雷達時（events.ts planNotices）兩個都換成查到的區。角色看不懂的不列
 */
export function noticeEvent(n: Record<string, unknown>): ExtractedEvent | null {
  const role = (str(n.role) ?? '').toLowerCase() as NoticeRole;
  if (!NOTICE_ROLES.includes(role)) return null;
  const animal = str(n.animal);
  const date = str(n.date);
  const contact = (str(n.contact) ?? '').toLowerCase();
  return {
    kind: 'notice',
    title: [...(str(n.title) ?? `${NOTICE_TITLES[role]}${animal ? `：${animal}` : ''}`)].slice(0, 40).join(''),
    item: animal,
    start_at: null,
    end_at: null,
    place_text: str(n.area_text),
    place_query: str(n.area),
    confidence: conf(n.confidence),
    spot: false,
    until: null,
    extra: {
      role,
      animal,
      date: date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null,
      features: str(n.features),
      contact: CONTACTS.has(contact) ? contact : null,
    },
  };
}

/** 判讀結果：照 店家、活動、照顧寵物、走失協尋送養 的順序排成一串（kind 各自不同） */
export function normalizePets(raw: unknown): Extraction | null {
  const obj = parseLoose(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const isEvent = o.is_event === true || o.is_event === 'true';
  const events: ExtractedEvent[] = [
    // 寵物友善店家沒有帳號簡介讀的記號（台派那套的「從簡介讀的」不用）
    ...storeEvents(o.stores, petTypes(), '寵物友善店家', () => null, 'dog'),
    ...objects(o.events, MAX_PET_EVENTS).map(activityEvent),
    ...jobList(o.jobs).map((j) => jobEvent(j, DOG_TITLES)),
    ...objects(o.notices, MAX_NOTICES)
      .map(noticeEvent)
      .filter((e): e is ExtractedEvent => !!e),
  ];
  return {
    is_event: isEvent,
    reason: isEvent ? null : (str(o.reason)?.slice(0, 60) ?? null),
    events: isEvent ? events : [],
    tags: aiTags(o, isEvent),
  };
}

/**
 * 寵物友善收 Threads 個人頁（2026-12-09 使用者說，例子是寵物友善咖啡廳的帳號）：跟台派、書店、美食一樣只判斷店家，
 * 判讀說明同一份（「【Threads 個人頁】」那條），只留一家店；沒有店家就是不收
 */
export function normalizePetProfile(raw: unknown): Extraction | null {
  const x = normalizePets(raw);
  if (!x?.is_event) return x;
  const stores = x.events.filter((e) => e.kind === 'store').slice(0, 1);
  return stores.length > 0 ? { ...x, events: stores } : { ...x, is_event: false, events: [], reason: x.reason ?? '不是寵物友善店家' };
}

/** 寵物友善雷達的判讀：判讀時才組判讀說明、schema（管理者新增的店家類型隨時會變） */
export const PET_SPEC: ExtractSpec = {
  get system() {
    return petPrompt();
  },
  get schema() {
    return petSchema();
  },
  normalize: normalizePets,
};

/** 寵物友善的個人頁判讀：說明、schema 跟貼文同一份，只留店家 */
export const PET_PROFILE_SPEC: ExtractSpec = {
  get system() {
    return petPrompt();
  },
  get schema() {
    return petSchema();
  },
  normalize: normalizePetProfile,
};
