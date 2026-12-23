/**
 * 景點雷達（2026-12-02 使用者說新增景點雷達，選了只收大家回報、沒寫開放時間的照常顯示、卡片放回報貼文的第一張圖）：
 * 介紹值得去走走的地方（自然風景、古蹟、廟宇、博物館、公園、老街夜市、農場、車站…）的 Threads 貼文。
 * 跟台派、書店雷達一樣是「店家」那套（kind store）：每個景點記名稱、地點、開放時間和景點類型，放上雷達後一年內都顯示（STORE_DAYS）。
 * 餐廳、咖啡、店家（美食、台派雷達）、活動（活動雷達）、住宿不收。照片見 sightPhotos.ts
 *
 * 景點規劃（2026-12-08 使用者說景點雷達新增景點規劃分享，參考一則「台南中西區散步紀錄」：第一站杏源咖啡、第二站友愛牛肉湯、第三站蝸牛巷）：
 * 選了 AI 自動認、每一站都收（咖啡、餐廳也算一站）、大家都能分享、雷達上編號＋虛線連起來。
 * 貼文照順序去好幾個地方（第一站、行程、一日遊、散步路線）時，AI 給規劃的名稱（plan_title），每一站的 extra.plan 記 { title, n }（第幾站）
 */
import { ABROAD_RULE, aiTags, parseLoose, str, TAGS_SCHEMA, type Extraction, type ExtractSpec } from './extract';
import { customTypeOptions, withCustomTypes } from './customTypes';
import { MAX_STORES, storeEvents } from './taipai';

/** 景點類型（雷達的小圖示、類型按鈕照這個分；跟網頁的 topic-icons.ts SIGHT_TYPES 一樣）。key 不跟其他雷達的類型、活動主題重複，「其他」共用 */
export const SIGHT_TYPES: Record<string, string> = {
  nature: '自然風景',
  spring: '溫泉',
  history: '古蹟歷史',
  temple: '廟宇',
  museum: '藝文展館',
  park: '公園親子',
  street: '老街夜市',
  farm: '農場觀光工廠',
  rail: '鐵道車站',
  // 景點規劃裡的餐廳、咖啡（2026-12-08）：跟台派、寵物友善的名稱一樣，共用 key
  eat: '餐廳',
  cafe: '咖啡',
  // 自己排的規劃、手動新增用的（2026-12-23 使用者說類型沒有飯店選項、機場也要標）；貼文判讀照舊不收這兩種，AI 不能選
  hotel: '飯店民宿',
  airport: '機場',
  other: '其他',
};
const MANUAL_ONLY = new Set(['hotel', 'airport']);
/** 景點規劃名稱最多幾個字（最多幾站跟一則貼文最多幾個景點一樣，MAX_STORES） */
export const PLAN_TITLE_MAX = 20;
/** 景點類型加上管理者新增的（customTypes.ts，排在「其他」前面） */
export const sightTypes = (): Record<string, string> => withCustomTypes(SIGHT_TYPES, 'sights');

