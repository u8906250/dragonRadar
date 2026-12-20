/**
 * 美食品味模組（原本叫「等一下吃什麼」、後來叫「脆友推薦hito美食」，判讀說明裡的名字沒改，免得影響判讀）：判讀三種貼文
 * - vendor 出攤（店家發布）：餐車、市集攤位、快閃攤位公告哪天幾點在哪裡擺攤；照洋流的場次排（每週固定的當成固定擺攤）
 * - recommend 推薦（網友）：推薦某家店、某個攤位好吃；當成刊登（events.ts 的 planPostings）
 * - meetup 揪團（網友）：揪人一起吃飯；當成刊登，寫了約的時間就到那個時段結束
 * 店名、吃什麼、價位、營業時間、缺幾人、怎麼報名放在 extra。店家自己的優惠、限量、新開幕廣告不收。
 */
import { customTypeOptions, withCustomTypes } from './customTypes';
import { ABROAD_RULE, aiTags, conf, normalizeWeekdays, parseLoose, str, TAGS_SCHEMA, type ExtractedEvent, type Extraction, type ExtractSpec } from './extract';
import { storeEvents } from './taipai';
import { subPromptList, subSchema, subTypesOf } from './subtypes';

const MAX_FOOD = 6;

const FOOD_PROMPT = `你是「等一下吃什麼」雷達的資料抽取器。你會收到一則台灣 Threads 貼文，判斷它是不是下面三種之一，並抽出資訊：
- vendor（出攤）：餐車、市集攤位、快閃攤位公告哪天幾點在哪裡擺攤（攤販自己或市集主辦發的）。
- recommend（推薦）：網友推薦某家店、某個攤位好吃（美食心得、推薦文），寫了店名或地點。
- meetup（揪團）：網友揪人一起吃飯，例如「今晚想吃火鍋缺 2 人」「週六中午揪吃燒肉」。

只輸出 JSON：
{
  "is_event": 是否是上面三種之一（布林值）,
  "tags": 這則貼文的關鍵字 3～6 個，每個 2～4 字、不含 #，只寫貼文裡提到的，讓人搜尋得到，例如「餐車」「咖啡」「甜點」「便當」「素食」：吃什麼、特色；不要寫地名、日期、時間、人名，貼文裡的 hashtag 也可以用,
  "events": [ vendor 每個「地點 + 時段」一筆；recommend 每家店一筆；meetup 每則一筆；最多 ${MAX_FOOD} 筆 ]
}

events 每筆的欄位：
- role: "vendor"、"recommend" 或 "meetup"
- title: 16 字以內的短標題。vendor 寫攤名加地點，例如「阿明炸雞餐車（大安森林公園）」；recommend 寫店名加推薦什麼，例如「阿城鵝肉推薦鵝肉麵」；meetup 寫什麼時候吃什麼，例如「今晚揪吃火鍋」。地點、城市要是貼文寫的，貼文沒寫城市就不要加
- shop: 店名、攤名；沒寫則 null
- food: 吃什麼、賣什麼、推薦什麼，20 字以內；沒寫則 null
- price: 價位原文，例如「一碗 80 元」「人均 500」；沒寫則 null
- hours: recommend 的營業時間原文，例如「11:00-20:00 週一休」；沒寫或不是 recommend 則 null
- start_at: vendor 擺攤開始時間、meetup 約的時間，ISO 8601 含時區，例如 2026-10-25T18:00:00+08:00；相對日期（今天、今晚、明天、週六）以「貼文發布時間」換算；recommend 一律 null；沒寫則 null
- end_at: 結束時間，同格式；沒寫則 null
- place_text: 貼文原文中的店、攤位、市集、約的地點
- place_query: 給地圖搜尋用：有門牌就用門牌；貼文寫了縣市才加縣市，例如「台北市 大安森林公園」「新北市板橋區府中路1號」；只寫店名就只填店名，不要自己猜縣市；推薦沒寫門牌時，用店名加路名或地標（例如「阿城鵝肉 吉林路」），不要只填路名；沒寫則 null
- spot: vendor 每週固定時段在同一個地方擺攤、沒寫是哪一天的（例如「每週六都在 xx 市集」）為 true；其他 false。貼文寫了這次是哪一天（例如「11/28（六）在 xx 市集」），就算另外說「每週六都在」，也是那一天的單場：spot 為 false、weekdays 為 null，只輸出那一場，不要另外再輸出一筆每週固定的
- weekdays: spot 為 true 時，每週哪幾天（1 = 週一 … 7 = 週日）；否則 null
- until: 固定擺攤的最後一天 YYYY-MM-DD；沒寫則 null
- slots: meetup 缺幾人，例如「缺 2 人」；其他 null
- contact: meetup 怎麼報名：form（表單）、line（LINE）、dm（私訊、留言）、phone（電話）、other；其他或沒寫則 null。付款方式（現金、Line Pay）不是聯絡方式
- confidence: 0 到 1 的信心分數

規則：
${ABROAD_RULE}
- 店家自己的優惠、限量、新開幕、新菜單廣告不收（餐車、市集攤位公告出攤時間地點的除外）；食譜、在家煮、外送平台廣告、徵人、沒寫店名也沒寫地點的心得，is_event 為 false，events 為空陣列。
- vendor 每週固定時段的只輸出一筆（不要每週拆一筆），start_at、end_at 填最近一次的時段。
- vendor 只有時間沒有地點、或只有地點沒有時間，confidence 必須低於 0.5；recommend 有店名或地點就可以；meetup 有地點或地區就可以。
- 不要編造貼文裡沒有的時間、地點、店名。
- 貼文最後如果有「【帳號簡介】」，那是發文帳號或貼文標記的店家帳號的名稱、簡介：貼文沒寫地點時，可以用它找出店名或地址填 place_text、place_query；貼文自己寫了地點時以貼文為準。`;

