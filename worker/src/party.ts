/**
 * 政黨雷達的市政問題（2026-12-06 使用者說政黨雷達可以做成回報、只開放管理員；判讀「某個地點的市政問題」）：
 * 管理者貼講某個地點市政問題的 Threads 貼文（道路坑洞、號誌、垃圾、積水、公園設施、路燈、噪音…），
 * 讀出每個問題的標題、地點、問題類型，標在政黨雷達上（選舉的塗色上面）。
 * 跟台派、書店、景點雷達一樣是「店家」那套（kind store）：沒有營業時間，放上雷達後一年內都顯示（STORE_DAYS），
 * 原貼文刪了自動下架，管理者可以下架。一般人不能回報（reports.ts submitLink）
 */
import { aiTags, parseLoose, str, TAGS_SCHEMA, type Extraction, type ExtractSpec } from './extract';
import { customTypeOptions, customTypes, withCustomTypes } from './customTypes';
import { MAX_STORES, storeEvents } from './taipai';
import { toLL } from '../../web/src/woof-land';

/** 同一件事最多再列幾個其他地點（卡片上列出來） */
export const MAX_OTHER_PLACES = 10;
/** 其他地點一個最多幾個字 */
const OTHER_PLACE_MAX = 80;
const placeKeyOf = (s: string): string => s.replace(/\s+/g, '');

/**
 * 同一件事的其他地點（2026-12-13 使用者說公民雷達的遮陽傘是同一個問題，合成一個點；選了以後同一個問題都合成一點、點放在最主要的地點）：
 * 整理成短字串、去掉重複和跟主要地點一樣的，最多 MAX_OTHER_PLACES 個
 */