const sightsPrompt = (): string => `你是「景點雷達」的資料抽取器。你會收到一則台灣 Threads 貼文，判斷它是不是在介紹值得去走走、看看的實體景點，並抽出每一個景點的資料。

景點：自然風景（山、海、湖、步道、瀑布、花海、觀景台）、溫泉、古蹟和歷史建築、廟宇、博物館美術館和藝文空間、公園和親子遊樂場、老街和夜市、休閒農場和觀光工廠、鐵道和車站，或其他對外開放、值得一去的地方。可以是景點自己（管理單位）介紹，也可以是網友的遊記、推薦清單。
【回報的人補充】寫的景點名稱、地點、開放時間也可以用。

只輸出 JSON：
{
  "is_event": 是否在介紹實體景點（布林值）,
  "reason": is_event 為 false 時，用一句話（20 字以內）說明，例如「是餐廳」「是活動」「是住宿」「沒寫景點名稱」；true 則 null,
  "tags": 這則貼文的關鍵字 3～6 個，每個 2～4 字、不含 #，只寫貼文裡提到的，讓人搜尋得到，例如「步道」「夕陽」「賞花」「親子」「免費」「寵物友善」；不要寫地名、景點名、時間、人名,
  "plan_title": 景點規劃：貼文照順序去好幾個地方（寫了第一站、第二站，或是行程、一日遊、散步路線、半日遊、路線推薦，照走的順序介紹兩個以上的地方）時，這個規劃的名稱，${PLAN_TITLE_MAX} 字以內，例如「台南中西區散步」「九份金瓜石一日遊」；不是則 null,
  "events": [ 每個景點一筆，最多 ${MAX_STORES} 筆；景點規劃照走的順序列 ]
}

events 每筆的欄位：
- name: 景點名稱，照貼文寫的（不要加縣市）
- type: 景點類型，只能選一個：nature（自然風景：山、海、湖、步道、瀑布、花海、觀景台、自然步道）、spring（溫泉、冷泉）、history（古蹟、歷史建築、老房子、眷村、紀念館）、temple（廟宇、宮、寺、教堂等宗教場所）、museum（博物館、美術館、展覽館、藝文空間、文化園區）、park（公園、親子遊樂場、主題樂園、運動公園）、street（老街、夜市、商圈、市場）、farm（休閒農場、牧場、果園、觀光工廠）、rail（鐵道、車站、老火車站、自行車道沿線的車站）、eat（餐廳、小吃，只用在景點規劃的一站）、cafe（咖啡、甜點，只用在景點規劃的一站）${customTypeOptions('sights')}、other（其他）
- hours: 開放時間，照貼文寫的整理成一行，例如「週二至週日 09:00–17:00，週一休館」「每天 06:00–18:00」「全天開放」；沒寫則 null，不要自己猜
- place_text: 貼文原文中的地址、地點
- place_query: 給地圖搜尋用：有地址就用地址；貼文寫了縣市才加縣市，例如「新北市瑞芳區金瓜石金光路 8 號」；沒寫地址時用景點名稱（加上貼文寫的鄉鎮或地標），例如「太平山國家森林遊樂區」「八里 十三行博物館」；沒寫則 null
- confidence: 0 到 1 的信心分數

規則：
${ABROAD_RULE}
- 景點規劃（plan_title 不是 null）：規劃裡的每一站都要列、照走的順序，餐廳、小吃、咖啡、商店也算一站（類型 eat、cafe、other），is_event 為 true；遊記、散步紀錄也算。住宿不列。
- 不是景點規劃時：餐廳、小吃、咖啡廳、酒吧、商店（請到美食雷達、台派雷達）、民宿飯店等住宿、只在講活動的貼文（市集、展演、節慶活動請到活動雷達）不收；介紹景點時順便提到附近吃的、活動的照樣收景點。
- 不是照順序走的推薦清單提到好幾個景點：每個景點各列一筆（最多 ${MAX_STORES} 筆），餐廳、住宿不要列，plan_title 是 null。
- 景點關閉、停止開放的公告不收。
- 沒寫景點名稱也沒寫地點的不要列；只有名稱的也可以列，confidence 低一點。
- 不要編造貼文裡沒有的名稱、地點、開放時間。`;

const sightsSchema = (): Record<string, unknown> => ({
  type: 'object',
  properties: {
    is_event: { type: 'boolean' },
    reason: { type: ['string', 'null'] },
    tags: TAGS_SCHEMA,
    plan_title: { type: ['string', 'null'] },
    events: {
      type: 'array',
      maxItems: MAX_STORES,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { type: 'string', enum: Object.keys(sightTypes()).filter((k) => !MANUAL_ONLY.has(k)) },
          hours: { type: ['string', 'null'] },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['name', 'type', 'hours', 'place_text', 'place_query', 'confidence'],
      },
    },
  },
  required: ['is_event', 'reason', 'tags', 'plan_title', 'events'],
});

export function normalizeSights(raw: unknown): Extraction | null {
  const obj = parseLoose(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const isEvent = o.is_event === true || o.is_event === 'true';
  // 景點沒有帳號簡介可讀
  const events = storeEvents(o.events, sightTypes(), '景點', () => null);
  // 景點規劃：兩站以上才算，每一站記規劃名稱和第幾站（照 AI 列的順序）
  const planTitle = [...(str(o.plan_title) ?? '')].slice(0, PLAN_TITLE_MAX).join('').trim();
  if (planTitle && events.length >= 2) events.forEach((e, i) => (e.extra = { ...e.extra, plan: { title: planTitle, n: i + 1 } }));
  return {
    is_event: isEvent,
    reason: isEvent ? null : (str(o.reason)?.slice(0, 60) ?? null),
    events: isEvent ? events : [],
    tags: aiTags(o, isEvent),
  };
}

/** 景點雷達的判讀：判讀時才組判讀說明、schema（管理者新增的景點類型隨時會變） */
export const SIGHTS_SPEC: ExtractSpec = {
  get system() {
    return sightsPrompt();
  },
  get schema() {
    return sightsSchema();
  },
  normalize: normalizeSights,
};