const FOOD_SCHEMA = {
  type: 'object',
  properties: {
    is_event: { type: 'boolean' },
    tags: TAGS_SCHEMA,
    events: {
      type: 'array',
      maxItems: MAX_FOOD,
      items: {
        type: 'object',
        properties: {
          role: { type: 'string', enum: ['vendor', 'recommend', 'meetup'] },
          title: { type: 'string' },
          shop: { type: ['string', 'null'] },
          food: { type: ['string', 'null'] },
          price: { type: ['string', 'null'] },
          hours: { type: ['string', 'null'] },
          start_at: { type: ['string', 'null'] },
          end_at: { type: ['string', 'null'] },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          spot: { type: 'boolean' },
          weekdays: { type: ['array', 'null'], items: { type: 'integer' } },
          until: { type: ['string', 'null'] },
          slots: { type: ['string', 'null'] },
          contact: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['role', 'title', 'shop', 'food', 'price', 'hours', 'start_at', 'end_at', 'place_text', 'place_query', 'spot', 'until', 'slots', 'contact', 'confidence'],
      },
    },
  },
  required: ['is_event', 'tags', 'events'],
};

const ROLES = new Set(['vendor', 'recommend', 'meetup']);
const CONTACTS = new Set(['form', 'line', 'dm', 'phone', 'email', 'other']);

export function normalizeFood(raw: unknown): Extraction | null {
  const obj = parseLoose(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const isEvent = o.is_event === true || o.is_event === 'true';
  const list = Array.isArray(o.events) ? o.events.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e)).slice(0, MAX_FOOD) : [];
  const events: ExtractedEvent[] = list.map((e) => {
    const r = (str(e.role) ?? '').toLowerCase();
    const role = ROLES.has(r) ? r : 'recommend';
    const contact = (str(e.contact) ?? '').toLowerCase();
    const until = str(e.until);
    const vendor = role === 'vendor';
    return {
      kind: 'food',
      title: str(e.title) ?? str(e.shop) ?? '美食雷達',
      item: str(e.food),
      // 推薦沒有時間；出攤、揪團才有
      start_at: role === 'recommend' ? null : str(e.start_at),
      end_at: role === 'recommend' ? null : str(e.end_at),
      place_text: str(e.place_text),
      place_query: str(e.place_query),
      confidence: conf(e.confidence),
      spot: vendor && (e.spot === true || e.spot === 'true'),
      until: vendor && until && /^\d{4}-\d{2}-\d{2}/.test(until) ? until.slice(0, 10) : null,
      weekdays: vendor ? normalizeWeekdays(e.weekdays) : null,
      extra: {
        role,
        shop: str(e.shop),
        food: str(e.food),
        price: str(e.price),
        hours: role === 'recommend' ? str(e.hours) : null,
        slots: role === 'meetup' ? str(e.slots) : null,
        contact: role === 'meetup' && CONTACTS.has(contact) ? contact : null,
      },
    };
  });
  return { is_event: isEvent, events: isEvent ? events : [], tags: aiTags(o, isEvent) };
}

/** 美食品味的判讀 */
export const FOOD_SPEC: ExtractSpec = { system: FOOD_PROMPT, schema: FOOD_SCHEMA, normalize: normalizeFood };

/**
 * 手動新增的店家（2026-11-30 使用者說美食品味新增手動輸入：類型、名稱、地點、營業時間、IG／FB／Threads 連結；shops.ts）的類型。
 * 跟台派雷達一樣放上雷達後一直顯示、照營業時間標營業中；key 跟台派的不重複（飲料、酒吧名稱一樣，共用 key 和圖示）。
 * 管理者可以再新增（customTypes.ts scope food）
 */
export const FOOD_SHOP_TYPES: Record<string, string> = {
  restaurant: '餐廳',
  snack: '小吃',
  coffee: '咖啡',
  dessert: '甜點',
  brunch: '早午餐',
  drink: '飲料',
  bar: '酒吧',
  truck: '餐車',
  other: '其他',
};
/** 美食品味的店家類型加上管理者新增的（排在「其他」前面） */
export const foodShopTypes = (): Record<string, string> => withCustomTypes(FOOD_SHOP_TYPES, 'food');

/** 美食雷達餐廳的料理（細類） */
const RESTAURANT_SUBS: Record<string, string> = subTypesOf('food', 'restaurant') ?? {};