export function otherPlaces(v: unknown, main: unknown): string[] {
  const mainKey = typeof main === 'string' ? placeKeyOf(main) : '';
  const seen = new Set<string>(mainKey ? [mainKey] : []);
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    if (typeof x !== 'string') continue;
    const t = [...x.replace(/\s+/g, ' ').trim()].slice(0, OTHER_PLACE_MAX).join('');
    const k = placeKeyOf(t);
    if ([...k].length < 2 || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.slice(0, MAX_OTHER_PLACES);
}

/** 市政問題的類型（雷達的小圖示、類型照這個分；跟網頁的 topic-icons.ts ISSUE_TYPES 一樣）。key 不跟其他雷達的類型、活動主題重複，「其他」共用 */
export const ISSUE_TYPES: Record<string, string> = {
  road: '道路人行道',
  traffic: '交通停車',
  clean: '環境清潔',
  flood: '淹水排水',
  green: '公園綠地',
  safety: '公共安全',
  noise: '噪音污染',
  other: '其他',
};
/** 問題類型加上管理者新增的（customTypes.ts，排在「其他」前面） */
export const issueTypes = (): Record<string, string> => withCustomTypes(ISSUE_TYPES, 'party');

/** 統戰活動分到哪一類：管理者新增的「統戰」類型（2026-12-29），改名、刪掉了就分到「其他」 */
const unitedFrontType = (): string => customTypes('party').find((t) => t.label === '統戰')?.key ?? 'other';

const partyPrompt = (): string => `你是「政黨雷達」的市政問題抽取器。你會收到一則台灣的 Threads 貼文，判斷它有沒有講到下面兩種事的其中一種，並抽出每一件的資料。

一、市政問題：需要政府處理、改善的問題，例如道路坑洞、人行道不平、騎樓不通、號誌故障、危險路口、違規停車、垃圾髒亂、積水淹水、水溝堵塞、公園遊具壞掉、行道樹被砍、路燈不亮、危樓、工程擾民、噪音、空氣污染、異味。可以是市民反映、抱怨、希望政府做的事、民意代表或候選人質詢、新聞報導、政府說明改善進度。市民覺得服務不夠、制度不好、希望政府多做一點的也是市政問題（公車班次太少、托育名額不夠、補助審查太嚴）。多半有實際地點；沒寫具體地點、是整個城市或整個區的問題也收，「不是特定地點」「是整體政策」不是不收的理由。
二、統戰活動：在台灣某個地點（場館、市場、學校、宮廟、飯店、公園、路段、地址）辦了或要辦的這種活動——慶祝、紀念中國共產黨或中華人民共和國的日子或會議，宣傳「一國兩制」「和平統一」「武統」，或中國官方單位（國台辦、統戰部、政協這些）主辦、協辦、發賀電的。貼文寫出「在哪裡、辦了什麼」就收；發文的人多半是在反對、質疑、評論，這樣也收，不要因為語氣像政治評論就不收。
【回報的人補充】寫的地點、問題也可以用。

只輸出 JSON：
{
  "is_event": 有沒有講到上面兩種事的其中一種（布林值）,
  "reason": is_event 為 false 時，用一句話（20 字以內）說明，例如「不是市政問題」「是活動宣傳」「只是政治評論」；true 則 null,
  "tags": 這則貼文的關鍵字 3～6 個，每個 2～4 字、不含 #，只寫貼文裡提到的，讓人搜尋得到，例如「人行道」「坑洞」「行人安全」「積水」「路燈」；不要寫地名、人名、政黨名,
  "events": [ 每個地點的問題（或統戰活動）一筆，最多 ${MAX_STORES} 筆 ]
}

events 每筆的欄位：
- name: 問題的簡短標題，20 字以內，寫出地點和問題本身，例如「民生東路三段人行道坑洞」「青年公園溜滑梯損壞」「承德路二段路口號誌故障」
- type: 問題類型，只能選一個：road（道路人行道：坑洞、路面不平、人行道、騎樓、標線、施工後沒修好）、traffic（交通停車：號誌、危險路口、違規停車、停車位、公車站、自行車道）、clean（環境清潔：垃圾、髒亂、廢棄物、病媒、動物屍體）、flood（淹水排水：積水、淹水、水溝、下水道、排水不良）、green（公園綠地：公園設施、遊具、行道樹、砍樹、綠地）、safety（公共安全：路燈不亮、危樓、工地、治安、危險設施）、noise（噪音污染：噪音、空氣污染、異味、光害、震動）${customTypeOptions('party')}、other（其他）
- place_text: 貼文原文中的地點（路名、路口、地址、公園、學校、車站、地標）
- place_query: 給地圖搜尋用：有地址就用地址；路口寫成「縣市 A路 B路口」；貼文寫了縣市、區才加，例如貼文寫「台北市的新生南路三段」就填「台北市 新生南路三段」，貼文沒寫是哪一區的不要自己加區；沒寫地址時用地點名稱（加上貼文寫的區或地標），例如「青年公園」「萬華 西園路一段」；沒寫則 null
- other_places: 同一件事的其他地點（見下面的規則），照貼文原文抄，不含 place_text 那個，最多 ${MAX_OTHER_PLACES} 個；只有一個地點填 []
- confidence: 0 到 1 的信心分數

規則：
- 寫得出具體地點的（路名、路口、地址、公園、學校、車站、地標都可以）照地點填。
- 沒寫具體地點的市政問題也收（整個城市、整個區的問題，例如公車班次太少、托育名額不夠、全市路燈老舊，或貼文只說「我家附近」）：place_text、place_query 填 null，不要猜地點。只寫了縣市、區的，place_text、place_query 填那個縣市、區。
- 不是要政府處理的問題不收：政策宣傳、政見、活動、單純的政治評論（只罵人、罵政黨，沒講到哪件事要改善；上面第二種的統戰活動除外）。
- 統戰活動：type 填 ${unitedFrontType()}；name 照事實寫地點和辦了什麼，活動名稱裡有的字照寫，例如「某某市場宴會廳辦一國兩制論壇」，不要自己加「統戰」「滲透」這種評語；tags 寫活動內容、場地。
- 下面這些不算統戰活動，不收：只是談論統戰、統一、中國的評論，沒寫在哪裡辦了什麼活動（只寫城市名稱也不算）；在中國辦的；一般的選舉造勢、政黨活動；一般的兩岸旅遊、宗教進香、學術、商業、藝文交流，貼文沒寫出上面那些內容的。
- 同一件事分布在好幾個地點（同一個採購案、標案、工程、政策，或同一種設施在好幾處，例如同一個工程在 5 個路口裝的設施）：合成一筆。name 寫整件事（可以寫幾處，例如「人行道遮陽設施工程（5 處）」）；place_text、place_query 用最主要的地點（貼文最先寫的、或講最多的那個）；other_places 照原文列其他地點。
- 各自要處理的不同問題（例如三個路段各有坑洞、兩座公園的遊具各自壞掉）：每個地點各列一筆（最多 ${MAX_STORES} 筆），other_places 填 []；同一個地點的好幾個問題合成一筆，標題寫最主要的。
- 標題只寫地點和問題本身，不寫誰提出、不評論、不寫政黨。
- 不要編造貼文裡沒有的地點、問題。`;

const partySchema = (): Record<string, unknown> => ({
  type: 'object',
  properties: {
    is_event: { type: 'boolean' },
    reason: { type: ['string', 'null'] },
    tags: TAGS_SCHEMA,
    events: {
      type: 'array',
      maxItems: MAX_STORES,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { type: 'string', enum: Object.keys(issueTypes()) },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          other_places: { type: 'array', maxItems: MAX_OTHER_PLACES, items: { type: 'string' } },
          confidence: { type: 'number' },
        },
        required: ['name', 'type', 'place_text', 'place_query', 'other_places', 'confidence'],
      },
    },
  },
  required: ['is_event', 'reason', 'tags', 'events'],
});