/**
 * 美食品味收 Threads 個人頁（2026-11-30 使用者說個人頁台派雷達開放、美食品味也開放）：帳號的名稱、簡介判斷是不是吃的、喝的店家，
 * 是的話跟手動新增的店家一樣放上雷達（kind store、FOOD_SHOP_TYPES），一直顯示、照營業時間標營業中
 */
const foodShopPrompt = (): string => `你是「美食品味」雷達的資料抽取器。你會收到一個 Threads 帳號的個人頁：開頭是「【Threads 個人頁】」，後面是帳號的名稱和簡介（沒有貼文）。判斷這個帳號是不是賣吃的、喝的實體店家或餐車，是的話抽出這家店的資料。

只輸出 JSON：
{
  "is_event": 是不是吃的、喝的實體店家或餐車（布林值）,
  "reason": is_event 為 false 時，用一句話（20 字以內）說明，例如「不是吃的店家」「沒有實體店面」「是個人帳號」；否則 null,
  "tags": 關鍵字 3～6 個，每個 2～4 字、不含 #，只寫簡介提到的，讓人搜尋得到，例如「甜點」「早午餐」「素食」「寵物友善」；不要寫地名、店名、時間,
  "events": [ 這家店一筆（最多 1 筆） ]
}

events 每筆的欄位：
- name: 店名（不要加地點）：先用「名稱」那一行（帳號取的顯示名稱，多半就是店名），去掉表情符號和「｜」後面的介紹；名稱看不出是店名（只是人名、口號；只有一個英文名字或暱稱、看不出是哪種店的，例如「Amy」「阿明」，也算人名）或跟 @ 後面的帳號一樣時，才用簡介裡寫的店名；都沒有最後才用帳號（@ 後面的英文）
- type: 店家類型，只能選一個：restaurant（餐廳、合菜、套餐、火鍋、燒肉）、snack（小吃、便當、麵食、滷味、炸物）、coffee（咖啡廳）、dessert（甜點、蛋糕、冰品、豆花、麵包）、brunch（早午餐、早餐店）、drink（手搖飲、果汁、茶飲）、bar（酒吧、居酒屋、精釀啤酒）、truck（餐車）${customTypeOptions('food')}、other（其他）
- sub: 料理（細類），只有 type 是 restaurant 才填，其他類型填 null；照名稱、簡介看得出來的選一個，看不出來填 null，不要猜：${subPromptList(RESTAURANT_SUBS)}
- hours: 營業時間，照簡介寫的整理成一行，例如「週二至週日 11:00–20:00，週一公休」；沒寫則 null，不要自己猜
- place_text: 簡介寫的地址、地點；沒寫則 null
- place_query: 給地圖搜尋用：有門牌就用門牌；簡介寫了縣市才加縣市，例如「台北市大安區復興南路一段 100 號」；沒寫門牌時用店名加路名或地標（例如「慢工咖啡 師大路」）；都沒寫就只填店名，不要自己猜縣市
- confidence: 0 到 1 的信心分數

規則：
${ABROAD_RULE}
- 網拍、宅配、外送、團購、只接預約沒有店面的私廚、食譜、美食部落客、網紅、個人帳號不收：is_event 為 false，events 為空陣列。
- 簡介沒寫地址、只有店名的也可以列，confidence 低一點。
- 不要編造簡介裡沒有的店名、地點、營業時間。`;

const foodShopSchema = (): Record<string, unknown> => ({
  type: 'object',
  properties: {
    is_event: { type: 'boolean' },
    reason: { type: ['string', 'null'] },
    tags: TAGS_SCHEMA,
    events: {
      type: 'array',
      maxItems: 1,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { type: 'string', enum: Object.keys(foodShopTypes()) },
          // 2026-12-03 使用者說餐廳分細類（subtypes.ts；美食雷達的餐廳不分早午餐、冰品、台式小吃）
          sub: subSchema(Object.keys(RESTAURANT_SUBS)),
          hours: { type: ['string', 'null'] },
          place_text: { type: ['string', 'null'] },
          place_query: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['name', 'type', 'sub', 'hours', 'place_text', 'place_query', 'confidence'],
      },
    },
  },
  required: ['is_event', 'reason', 'tags', 'events'],
});

export function normalizeFoodShop(raw: unknown): Extraction | null {
  const obj = parseLoose(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const isEvent = o.is_event === true || o.is_event === 'true';
  const events = storeEvents(o.events, foodShopTypes(), '美食店家', () => null, 'food').slice(0, 1);
  return { is_event: isEvent, reason: isEvent ? null : (str(o.reason)?.slice(0, 60) ?? null), events: isEvent ? events : [], tags: aiTags(o, isEvent) };
}

/** 美食品味的個人頁判讀（判讀時才組說明、schema：管理者新增的類型隨時會變） */
export const FOOD_SHOP_SPEC: ExtractSpec = {
  get system() {
    return foodShopPrompt();
  },
  get schema() {
    return foodShopSchema();
  },
  normalize: normalizeFoodShop,
};