export function normalizeParty(raw: unknown): Extraction | null {
  const obj = parseLoose(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const isEvent = o.is_event === true || o.is_event === 'true';
  // 市政問題沒有營業時間、不讀帳號簡介
  const list = Array.isArray(o.events) ? o.events.map((e) => (e && typeof e === 'object' ? { ...(e as Record<string, unknown>), hours: null } : e)) : [];
  // 同一件事的其他地點記在 extra.more_places（卡片列出來；雷達只畫最主要的地點那一點）
  const events = storeEvents(list, issueTypes(), '市政問題', () => null, undefined, (e) => {
    const more = otherPlaces(e.other_places, e.place_text);
    return { ...(more.length > 0 ? { more_places: more } : {}), ...(str(e.place_text) || str(e.place_query) ? {} : { no_place: true }) };
  });
  // 沒寫地點的：店家那套會拿標題當地點去查（查不到就沒有位置），這裡清掉，events.ts 才會放進市政府大樓（2026-12-29）
  for (const e of events) {
    if (e.extra?.no_place !== true) continue;
    e.place_text = e.place_query = null;
    delete e.extra.no_place;
  }
  return {
    is_event: isEvent,
    reason: isEvent ? null : (str(o.reason)?.slice(0, 60) ?? null),
    events: isEvent ? events : [],
    tags: aiTags(o, isEvent),
  };
}

/**
 * 沒寫地點的市政問題（2026-12-22 使用者說「沒有地點的市政問題幫我放在台北市政府裡面」）：地點寫這句，
 * 位置放在台北市政府大樓裡面（地球 3D 的市政府那幾棟，earth3d/xinyi.json），同一則貼文的每一筆照 key 錯開，不疊在一起
 */
export const NO_PLACE_TEXT = '沒寫地點（先放在台北市政府）';
/** 市政府大樓裡的位置（地球 3D 的公尺）：南北那一長條主樓、東西兩邊的翼樓，每 8 公尺一格 */
const HALL_SLOTS: Array<[number, number]> = [
  ...Array.from({ length: 24 }, (_, i): [number, number] => [(i % 2 ? 502 : 494), -118 - Math.floor(i / 2) * 15]),
  ...Array.from({ length: 14 }, (_, i): [number, number] => [428 + (i % 7) * 8, i < 7 ? -198 : -214]),
  ...Array.from({ length: 10 }, (_, i): [number, number] => [516 + (i % 5) * 8, i < 5 ? -198 : -214]),
];
export function cityHallSpot(key: string): { lat: number; lng: number; displayName: string } {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const [e, n] = HALL_SLOTS[(h >>> 0) % HALL_SLOTS.length];
  const [lat, lng] = toLL(e, n);
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, displayName: '臺北市政府' };
}

/** 政黨雷達的判讀：判讀時才組判讀說明、schema（管理者新增的問題類型隨時會變） */
export const PARTY_SPEC: ExtractSpec = {
  get system() {
    return partyPrompt();
  },
  get schema() {
    return partySchema();
  },
  normalize: normalizeParty,
};
