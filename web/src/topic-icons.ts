/**
 * 活動的主題分幾類，圓點裡畫一個小圖示：地圖（v1.671 使用者說不同類型的活動在地圖上有不同的圖示）、
 * 全螢幕的雷達（v1.672）共用。主題是 AI 判讀的自由文字，照裡面的字分；分不出來的照舊只畫圓點
 */
const TOPIC_GROUPS: Array<{ key: string; words: RegExp }> = [
  { key: 'gift', words: /發放|贈送|索取|抽獎|領取/ },
  // v1.787 使用者說比賽也要圖示：排在表演、遊行、工作坊前面（「舞蹈比賽」「路跑比賽」「繪畫比賽」算比賽）；
  // 快閃的圖示 v1.788 使用者說拿掉（「快閃發放小物」照標題算發放，main.ts 的 topicFor）；
  // v1.789 使用者說「棋局挑戰」算比賽：挑戰、最後是「賽」的（障礙賽、挑戰賽）也算
  { key: 'contest', words: /比賽|競賽|大賽|賽事|球賽|錦標|盃|決賽|初賽|選拔|挑戰|賽$/ },
  { key: 'rally', words: /造勢|晚會|大會|誓師|成立|拜票|掃街|車掃|應援/ },
  { key: 'talk', words: /開講|講座|論壇|座談|分享|說明|演講|對談|讀書/ },
  { key: 'music', words: /音樂|演唱|表演|演出|戲劇|舞|電影|放映|晚會/ },
  { key: 'market', words: /市集|擺攤|市場|園遊|二手/ },
  { key: 'craft', words: /工作坊|塗鴉|手作|體驗|課程|繪|畫/ },
  { key: 'parade', words: /遊行|踩街|健走|路跑|騎/ },
  { key: 'exhibit', words: /展/ },
  // 2026-12-03 使用者說狗狗陪伴改成寵物友善，收寵物活動：義診、送養會、認養會也算志工這一類
  { key: 'care', words: /淨灘|志工|清潔|捐|愛心|義診|送養|認養/ },
  // v1.677 使用者說加聯誼、用愛心（志工改成小樹苗）
  { key: 'social', words: /聯誼|交友|相親|派對|聚會|約會/ },
];
/** 每一類的名稱（搜尋框下面的類型按鈕，v1.676 使用者說提供這些活動類型快速搜尋）；比賽是後來加的，按鈕排在最後 */
export const TOPIC_TYPES: Array<{ key: string; label: string }> = [
  { key: 'gift', label: '發放' },
  { key: 'rally', label: '造勢' },
  { key: 'talk', label: '講座' },
  { key: 'music', label: '表演' },
  { key: 'market', label: '市集' },
  { key: 'craft', label: '工作坊' },
  { key: 'parade', label: '遊行' },
  { key: 'exhibit', label: '展覽' },
  { key: 'care', label: '志工' },
  { key: 'social', label: '聯誼' },
  { key: 'contest', label: '比賽' },
];
/**
 * 台派雷達的店家類型（判讀時選一個，跟伺服器 worker/src/taipai.ts 的 STORE_TYPES 一樣）：雷達、地圖的小圖示和類型按鈕照這個分。
 * 店家的 topic 直接是 key（topicFor），不用照字分
 */
export const STORE_TYPES: Array<{ key: string; label: string }> = [
  // 2026-12-01 使用者說「餐廳小吃」改「餐廳」、「咖啡甜點」改「咖啡」（代碼照舊）
  { key: 'eat', label: '餐廳' },
  { key: 'cafe', label: '咖啡' },
  { key: 'drink', label: '飲料' },
  { key: 'bar', label: '酒吧' },
  { key: 'book', label: '書店' },
  { key: 'shop', label: '選物雜貨' },
  // v1.795 使用者說美髮美容改成美容
  { key: 'beauty', label: '美容' },
  { key: 'stay', label: '住宿' },
  { key: 'clinic', label: '醫療' },
  // v1.797 使用者說波力路器械皮拉提斯新增健身類型
  { key: 'fitness', label: '瑜伽健身' }, // v1.902 使用者說改名「瑜伽健身」
  // v1.795 使用者說樂樂桌遊休閒館新增桌遊類型
  { key: 'game', label: '桌遊' },
  // 2026-11-29 使用者說可以新增類型：藝廊、劇場、戲院
  { key: 'arts', label: '藝文展演' },
  // 2026-11-27 使用者說新增場地租借
  { key: 'venue', label: '場地租借' },
  { key: 'other', label: '其他' },
];
/** 書店雷達的書店類型（跟伺服器 worker/src/books.ts 的 BOOK_TYPES 一樣）；key 不跟台派雷達的店家類型、活動主題重複，「其他」共用 */
export const BOOK_TYPES: Array<{ key: string; label: string }> = [
  { key: 'general', label: '人文綜合' },
  { key: 'issue', label: '社會議題' },
  { key: 'used', label: '二手書' },
  { key: 'kids', label: '童書繪本' },
  { key: 'lit', label: '文學詩集' },
  { key: 'art', label: '藝術設計' },
  { key: 'comic', label: '漫畫' },
  { key: 'other', label: '其他' },
];
/**
 * 美食品味手動新增的店家類型（2026-11-30 使用者說美食品味新增手動輸入；跟伺服器 worker/src/food.ts 的 FOOD_SHOP_TYPES 一樣）：
 * 飲料、酒吧跟台派雷達共用 key（名稱、圖示、顏色一樣）
 */
export const FOOD_SHOP_TYPES: Array<{ key: string; label: string }> = [
  { key: 'restaurant', label: '餐廳' },
  { key: 'snack', label: '小吃' },
  { key: 'coffee', label: '咖啡' },
  { key: 'dessert', label: '甜點' },
  { key: 'brunch', label: '早午餐' },
  { key: 'drink', label: '飲料' },
  { key: 'bar', label: '酒吧' },
  { key: 'truck', label: '餐車' },
  { key: 'other', label: '其他' },
];
/**
 * 景點雷達的景點類型（2026-12-02 使用者說新增景點雷達；跟伺服器 worker/src/sights.ts 的 SIGHT_TYPES 一樣）：
 * key 不跟其他雷達的類型、活動主題重複，「其他」共用
 */
export const SIGHT_TYPES: Array<{ key: string; label: string }> = [
  { key: 'nature', label: '自然風景' },
  { key: 'spring', label: '溫泉' },
  { key: 'history', label: '古蹟歷史' },
  { key: 'temple', label: '廟宇' },
  { key: 'museum', label: '藝文展館' },
  { key: 'park', label: '公園親子' },
  { key: 'street', label: '老街夜市' },
  { key: 'farm', label: '農場觀光工廠' },
  { key: 'rail', label: '鐵道車站' },
  // 景點規劃裡的餐廳、咖啡（2026-12-08）：跟台派、寵物友善共用 key
  { key: 'eat', label: '餐廳' },
  { key: 'cafe', label: '咖啡' },
  // 自己排的規劃要住的地方（2026-12-23 使用者說的）；不跟台派的「住宿」共用：那個的顏色跟自然風景一樣
  { key: 'hotel', label: '飯店民宿' },
  { key: 'airport', label: '機場' },
  { key: 'other', label: '其他' },
];
/**
 * 政黨雷達的市政問題類型（2026-12-06 使用者說政黨雷達做成回報、只開放管理員，判讀某個地點的市政問題；
 * 跟伺服器 worker/src/party.ts 的 ISSUE_TYPES 一樣）：key 不跟其他雷達的類型、活動主題、新增類型的圖示重複，「其他」共用
 */
export const ISSUE_TYPES: Array<{ key: string; label: string }> = [
  { key: 'road', label: '道路人行道' },
  { key: 'traffic', label: '交通停車' },
  { key: 'clean', label: '環境清潔' },
  { key: 'flood', label: '淹水排水' },
  { key: 'green', label: '公園綠地' },
  { key: 'safety', label: '公共安全' },
  { key: 'noise', label: '噪音污染' },
  { key: 'other', label: '其他' },
];
/**
 * 寵物友善的店家類型（2026-12-03 使用者說狗狗陪伴改成寵物友善，收寵物友善店家和寵物服務；跟伺服器 worker/src/pets.ts 的 PET_TYPES 一樣）：
 * 餐廳、咖啡、住宿跟台派雷達共用 key（名稱、圖示、顏色一樣），其他的 key 不跟別的雷達的類型、活動主題、新增類型的圖示重複，「其他」共用
 */
export const PET_TYPES: Array<{ key: string; label: string }> = [
  { key: 'eat', label: '餐廳' },
  { key: 'cafe', label: '咖啡' },
  { key: 'stay', label: '住宿' },
  { key: 'goods', label: '商店' },
  { key: 'outdoor', label: '戶外場地' },
  { key: 'vet', label: '寵物醫院' },
  { key: 'groom', label: '寵物美容' },
  { key: 'pethotel', label: '寵物旅館' },
  { key: 'petsupply', label: '寵物用品' },
  { key: 'other', label: '其他' },
];
/**
 * 寵物友善的走失協尋、撿到、送養（2026-12-03 使用者說的；伺服器 kind 'notice'，extra.role）：
 * 不是店家，類型按鈕、雷達的小圖示照這個 key（DIRECT_GLYPHS）
 */
export const NOTICE_TYPES: Array<{ key: string; label: string }> = [
  { key: 'lost', label: '走失' },
  { key: 'found', label: '撿到' },
  { key: 'adopt', label: '送養' },
];
/**
 * 店家的細類（2026-12-03 使用者說餐廳、美容分細類：卡片寫「餐廳｜義式」「美容｜美甲」，類型照舊、類型按鈕不變多；
 * 選了有細類的類型按鈕，下面多一排細類按鈕；雷達的小圖示換成細類的，顏色照類型）。跟伺服器 worker/src/subtypes.ts 一樣（存在 extra.sub）。
 * key 前面加 c_、b_、g_，不跟類型、活動主題、新增類型的圖示重複；hint 是按鈕、選單上的補充說明；「其他」沒有自己的圖示，畫類型的。
 * 2026-12-21 使用者說選物雜貨也分細類（例如花藝、眼鏡行、文具），照雷達上的店家建議的 12 個
 */
export interface SubType {
  key: string;
  label: string;
  hint?: string;
}
/** 料理（台派雷達、寵物友善的餐廳；美食雷達的餐廳少早午餐、冰品、甜品、台式料理，modules.ts 的 subTypes） */
export const CUISINE_SUBS: SubType[] = [
  { key: 'c_italian', label: '義式', hint: '義大利麵、披薩' },
  { key: 'c_american', label: '美式', hint: '漢堡、炸雞、美式餐廳' },
  { key: 'c_japanese', label: '日式' },
  { key: 'c_korean', label: '韓式' },
  { key: 'c_thai', label: '泰式東南亞', hint: '泰式、越南、印尼、南洋料理' },
  { key: 'c_chinese', label: '中式港式', hint: '中式合菜、港式、點心、川菜' },
  { key: 'c_taiwanese', label: '台式料理', hint: '台菜、湯包、小吃、便當、滷肉飯、麵線' },
  { key: 'c_stirfry', label: '熱炒' },
  { key: 'c_hotpot', label: '火鍋' },
  { key: 'c_grill', label: '燒烤' },
  { key: 'c_noodle', label: '拉麵麵食', hint: '拉麵、牛肉麵、麵館' },
  { key: 'c_veg', label: '素食' },
  { key: 'c_brunch', label: '早午餐' },
  { key: 'c_ice', label: '冰品', hint: '剉冰、冰淇淋' },
  { key: 'c_sweet', label: '甜品', hint: '豆花、甜湯、湯圓、仙草' },
  { key: 'c_other', label: '其他' },
];
/** 美食雷達的餐廳沒有的料理細類：美食雷達本來就有早午餐、甜點、小吃這幾個類型 */
export const FOOD_RESTAURANT_EXCLUDES = ['c_brunch', 'c_ice', 'c_sweet', 'c_taiwanese'];
/** 美容（台派雷達的美容） */
export const BEAUTY_SUBS: SubType[] = [
  { key: 'b_hair', label: '理髮', hint: '美髮、剪髮、理容' },
  { key: 'b_nail', label: '美甲' },
  { key: 'b_lash', label: '美睫' },
  { key: 'b_skin', label: '美容護膚', hint: '臉部保養、除毛' },
  { key: 'b_massage', label: '按摩', hint: '推拿、SPA' },
  { key: 'b_tattoo', label: '刺青' },
  { key: 'b_other', label: '其他' },
];
/** 選物雜貨（台派雷達的選物雜貨；2026-12-21） */
export const SHOP_SUBS: SubType[] = [
  { key: 'g_flower', label: '花藝', hint: '花店、乾燥花' },
  { key: 'g_glasses', label: '眼鏡鐘錶', hint: '眼鏡行、光學、鐘錶' },
  { key: 'g_stationery', label: '文具', hint: '文具、紙品、印刷' },
  { key: 'g_clothes', label: '服飾', hint: '古著、童裝、帽子、布料' },
  { key: 'g_living', label: '生活選物', hint: '選物店、家居、雜貨' },
  { key: 'g_scent', label: '香氛美妝', hint: '香水、香氛、保養品' },
  { key: 'g_toy', label: '玩具動漫', hint: '玩具、公仔、模型' },
  { key: 'g_tech', label: '家電3C', hint: '電器、電腦、相機、沖印' },
  { key: 'g_food', label: '食品伴手禮', hint: '茶葉、伴手禮、南北貨' },
  { key: 'g_craft', label: '手作工藝', hint: '木工、雕刻、皮件' },
  { key: 'g_sport', label: '運動戶外', hint: '運動用品、戶外、安全帽' },
  { key: 'g_other', label: '其他' },
];
const ALL_SUBS = [...CUISINE_SUBS, ...BEAUTY_SUBS, ...SHOP_SUBS];
/** 細類的名稱（「義式」）；不是細類是 null */
export const subLabel = (key: string | null | undefined): string | null => (key ? (ALL_SUBS.find((s) => s.key === key)?.label ?? null) : null);
/** 有自己圖示的細類（「其他」沒有，畫類型的） */
const SUB_GLYPHS = new Set(ALL_SUBS.map((s) => s.key).filter((k) => !k.endsWith('_other')));
/** 細類的圖示 key（glyphSvg 畫得出來的）；沒有自己圖示的是 null（照類型的圖示） */
export const subGlyph = (key: string | null | undefined): string | null => (key && SUB_GLYPHS.has(key) ? key : null);

/** 所有雷達的店家類型（查名稱用；名稱一樣共用 key 的只列一次） */
export const ALL_STORE_TYPES = [...STORE_TYPES, ...[...BOOK_TYPES, ...FOOD_SHOP_TYPES, ...SIGHT_TYPES, ...PET_TYPES, ...ISSUE_TYPES].filter((t, i, all) => !STORE_TYPES.some((x) => x.key === t.key) && all.findIndex((x) => x.key === t.key) === i)];
const STORE_KEYS = new Set(ALL_STORE_TYPES.map((t) => t.key));
export const isStoreType = (v: unknown): v is string => typeof v === 'string' && STORE_KEYS.has(v);

/**
 * 管理者新增的類型（2026-11-30 使用者說在類型錯誤回報那邊管理員可以新增類型；伺服器 worker/src/customTypes.ts，
 * /api/health 的 types）：活動類型、台派店家類型、書店類型。圖示從 CUSTOM_ICONS 選、顏色伺服器自動配
 */
export interface CustomType {
  key: string;
  label: string;
  scope: 'activity' | 'taipai' | 'books' | 'food' | 'sights' | 'dog' | 'party';
  icon: string;
  color: string;
}
/** 新增類型時可以選的圖示（跟伺服器的 CUSTOM_ICONS 一樣） */
export const CUSTOM_ICONS: Array<{ key: string; label: string }> = [
  { key: 'star', label: '星星' },
  { key: 'paw', label: '腳印' },
  { key: 'leaf', label: '葉子' },
  { key: 'flower', label: '花' },
  { key: 'sun', label: '太陽' },
  { key: 'moon', label: '月亮' },
  { key: 'camera', label: '相機' },
  { key: 'house', label: '房子' },
  { key: 'ball', label: '球' },
  { key: 'bell', label: '鈴鐺' },
  { key: 'tag', label: '標籤' },
  { key: 'bike', label: '腳踏車' },
  // 2026-12-01 使用者說再新增幾個圖示，例如麵包
  { key: 'bread', label: '麵包' },
  { key: 'dessert', label: '蛋糕' },
  { key: 'icecream', label: '冰淇淋' },
  { key: 'plant', label: '盆栽' },
  { key: 'shirt', label: '衣服' },
  { key: 'sofa', label: '沙發' },
  { key: 'briefcase', label: '公事包' },
  { key: 'cap', label: '學士帽' },
  { key: 'stage', label: '舞台' },
  { key: 'crystal', label: '水晶球' },
  { key: 'people', label: '兩個人' },
  { key: 'music', label: '音符' },
  { key: 'social', label: '愛心' },
  // 2026-12-04 使用者說店家新增餅乾類型
  { key: 'cookie', label: '餅乾' },
  // 2026-12-05 使用者說新增豆花跟剉冰類型
  { key: 'douhua', label: '豆花' },
  { key: 'shavedice', label: '剉冰' },
  // 2026-12-11 使用者說政黨雷達的「食品安全」換圖（原本用豆花）
  { key: 'foodsafe', label: '食品安全' },
  // 2026-12-14 使用者說公民雷達老鼠問題的圖示改成老鼠
  { key: 'rat', label: '老鼠' },
  // 2026-12-29 使用者說公民雷達新增「統戰」類型、想一個圖示：磁鐵吸著一顆星星（拉攏）
  { key: 'magnet', label: '磁鐵' },
];
const customs = new Map<string, CustomType>();
/** 新增的類型（照新增的順序） */
export const customTypeList = (): CustomType[] => [...customs.values()];
const drop = (list: Array<{ key: string }>, key: string): void => {
  const i = list.findIndex((t) => t.key === key);
  if (i >= 0) list.splice(i, 1);
};
/** 插在「其他」前面 */
const beforeOther = (list: Array<{ key: string; label: string }>, t: { key: string; label: string }): void => {
  const i = list.findIndex((x) => x.key === 'other');
  list.splice(i < 0 ? list.length : i, 0, t);
};
/**
 * 換成這份新增的類型：加進類型清單（店家類型排在「其他」前面，活動類型排最後）、刪掉的拿掉；
 * 名稱、圖示、顏色換了也照新的。回傳有沒有變（有變要重畫類型按鈕、雷達）
 */
export function registerCustomTypes(list: CustomType[]): boolean {
  const next = new Map(list.map((t) => [t.key, t]));
  let changed = false;
  for (const [key, t] of customs) {
    const n = next.get(key);
    if (n && n.label === t.label && n.icon === t.icon && n.color === t.color && n.scope === t.scope) continue;
    for (const l of [STORE_TYPES, BOOK_TYPES, FOOD_SHOP_TYPES, SIGHT_TYPES, PET_TYPES, ISSUE_TYPES, ALL_STORE_TYPES, TOPIC_TYPES]) drop(l, key);
    STORE_KEYS.delete(key);
    customs.delete(key);
    changed = true;
  }
  for (const t of list) {
    if (customs.has(t.key)) continue;
    const item = { key: t.key, label: t.label };
    if (t.scope === 'activity') TOPIC_TYPES.push(item);
    else {
      beforeOther(t.scope === 'books' ? BOOK_TYPES : t.scope === 'sights' ? SIGHT_TYPES : t.scope === 'party' ? ISSUE_TYPES : t.scope === 'food' ? FOOD_SHOP_TYPES : t.scope === 'dog' ? PET_TYPES : STORE_TYPES, item);
      ALL_STORE_TYPES.push(item);
      STORE_KEYS.add(t.key);
    }
    customs.set(t.key, t);
    changed = true;
  }
  return changed;
}
/** 活動的主題是新增的活動類型：名稱一樣的先算，再來是主題裡有那個名稱的（內建的分完才看） */
const customTopic = (topic: string, exact: boolean): string | null => {
  for (const t of customs.values()) if (t.scope === 'activity' && (exact ? topic === t.label : topic.includes(t.label))) return t.key;
  return null;
};

/**
 * 店家類型的顏色（v1.776 使用者說台派店家的圖希望多一點顏色）：雷達、地圖的圓點和類型按鈕都用這個，
 * 類型按鈕就是圖例；拉遠縮成小圓點、看不到小圖示時也分得出類型。上面畫白色小圖示，顏色不要太淡
 */
const STORE_COLORS: Record<string, string> = {
  eat: '#ee7a1a',
  cafe: '#9a6640',
  drink: '#14a093',
  bar: '#7a4fcf',
  book: '#2f6fd6',
  shop: '#e0458e',
  beauty: '#b54bc4',
  stay: '#3d9c46',
  clinic: '#d93a48',
  fitness: '#0b7fa3',
  game: '#c98a00',
  arts: '#a8326e',
  venue: '#7a8a12',
  other: '#66788a',
  // 美食品味手動新增的店家（飲料、酒吧照台派的）
  restaurant: '#ee7a1a',
  snack: '#d93a48',
  coffee: '#9a6640',
  dessert: '#e0458e',
  brunch: '#c98a00',
  truck: '#2f6fd6',
  general: '#2f6fd6',
  issue: '#e0458e',
  used: '#9a6640',
  kids: '#e8891a',
  lit: '#7a4fcf',
  art: '#14a093',
  comic: '#d93a48',
  // 景點雷達（2026-12-02）
  nature: '#3d9c46',
  spring: '#e8891a',
  history: '#9a6640',
  temple: '#d93a48',
  museum: '#7a4fcf',
  park: '#14a093',
  street: '#c98a00',
  farm: '#7a8a12',
  rail: '#2f6fd6',
  hotel: '#e0458e',
  airport: '#0b7fa3',
  // 寵物友善（2026-12-03；餐廳、咖啡、住宿照台派的）
  goods: '#2f6fd6',
  outdoor: '#14a093',
  vet: '#d93a48',
  groom: '#b54bc4',
  pethotel: '#7a4fcf',
  petsupply: '#c98a00',
  // 政黨雷達的市政問題（2026-12-06）
  road: '#e8891a',
  traffic: '#d93a48',
  clean: '#7a8a12',
  flood: '#1e8fd6',
  green: '#3d9c46',
  safety: '#c98a00',
  noise: '#7a4fcf',
};
/** 店家類型的顏色；不是店家類型的（活動主題）是 null */
export const storeColor = (key: string | null | undefined): string | null => (key && STORE_KEYS.has(key) ? (STORE_COLORS[key] ?? customs.get(key)?.color ?? null) : null);

/**
 * 活動類型的顏色（v1.849 使用者說活動這邊也用不同的顏色標示類型）：跟店家一樣，雷達的圓點、類型按鈕（圖例）都用這個，
 * 上面畫白色小圖示。進行中、稍後照舊用大小、閃爍、模糊分，不靠顏色
 */
const TOPIC_COLORS: Record<string, string> = {
  gift: '#e8891a',
  rally: '#d93a48',
  talk: '#2f6fd6',
  music: '#7a4fcf',
  market: '#c98a00',
  craft: '#0b7fa3',
  parade: '#14a093',
  exhibit: '#9a6640',
  care: '#3d9c46',
  social: '#e0458e',
  contest: '#b54bc4',
  // 寵物友善的走失協尋、撿到、送養（2026-12-03）
  lost: '#f0503c',
  found: '#1e8fd6',
  adopt: '#ef6fa8',
};
/** 類型的顏色：店家類型、活動類型；都不是（羽球、沒分類）是 null，照主題的顏色 */
export const typeColor = (key: string | null | undefined): string | null => storeColor(key) ?? (key ? (TOPIC_COLORS[key] ?? customs.get(key)?.color ?? null) : null);

/**
 * 店家的圖示拉遠時跟著縮小（v1.776 使用者說台派店家的圖縮小後要跟著縮小）：雷達範圍 8 km 以內照原本的大小，
 * 範圍每大一倍小兩成，最小一半（預設 50 km 是一半）；km 是雷達的範圍（地圖照縮放換算成一樣的範圍）
 */
export function storeIconScale(km: number): number {
  if (!(km > STORE_FULL_KM)) return 1;
  return Math.max(STORE_MIN_SCALE, 1 - 0.2 * Math.log2(km / STORE_FULL_KM));
}
const STORE_FULL_KM = 8;
const STORE_MIN_SCALE = 0.5;
/** 縮到這個倍數以下圖示太小看不清楚：只畫有顏色的圓點（雷達大約 25 km 以上） */
export const STORE_GLYPH_MIN_SCALE = 0.65;

/** 直接用代碼的小圖示（不照字分）：羽球臨打的羽球、場地出讓的球場（v1.848）；寵物友善的走失、撿到、送養（2026-12-03） */
const DIRECT_GLYPHS = new Set(['shuttle', 'court', 'lost', 'found', 'adopt']);

export function topicGlyph(topic: string | null | undefined): string | null {
  if (!topic) return null;
  if (STORE_KEYS.has(topic) || DIRECT_GLYPHS.has(topic)) return topic;
  return customTopic(topic, true) ?? TOPIC_GROUPS.find((g) => g.words.test(topic))?.key ?? customTopic(topic, false);
}
/** 小圖示（viewBox -12 -12 24 24，圓點半徑約 10；c 是圖示的顏色，可以是 currentColor） */
export function glyphSvg(key: string, c: string): string {
  const s = `stroke="${c}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  switch (key) {
    // ---- 景點雷達的景點類型（2026-12-02）----
    case 'nature': // 兩座山和太陽
      return `<path d="M-7.5 6 L-2.2 -4 L1 1.2 L3.4 -2.4 L7.5 6 Z" fill="${c}"/><circle cx="4.6" cy="-5.6" r="1.8" fill="${c}"/>`;
    case 'spring': // 溫泉（碗上三道熱氣）
      return `<path d="M-6.5 1.5 q0 5.5 6.5 5.5 q6.5 0 6.5 -5.5 Z" fill="${c}"/><path d="M-3.2 -0.6 q-1.3 -1.5 0 -3 q1.3 -1.5 0 -3 M0.2 -0.6 q-1.3 -1.5 0 -3 q1.3 -1.5 0 -3 M3.6 -0.6 q-1.3 -1.5 0 -3 q1.3 -1.5 0 -3" ${s} stroke-width="1.4"/>`;
    case 'history': // 古蹟（屋頂、柱子、台階）
      return `<path d="M-7 -2.6 L0 -7.2 L7 -2.6 Z" fill="${c}"/><path d="M-4.8 -1 V4.4 M0 -1 V4.4 M4.8 -1 V4.4" ${s} stroke-width="1.8"/><rect x="-7" y="5" width="14" height="2.2" rx="0.5" fill="${c}"/>`;
    case 'temple': // 廟（翹起來的屋頂、門）
      return `<path d="M-8 -1.6 q4 -0.8 8 -5.6 q4 4.8 8 5.6 q-2 0.6 -2.6 1.6 H-5.4 q-0.6 -1 -2.6 -1.6 Z" fill="${c}"/><rect x="-5" y="0.6" width="10" height="6.4" fill="${c}"/><rect x="-1.5" y="3" width="3" height="4" fill="#00000055"/>`;
    case 'museum': // 展館（畫框裡的山）
      return `<rect x="-7" y="-6" width="14" height="11.5" rx="1" ${s} stroke-width="1.8"/><path d="M-5 3.4 L-1.6 -1.4 L0.9 1.6 L2.7 -0.4 L5 3.4 Z" fill="${c}"/><circle cx="2.6" cy="-3.2" r="1.2" fill="${c}"/>`;
    case 'park': // 公園（樹）
      return `<circle cx="0" cy="-2.6" r="5" fill="${c}"/><path d="M0 1.5 V7 M-3.2 7 H3.2" ${s} stroke-width="1.8"/>`;
    case 'street': // 老街夜市（燈籠）
      return `<ellipse cx="0" cy="0.4" rx="5" ry="5.4" fill="${c}"/><path d="M-2.6 -5.6 H2.6 M-2.6 6.4 H2.6 M0 -7.6 V-5.6 M0 6.4 V8" ${s} stroke-width="1.6"/><path d="M-5 0.4 H5" stroke="#00000044" stroke-width="1"/>`;
    case 'farm': // 農場（穀倉）
      return `<path d="M-6.5 7 V-1.6 L0 -7 L6.5 -1.6 V7 Z" fill="${c}"/><path d="M-2.6 7 V2 H2.6 V7 M-2.6 2 L2.6 7 M2.6 2 L-2.6 7" stroke="#00000055" stroke-width="1.1" fill="none"/>`;
    case 'rail': // 火車頭
      return `<rect x="-5.5" y="-7" width="11" height="11" rx="2.6" fill="${c}"/><rect x="-3.8" y="-5" width="7.6" height="4" rx="0.8" fill="#00000044"/><path d="M-4 4.5 L-6.2 7.6 M4 4.5 L6.2 7.6" ${s} stroke-width="1.6"/>`;
    // ---- 政黨雷達的市政問題（2026-12-06）----
    case 'road': // 三角錐（兩道條紋）、底座
      return `<path d="M-1.4 -7.6 H1.4 L2.3 -4.6 H-2.3 Z M-2.9 -2.8 H2.9 L3.8 0.2 H-3.8 Z M-4.3 2 H4.3 L5 4.6 H-5 Z" fill="${c}"/><rect x="-7" y="5.2" width="14" height="2.2" rx="0.8" fill="${c}"/>`;
    case 'traffic': // 紅綠燈
      return `<rect x="-3.9" y="-8" width="7.8" height="16" rx="2.4" ${s} stroke-width="1.6"/><circle cx="0" cy="-4.3" r="1.6" fill="${c}"/><circle cx="0" cy="0" r="1.6" fill="${c}"/><circle cx="0" cy="4.3" r="1.6" fill="${c}"/>`;
    case 'clean': // 垃圾桶
      return `<path d="M-6.2 -4.6 H6.2 M-2 -4.6 V-6.8 H2 V-4.6" ${s} stroke-width="1.7"/><path d="M-4.8 -2.6 L-3.8 7 H3.8 L4.8 -2.6 Z" fill="${c}"/><path d="M-1.6 -0.4 V4.8 M1.6 -0.4 V4.8" stroke="#00000055" stroke-width="1.2" stroke-linecap="round"/>`;
    case 'flood': // 水滴和水波
      return `<path d="M0 -8 C2.6 -4.6 4.2 -2.6 4.2 -0.6 A4.2 4.2 0 0 1 -4.2 -0.6 C-4.2 -2.6 -2.6 -4.6 0 -8 Z" fill="${c}"/><path d="M-7.4 6.2 q1.85 -1.7 3.7 0 t3.7 0 t3.7 0 t3.7 0" ${s} stroke-width="1.6"/>`;
    case 'green': // 樹和長椅
      return `<circle cx="-1.8" cy="-3" r="4.6" fill="${c}"/><path d="M-1.8 0.8 V7 M-7 7 H7" ${s} stroke-width="1.7"/><path d="M2.4 3.6 H6.8 M3 3.6 V7 M6.2 3.6 V7" ${s} stroke-width="1.4"/>`;
    case 'safety': // 三角形裡一個驚嘆號
      return `<path d="M0 -7.4 L7.6 6.2 H-7.6 Z" fill="${c}"/><path d="M0 -2.4 V1.6" stroke="#00000066" stroke-width="1.9" stroke-linecap="round"/><circle cx="0" cy="4" r="1.05" fill="#00000066"/>`;
    case 'noise': // 喇叭和聲波
      return `<path d="M-7 -2.6 H-4 L0.4 -6.4 V6.4 L-4 2.6 H-7 Z" fill="${c}"/><path d="M2.8 -2.8 Q4.6 0 2.8 2.8 M5.2 -5.4 Q8.6 0 5.2 5.4" ${s} stroke-width="1.6"/>`;
    case 'gift': // 禮物盒
      return `<rect x="-5.5" y="-1.5" width="11" height="7" rx="1" fill="${c}"/><rect x="-6.5" y="-4.5" width="13" height="3" rx="0.8" fill="${c}"/><path d="M0 -4.5 c-1.2 -3 -4.6 -3 -3.6 -0.6 M0 -4.5 c1.2 -3 4.6 -3 3.6 -0.6" ${s} stroke-width="1.5"/><path d="M0 -4.5 V5.5" stroke="#00000055" stroke-width="1.6"/>`;
    case 'rally': // 擴音器
      return `<path d="M-6.5 -2.5 h3 l6.5 -4 v13 l-6.5 -4 h-3 z" fill="${c}"/><path d="M-4.5 2.5 l1 4" ${s} stroke-width="1.8"/><path d="M5 -2.5 q1.6 2.5 0 5" ${s} stroke-width="1.5"/>`;
    case 'talk': // 麥克風
      return `<rect x="-2.6" y="-7.5" width="5.2" height="9" rx="2.6" fill="${c}"/><path d="M-5 -0.5 a5 5 0 0 0 10 0 M0 4.5 v2.5 M-3 7 h6" ${s} stroke-width="1.6"/>`;
    case 'music': // 兩個音符
      return `<path d="M-2 4 V-5.5 L5.5 -7 V2.5" ${s} stroke-width="1.6"/><ellipse cx="-4" cy="4.2" rx="2.4" ry="1.9" fill="${c}"/><ellipse cx="3.5" cy="2.7" rx="2.4" ry="1.9" fill="${c}"/>`;
    case 'market': // 攤位（條紋遮陽篷）
      return `<path d="M-7 -2.5 L-5.5 -7 H5.5 L7 -2.5 Z" fill="${c}"/><path d="M-7 -2.5 q1.75 2.2 3.5 0 q1.75 2.2 3.5 0 q1.75 2.2 3.5 0 q1.75 2.2 3.5 0" fill="${c}"/><path d="M-5.5 0 V6.5 M5.5 0 V6.5 M-6.5 3 H6.5" ${s} stroke-width="1.6"/>`;
    case 'craft': // 鉛筆
      return `<path d="M-6.5 6.5 l1.2 -4.2 l7.8 -7.8 l3 3 l-7.8 7.8 z" fill="${c}"/><path d="M-5.3 2.3 l3 3" stroke="#00000055" stroke-width="1.2"/>`;
    case 'parade': // 小旗子
      return `<path d="M-4.5 7 V-7" ${s} stroke-width="1.8"/><path d="M-4.5 -7 L6.5 -4 L-4.5 -1 Z" fill="${c}"/>`;
    case 'exhibit': // 畫框
      return `<rect x="-6.5" y="-6" width="13" height="12" rx="1" ${s} stroke-width="1.6"/><path d="M-4.5 3.8 l3 -4 l2 2.4 l1.6 -1.6 l2.4 3.2 z" fill="${c}"/><circle cx="2.6" cy="-2.6" r="1.3" fill="${c}"/>`;
    case 'care': // 小樹苗（志工、淨灘；v1.677 愛心給聯誼）
      return `<path d="M0 7 V-1" ${s} stroke-width="1.8"/><path d="M0 0 C-0.8 -4.6 -5.6 -6 -7 -4.2 C-6.2 -0.9 -3 0.3 0 0 Z" fill="${c}"/><path d="M0 -1.8 C0.9 -6.6 5.8 -7.8 7 -5.8 C6 -2.6 3 -1.6 0 -1.8 Z" fill="${c}"/><path d="M-3.5 7 H3.5" ${s} stroke-width="1.6"/>`;
    case 'social': // 愛心（聯誼）
      return `<path d="M0 6 C-4 3 -7 0.5 -7 -2.5 a3.4 3.4 0 0 1 7 -1.2 a3.4 3.4 0 0 1 7 1.2 C7 0.5 4 3 0 6 z" fill="${c}"/>`;
    case 'contest': // 獎盃（比賽）
      return `<path d="M-4.6 -7 H4.6 V-3.2 A4.6 4.6 0 0 1 -4.6 -3.2 Z" fill="${c}"/><path d="M-4.6 -5.6 H-6.6 V-4.4 A2.6 2.6 0 0 0 -3.6 -1.6 M4.6 -5.6 H6.6 V-4.4 A2.6 2.6 0 0 1 3.6 -1.6" ${s} stroke-width="1.4"/><rect x="-1.1" y="1.2" width="2.2" height="3" fill="${c}"/><rect x="-4.2" y="4" width="8.4" height="3" rx="0.9" fill="${c}"/>`;
    case 'eat': // 碗和筷子
      return `<path d="M-7 -1 h14 a7 6.5 0 0 1 -14 0 z" fill="${c}"/><path d="M-3.5 6.5 h7" ${s} stroke-width="1.6"/><path d="M1 -2.5 L5.5 -8 M3 -2.5 L7.5 -7" ${s} stroke-width="1.4"/>`;
    case 'cafe': // 咖啡杯冒煙
    case 'coffee':
      return `<path d="M-6.5 -1.5 h10 v4 a5 5 0 0 1 -10 0 z" fill="${c}"/><path d="M3.5 0 h1.4 a2 2 0 0 1 0 4 h-1.6" ${s} stroke-width="1.5"/><path d="M-3.5 -4 q-1 -1.6 0 -3.2 M0 -4 q-1 -1.6 0 -3.2" ${s} stroke-width="1.3"/>`;
    case 'drink': // 手搖杯和吸管
      return `<path d="M-4.6 -3.5 h9.2 l-1.4 10.5 h-6.4 z" fill="${c}"/><path d="M-5.6 -3.5 h11.2" ${s} stroke-width="1.6"/><path d="M0.5 -3.5 L2.5 -8.5" ${s} stroke-width="1.5"/><circle cx="-1.6" cy="4.6" r="0.9" fill="#00000055"/><circle cx="1.4" cy="4.8" r="0.9" fill="#00000055"/>`;
    case 'restaurant': // 叉子和刀子（餐廳）
      return `<path d="M-4.5 -7.5 V-3 a1.8 1.8 0 0 0 3.6 0 V-7.5 M-2.7 -7.5 V-3" ${s} stroke-width="1.3"/><path d="M-2.7 -1.4 V7.2" ${s} stroke-width="1.9"/><path d="M4.4 7.2 V-7.6 C1.6 -6 1.4 -1.4 2.4 0.6 H4.4" fill="${c}"/><path d="M4.4 0 V7.2" ${s} stroke-width="1.9"/>`;
    case 'snack': // 一碗滷肉飯：碗、白飯堆上面一層肉燥（滴下來的波浪邊）、半顆滷蛋（2026-12-10 使用者說台式小吃換成比較能代表的，選了滷肉飯；美食雷達的小吃一起換）
      return `<path d="M-6.8 0.2 H6.8 C6.8 4.2 3.8 6.2 0 6.2 C-3.8 6.2 -6.8 4.2 -6.8 0.2 Z" fill="${c}"/><rect x="-2.6" y="6.2" width="5.2" height="1.5" rx="0.6" fill="${c}"/><path d="M-6 0.2 C-6 -4.4 -3 -6.6 0 -6.6 C3 -6.6 6 -4.4 6 0.2 Z" fill="${c}"/><path d="M-6.8 0.2 H6.8" stroke="#00000044" stroke-width="1"/><path d="M-5.4 -2.2 C-4.8 -5 -2.6 -6.4 0 -6.4 C2.6 -6.4 4.8 -5 5.4 -2.2 C4.2 -1 3.2 -2.6 1.8 -1.6 C0.6 -0.8 -0.6 -2.4 -2 -1.4 C-3.2 -0.6 -4.4 -1.4 -5.4 -2.2 Z" fill="#00000080"/><ellipse cx="-1.4" cy="-4" rx="2.9" ry="2.1" fill="${c}"/><circle cx="-1.4" cy="-4" r="1.15" fill="#00000055"/>`;
    case 'dessert': // 一塊蛋糕上面一顆櫻桃（甜點）
      return `<path d="M-7 6 V0 L6.5 -4.5 V6 Z" fill="${c}"/><path d="M-7 2.6 L6.5 -1.6" stroke="#00000055" stroke-width="1.1"/><circle cx="1.4" cy="-5.2" r="1.9" fill="${c}"/><path d="M1.6 -7 q0.8 -1.4 2.4 -1.5" ${s} stroke-width="1"/>`;
    case 'brunch': // 荷包蛋（早午餐）
      return `<path d="M-1 -7 C3.5 -7.4 7.4 -4.2 6.8 0.4 C6.4 4.4 3 7 -1 6.8 C-5.2 6.6 -7.6 3.6 -7.2 0 C-6.8 -3.8 -4.8 -6.8 -1 -7 Z" fill="${c}"/><circle cx="-0.4" cy="-0.2" r="3" fill="#00000055"/>`;
    case 'truck': // 餐車（車身、遮雨棚、輪子）
      return `<path d="M-7.5 4 V-3.5 a1.2 1.2 0 0 1 1.2 -1.2 H3 L6.2 -0.8 L7.5 0.2 V4 Z" fill="${c}"/><path d="M-6.6 -6.6 H2.4 L1.6 -4.7 H-5.8 Z" fill="${c}"/><rect x="-5.6" y="-2.8" width="6" height="3.2" rx="0.6" fill="#00000055"/><circle cx="-4" cy="4.6" r="2" fill="${c}" stroke="#00000055" stroke-width="1"/><circle cx="4" cy="4.6" r="2" fill="${c}" stroke="#00000055" stroke-width="1"/>`;
    case 'bar': // 雞尾酒杯
      return `<path d="M-6.5 -6 h13 l-6.5 7 z" fill="${c}"/><path d="M0 1 V6.5 M-3.5 6.8 h7" ${s} stroke-width="1.6"/>`;
    case 'book': // 打開的書
    case 'general':
      return `<path d="M0 -4.5 C-2.5 -6.5 -5.5 -6.5 -7 -5.5 V5.5 C-5.5 4.5 -2.5 4.5 0 6.5 Z" fill="${c}"/><path d="M0 -4.5 C2.5 -6.5 5.5 -6.5 7 -5.5 V5.5 C5.5 4.5 2.5 4.5 0 6.5 Z" fill="${c}"/><path d="M0 -4.5 V6.5" stroke="#00000055" stroke-width="1"/>`;
    case 'shop': // 購物袋
      return `<rect x="-5.5" y="-2.5" width="11" height="9" rx="1.2" fill="${c}"/><path d="M-2.6 -2.5 v-1.5 a2.6 2.6 0 0 1 5.2 0 v1.5" ${s} stroke-width="1.5"/>`;
    case 'beauty': // 口紅（斜切的口紅頭、環、管身；2026-12-10 使用者說剪刀給理髮、美容換一張圖）
      return `<g transform="rotate(16)"><path d="M-2.4 -2 V-6.2 L2.4 -8.6 V-2 Z" fill="${c}"/><rect x="-3.2" y="-1.6" width="6.4" height="2.2" rx="0.5" fill="${c}"/><rect x="-3.8" y="1" width="7.6" height="7" rx="1.2" fill="${c}"/><path d="M-3.8 3.4 H3.8" stroke="#00000044" stroke-width="1"/><path d="M-1 -5.4 V-3" stroke="#00000044" stroke-width="1" stroke-linecap="round"/></g>`;
    case 'airport': // 飛機（從上面看）
      return `<path d="M0 -7.6 C1 -7.6 1.4 -6.3 1.4 -5 V-2.2 L7.4 1.7 V3.6 L1.4 1.9 V5 L3.2 6.4 V7.7 L0 6.8 L-3.2 7.7 V6.4 L-1.4 5 V1.9 L-7.4 3.6 V1.7 L-1.4 -2.2 V-5 C-1.4 -6.3 -1 -7.6 0 -7.6 Z" fill="${c}"/>`;
    case 'hotel':
    case 'stay': // 床
      return `<path d="M-7 5.5 V-5 M7 5.5 V1 M-7 1 H7" ${s} stroke-width="1.6"/><rect x="-6.5" y="-2.8" width="4.6" height="3.2" rx="1.2" fill="${c}"/><path d="M-1.4 1 V-2 h6.6 a1.8 1.8 0 0 1 1.8 1.8 V1 z" fill="${c}"/>`;
    case 'clinic': // 十字
      return `<path d="M-2.2 -7 h4.4 v4.8 h4.8 v4.4 h-4.8 v4.8 h-4.4 v-4.8 h-4.8 v-4.4 h4.8 z" fill="${c}"/>`;
    case 'issue': // 封面有愛心的書（性別、人權、台灣這些社會議題）
      return `<rect x="-5.5" y="-7" width="11" height="14" rx="1.2" fill="${c}"/><path d="M-3.6 -7 V7" stroke="#00000055" stroke-width="1.2"/><path d="M1 3.4 c-2.4 -1.6 -3.6 -2.8 -3.6 -4.3 a1.8 1.8 0 0 1 3.6 -0.5 a1.8 1.8 0 0 1 3.6 0.5 c0 1.5 -1.2 2.7 -3.6 4.3 z" fill="#00000055"/>`;
    case 'used': // 疊起來的書（二手書）
      return `<rect x="-6.5" y="2" width="13" height="4.6" rx="1" fill="${c}"/><rect x="-5.5" y="-2.8" width="11" height="4.2" rx="1" fill="${c}"/><rect x="-6" y="-7.4" width="11.5" height="4" rx="1" fill="${c}" transform="rotate(-6)"/><path d="M-4 4.3 h8 M-3 -0.7 h6" stroke="#00000055" stroke-width="1"/>`;
    case 'kids': // 氣球（童書繪本）
      return `<ellipse cx="0" cy="-2.2" rx="5" ry="5.8" fill="${c}"/><path d="M-1.1 3.5 h2.2 l-1.1 1.5 z" fill="${c}"/><path d="M0 5 q-2 1.6 0 3.2" ${s} stroke-width="1.2"/>`;
    case 'lit': // 羽毛筆（文學詩集）
      return `<path d="M6.5 -7.5 C0 -6.5 -4 -1.5 -4.8 4.8 C-1 3 4 -1.5 6.5 -7.5 Z" fill="${c}"/><path d="M-3.4 3.2 L3.2 -3.6" stroke="#00000055" stroke-width="1.1" stroke-linecap="round"/><path d="M-4.8 4.8 L-6.8 7.2" ${s} stroke-width="1.5"/>`;
    case 'art': // 調色盤
      return `<path d="M0 -7 C-5 -7 -7.5 -3.5 -7.5 0 C-7.5 4.5 -4 7 0 7 C1.8 7 2.2 5.6 1.2 4.4 C0.2 3.2 1 1.6 2.8 1.8 C5.5 2 7.5 0.5 7.5 -1.5 C7.5 -4.5 4.5 -7 0 -7 Z" fill="${c}"/><circle cx="-4" cy="-0.6" r="1.3" fill="#00000055"/><circle cx="-1.6" cy="-4.2" r="1.3" fill="#00000055"/><circle cx="2.6" cy="-4" r="1.3" fill="#00000055"/><circle cx="-3.2" cy="3.6" r="1.3" fill="#00000055"/>`;
    case 'comic': // 對話框加驚嘆號（漫畫）
      return `<path d="M-7 -5.5 a2 2 0 0 1 2 -2 h10 a2 2 0 0 1 2 2 v7 a2 2 0 0 1 -2 2 h-5 l-4.2 3.6 v-3.6 h-0.8 a2 2 0 0 1 -2 -2 z" fill="${c}"/><path d="M0 -5.2 v3.6" stroke="#00000055" stroke-width="1.8" stroke-linecap="round"/><circle cx="0" cy="0.9" r="1" fill="#00000055"/>`;
    case 'fitness': // 啞鈴（健身）
      return `<rect x="-4.2" y="-1.1" width="8.4" height="2.2" rx="0.8" fill="${c}"/><rect x="-6.6" y="-4.8" width="2.8" height="9.6" rx="1" fill="${c}"/><rect x="3.8" y="-4.8" width="2.8" height="9.6" rx="1" fill="${c}"/><rect x="-8.4" y="-2.9" width="1.9" height="5.8" rx="0.7" fill="${c}"/><rect x="6.5" y="-2.9" width="1.9" height="5.8" rx="0.7" fill="${c}"/>`;
    case 'game': // 骰子（桌遊）
      return `<rect x="-6.5" y="-6.5" width="13" height="13" rx="2.6" fill="${c}"/><circle cx="-3" cy="-3" r="1.35" fill="#00000066"/><circle cx="3" cy="-3" r="1.35" fill="#00000066"/><circle cx="0" cy="0" r="1.35" fill="#00000066"/><circle cx="-3" cy="3" r="1.35" fill="#00000066"/><circle cx="3" cy="3" r="1.35" fill="#00000066"/>`;
    case 'arts': // 畫框裡的山和太陽（藝文展演）
      return `<rect x="-6.6" y="-5.6" width="13.2" height="11.2" rx="1.4" fill="none" stroke="${c}" stroke-width="2"/><path d="M-4.6 3.7 L-1.6 -0.4 L0.8 2 L2.6 0.4 L4.6 3.7 Z" fill="${c}"/><circle cx="2.3" cy="-2.3" r="1.4" fill="${c}"/>`;
    case 'venue': // 鑰匙（場地租借）
      return `<circle cx="-3.4" cy="-3.4" r="4" fill="${c}"/><circle cx="-3.4" cy="-3.4" r="1.6" fill="#00000066"/><path d="M-0.8 -0.8 L6.2 6.2" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><path d="M2.6 2.6 L4.6 0.6 M4.6 4.6 L6.4 2.8" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'shuttle': // 羽毛球（羽球臨打，v1.848 使用者說換成羽球的圖示）：下面圓圓的球頭，上面一圈羽毛，斜斜的
      return `<g transform="translate(-1.6 1.6) rotate(30)"><path d="M-2.6 2.2 L-6 -7 Q0 -8.6 6 -7 L2.6 2.2 Z" fill="${c}"/><path d="M-1.3 1.8 L-3 -7.6 M1.3 1.8 L3 -7.6 M0 1.8 V-7.9 M-4.4 -2.6 Q0 -3.6 4.4 -2.6" stroke="#00000055" stroke-width="0.9" fill="none"/><path d="M-3 2 h6 v1 a3 3 0 0 1 -6 0 z" fill="${c}"/></g>`;
    case 'court': // 羽球場（從上面看，場地出讓）：外框、中間的網、發球線
      return `<rect x="-7.5" y="-5.5" width="15" height="11" rx="0.8" fill="${c}"/><path d="M0 -5.5 V5.5" stroke="#00000077" stroke-width="1.6"/><path d="M-2.6 -5.5 V5.5 M2.6 -5.5 V5.5 M-7.5 0 H-2.6 M2.6 0 H7.5 M-7.5 -4 H7.5 M-7.5 4 H7.5" stroke="#00000055" stroke-width="0.8" fill="none"/>`;
    // ---- 寵物友善的店家類型、走失協尋（2026-12-03）----
    case 'goods': // 提籃（商店）
      return `<path d="M-7 -1.4 H7 L5.2 6.6 H-5.2 Z" fill="${c}"/><path d="M-4.2 -1.4 L-1.6 -6.6 M4.2 -1.4 L1.6 -6.6" ${s} stroke-width="1.6"/><path d="M-2.4 1 V4.6 M0 1 V4.6 M2.4 1 V4.6" stroke="#00000055" stroke-width="1.1"/>`;
    case 'outdoor': // 兩棵松樹和草地（戶外場地：公園、步道）
      return `<path d="M-3.4 -7.2 L-7.8 2 H1 Z" fill="${c}"/><path d="M3.6 -3.6 L-0.4 4.2 H7.6 Z" fill="${c}"/><path d="M-3.4 2 V6 M3.6 4.2 V6.4 M-8 7 H8" ${s} stroke-width="1.6"/>`;
    case 'vet': // 愛心裡一個十字（寵物醫院）
      return `<path d="M0 6.6 C-4.2 3.4 -7.4 0.8 -7.4 -2.4 a3.6 3.6 0 0 1 7.4 -1.3 a3.6 3.6 0 0 1 7.4 1.3 C7.4 0.8 4.2 3.4 0 6.6 z" fill="${c}"/><path d="M0 -3.2 V2.6 M-2.9 -0.3 H2.9" stroke="#00000066" stroke-width="1.9" stroke-linecap="round"/>`;
    case 'groom': // 梳子（寵物美容）
      return `<rect x="-7" y="-5.6" width="14" height="4.2" rx="1.4" fill="${c}"/><path d="M-5.8 -1.4 V5.4 M-3.5 -1.4 V5.4 M-1.2 -1.4 V5.4 M1.2 -1.4 V5.4 M3.5 -1.4 V5.4 M5.8 -1.4 V5.4" ${s} stroke-width="1.4"/>`;
    case 'pethotel': // 狗屋（寵物旅館）：屋頂、拱形的門
      return `<path d="M-7.6 -0.4 L0 -7 L7.6 -0.4" ${s} stroke-width="1.9"/><path d="M-5.6 -1.6 L0 -6.3 L5.6 -1.6 V6.6 H-5.6 Z" fill="${c}"/><path d="M-2.3 6.6 V3.2 a2.3 2.3 0 0 1 4.6 0 V6.6 Z" fill="#00000066"/>`;
    case 'petsupply': // 骨頭（寵物用品）
      return `<g transform="rotate(-30)"><rect x="-4.6" y="-1.6" width="9.2" height="3.2" fill="${c}"/><circle cx="-5.2" cy="-1.9" r="2.3" fill="${c}"/><circle cx="-5.2" cy="1.9" r="2.3" fill="${c}"/><circle cx="5.2" cy="-1.9" r="2.3" fill="${c}"/><circle cx="5.2" cy="1.9" r="2.3" fill="${c}"/></g>`;
    case 'lost': // 放大鏡裡一個腳印（走失協尋）
      return `<circle cx="-1.6" cy="-1.6" r="4.9" ${s} stroke-width="2"/><path d="M1.9 1.9 L6.6 6.6" ${s} stroke-width="2.6"/><ellipse cx="-1.6" cy="-0.5" rx="1.7" ry="1.4" fill="${c}"/><circle cx="-3.5" cy="-2.6" r="0.8" fill="${c}"/><circle cx="-1.6" cy="-3.6" r="0.8" fill="${c}"/><circle cx="0.3" cy="-2.6" r="0.8" fill="${c}"/>`;
    case 'found': // 腳印（撿到待認領）
      return glyphSvg('paw', c);
    case 'adopt': // 房子裡一顆愛心（送養：找新家）
      return `<path d="M-7.6 -0.4 L0 -7 L7.6 -0.4" ${s} stroke-width="1.9"/><path d="M-5.6 -1.6 L0 -6.3 L5.6 -1.6 V6.6 H-5.6 Z" fill="${c}"/><path d="M0 4.6 C-1.9 3.3 -2.9 2.3 -2.9 1.1 a1.45 1.45 0 0 1 2.9 -0.5 a1.45 1.45 0 0 1 2.9 0.5 C2.9 2.3 1.9 3.3 0 4.6 z" fill="#00000066"/>`;
    // ---- 店家的細類：料理、美容（2026-12-03 使用者說餐廳、美容分細類；「其他」畫類型的）----
    case 'c_italian': // 一片披薩（餅皮、三片臘腸）
      return `<path d="M-6.8 -4.4 Q0 -7.8 6.8 -4.4 L0 7.4 Z" fill="${c}"/><path d="M-5.8 -2.6 Q0 -5.6 5.8 -2.6" stroke="#00000044" stroke-width="1.1" fill="none"/><circle cx="-1.9" cy="-0.6" r="1.25" fill="#00000055"/><circle cx="2" cy="0.2" r="1.15" fill="#00000055"/><circle cx="-0.1" cy="3.6" r="1" fill="#00000055"/>`;
    case 'c_american': // 漢堡（上面的麵包有芝麻、肉排、下面的麵包）
      return `<path d="M-7 -1.4 C-7 -5.4 -3.6 -7.2 0 -7.2 C3.6 -7.2 7 -5.4 7 -1.4 Z" fill="${c}"/><rect x="-7.6" y="0" width="15.2" height="2.8" rx="1.4" fill="${c}"/><path d="M-7 4.2 H7 V4.8 a2.2 2.2 0 0 1 -2.2 2.2 H-4.8 a2.2 2.2 0 0 1 -2.2 -2.2 Z" fill="${c}"/><path d="M-3 -4.4 l0.8 -0.5 M0 -5.4 l0.8 -0.3 M2.8 -4.2 l0.8 0.3" stroke="#00000055" stroke-width="1" stroke-linecap="round"/>`;
    case 'c_japanese': // 飯糰（三角形、下面一片海苔）
      return `<path d="M0 -7.2 C1.6 -7.2 7.6 2.6 7.4 4.8 C7.2 6.8 5.4 7.2 0 7.2 C-5.4 7.2 -7.2 6.8 -7.4 4.8 C-7.6 2.6 -1.6 -7.2 0 -7.2 Z" fill="${c}"/><rect x="-3.1" y="1.4" width="6.2" height="5.8" rx="0.6" fill="#00000066"/>`;
    case 'c_korean': // 石鍋拌飯（碗、堆起來的飯菜上一顆蛋、長湯匙）
      return `<path d="M-7.4 -0.4 H7.4 C7.4 4.4 4.2 7 0 7 C-4.2 7 -7.4 4.4 -7.4 -0.4 Z" fill="${c}"/><path d="M-6 -1.4 C-5 -5.4 5 -5.4 6 -1.4 Z" fill="${c}"/><circle cx="-0.6" cy="-3.2" r="1.5" fill="#00000055"/><path d="M-7.4 -0.4 H7.4" stroke="#00000044" stroke-width="1"/><path d="M3.4 -2.6 L6.4 -7" ${s} stroke-width="1.2"/><ellipse cx="6.8" cy="-7.4" rx="1.1" ry="1.5" transform="rotate(34 6.8 -7.4)" fill="${c}"/>`;
    case 'c_thai': // 辣椒（泰式、南洋）
      return `<path d="M-6.6 5.8 C-1.6 6.6 3.6 3.2 4.8 -2.4 C5.2 -4.2 3.4 -5.2 2.4 -3.8 C0.6 -0.8 -2.6 2.2 -6.6 3.2 C-7.8 3.6 -7.8 5.6 -6.6 5.8 Z" fill="${c}"/><path d="M1.6 -3 C2 -5.2 4.8 -5.8 5.8 -3.6" ${s} stroke-width="1.5"/><path d="M3.8 -4.6 C3.8 -6.2 4.8 -7.4 6.6 -7.6" ${s} stroke-width="1.5"/>`;
    case 'c_chinese': // 包子（上面的摺）
      return `<path d="M-7.4 4.2 C-7.6 -0.8 -4 -5.6 0 -6.8 C4 -5.6 7.6 -0.8 7.4 4.2 C7.4 6 6 6.8 0 6.8 C-6 6.8 -7.4 6 -7.4 4.2 Z" fill="${c}"/><path d="M0 -6.2 L-3.6 -0.8 M0 -6.2 L0 -0.2 M0 -6.2 L3.6 -0.8" stroke="#00000044" stroke-width="1.2" stroke-linecap="round"/>`;
    case 'c_taiwanese': // 滷肉飯（台式料理，跟美食雷達的小吃一樣）
      return glyphSvg('snack', c);
    case 'c_stirfry': // 炒鍋（拋起來的菜、長柄）
      return `<path d="M-7.6 -0.2 H4.4 C4.4 4 1.4 6.4 -1.6 6.4 C-4.6 6.4 -7.6 4 -7.6 -0.2 Z" fill="${c}"/><path d="M4.2 0.6 L7.8 -1.8" ${s} stroke-width="2"/><circle cx="-4.6" cy="-3" r="1.3" fill="${c}"/><circle cx="-1.6" cy="-5.4" r="1.3" fill="${c}"/><circle cx="1.6" cy="-3.4" r="1.3" fill="${c}"/><path d="M-5.2 -5.6 q0.6 -1.4 2 -1.8 M0.8 -6.6 q1.4 -0.4 2.6 0.6" ${s} stroke-width="1"/>`;
    case 'c_hotpot': // 鴛鴦鍋（兩邊的把手、中間一道 S、冒煙）
      return `<rect x="-7.6" y="-2.4" width="15.2" height="2" rx="1" fill="${c}"/><path d="M-6.4 0 H6.4 V2.8 C6.4 5.4 4.6 6.8 2 6.8 H-2 C-4.6 6.8 -6.4 5.4 -6.4 2.8 Z" fill="${c}"/><path d="M-6.4 1.4 H-8.2 M6.4 1.4 H8.2" ${s} stroke-width="1.8"/><path d="M0.6 0 C-1.8 1.8 2 3.8 -0.4 6.6" stroke="#00000055" stroke-width="1.1" fill="none" stroke-linecap="round"/><path d="M-3 -4 q-1 -1.4 0 -2.8 M0.4 -4 q-1 -1.4 0 -2.8 M3.8 -4 q-1 -1.4 0 -2.8" ${s} stroke-width="1.2"/>`;
    case 'c_grill': // 烤肉爐（爐上兩塊肉、三隻腳、冒煙）
      return `<path d="M-7 -0.6 H7 C7 3.4 3.8 5.4 0 5.4 C-3.8 5.4 -7 3.4 -7 -0.6 Z" fill="${c}"/><path d="M-3.2 4.8 L-4.8 7.6 M3.2 4.8 L4.8 7.6 M0 5.4 V7.6" ${s} stroke-width="1.5"/><rect x="-5.6" y="-3.8" width="5" height="2.4" rx="1.2" fill="${c}"/><rect x="0.6" y="-3.8" width="5" height="2.4" rx="1.2" fill="${c}"/><path d="M-4 -3.4 l1 1.6 M-2.4 -3.4 l1 1.6 M2.2 -3.4 l1 1.6 M3.8 -3.4 l1 1.6" stroke="#00000044" stroke-width="0.8" stroke-linecap="round"/><path d="M-3 -5.2 q-0.9 -1.2 0 -2.4 M3.2 -5.2 q-0.9 -1.2 0 -2.4" ${s} stroke-width="1.2"/>`;
    case 'c_noodle': // 一碗麵，筷子夾起麵條
      return `<path d="M-7.4 -0.4 H7.4 C7.4 4.2 4 6.8 0 6.8 C-4 6.8 -7.4 4.2 -7.4 -0.4 Z" fill="${c}"/><path d="M-1.8 -0.4 q-0.9 -1.5 0 -3 q0.9 -1.5 0 -3 M0.8 -0.4 q-0.9 -1.5 0 -3 q0.9 -1.5 0 -3" ${s} stroke-width="1.2"/><path d="M-4.6 -6.8 L7 -7.8 M-4.6 -5.2 L7 -5.6" ${s} stroke-width="1.2"/><circle cx="4" cy="2.2" r="1.5" fill="#00000044"/>`;
    case 'c_veg': // 葉子（素食）
      return glyphSvg('leaf', c);
    case 'c_brunch': // 吐司上一顆荷包蛋（早午餐）
      return `<path d="M-6 7 V-1.4 C-8 -2 -8.2 -7.2 -3.8 -7.2 H3.8 C8.2 -7.2 8 -2 6 -1.4 V7 Z" fill="${c}"/><path d="M-4.4 5.6 V-2.4 C-6.2 -3 -6 -5.8 -3.4 -5.8 H3.4 C6 -5.8 6.2 -3 4.4 -2.4 V5.6 Z" stroke="#00000044" stroke-width="1" fill="none"/><circle cx="0" cy="0.6" r="2.5" fill="#00000055"/>`;
    case 'c_ice': // 一碗剉冰（尖尖的冰山、淋上的糖水、紅豆、碗）
      return `<path d="M-7 0.6 H7 C7 4.2 4.2 6 0 6 C-4.2 6 -7 4.2 -7 0.6 Z" fill="${c}"/><rect x="-2.6" y="6.4" width="5.2" height="1.4" rx="0.6" fill="${c}"/><path d="M-6.4 -0.4 C-5.4 -3 -2.4 -7.4 0 -7.4 C2.4 -7.4 5.4 -3 6.4 -0.4 Z" fill="${c}"/><path d="M-3.6 -4 C-2 -2.8 -0.6 -5 1 -3.8 C2.2 -3 3 -4.4 3.8 -3.8" stroke="#00000055" stroke-width="1.2" fill="none" stroke-linecap="round"/><circle cx="-2.4" cy="-1.6" r="0.9" fill="#00000055"/><circle cx="1" cy="-1.4" r="0.9" fill="#00000055"/><circle cx="3.4" cy="-1.9" r="0.8" fill="#00000055"/>`;
    case 'b_hair': // 剪刀（理髮、美髮、剪髮；2026-12-10 使用者說理髮改成剪刀，原本是吹風機）
      return `<circle cx="-3.6" cy="4.2" r="2.3" ${s} stroke-width="1.5"/><circle cx="3.6" cy="4.2" r="2.3" ${s} stroke-width="1.5"/><path d="M-2.2 2.4 L4 -7 M2.2 2.4 L-4 -7" ${s} stroke-width="1.6"/>`;
    case 'b_nail': // 指甲油（蓋子、瓶子、一道反光）
      return `<rect x="-1.9" y="-7.6" width="3.8" height="5.6" rx="0.9" fill="${c}"/><rect x="-5.4" y="-1.2" width="10.8" height="8.6" rx="2.8" fill="${c}"/><path d="M-3 1.4 V4.6" stroke="#00000044" stroke-width="1.3" stroke-linecap="round"/>`;
    case 'b_lash': // 眼睛和長睫毛
      return `<path d="M-7.4 2 C-3.8 -3 3.8 -3 7.4 2 C3.8 6.6 -3.8 6.6 -7.4 2 Z" fill="${c}"/><circle cx="0" cy="2" r="2.3" fill="#00000066"/><path d="M-4.6 -0.8 L-6.2 -3.6 M-1.6 -1.8 L-2.2 -5.2 M1.6 -1.8 L2.2 -5.2 M4.6 -0.8 L6.2 -3.6" ${s} stroke-width="1.5"/>`;
    case 'b_skin': // 一罐乳霜（蓋子、罐子）旁邊一顆閃光（臉部保養）
      return `<rect x="-6.6" y="-3.2" width="13.2" height="3" rx="1" fill="${c}"/><path d="M-5.8 0.6 H5.8 V4.8 a2.4 2.4 0 0 1 -2.4 2.4 H-3.4 a2.4 2.4 0 0 1 -2.4 -2.4 Z" fill="${c}"/><path d="M-3 3.8 H3" stroke="#00000044" stroke-width="1.2" stroke-linecap="round"/><path d="M3.4 -8.6 L4 -6.9 L5.7 -6.3 L4 -5.7 L3.4 -4 L2.8 -5.7 L1.1 -6.3 L2.8 -6.9 Z" fill="${c}"/>`;
    case 'b_massage': // 疊起來的熱石，上面一片葉子（按摩、SPA）
      return `<ellipse cx="0" cy="5.2" rx="7.2" ry="2.2" fill="${c}"/><ellipse cx="0" cy="0.8" rx="5.4" ry="1.9" fill="${c}"/><ellipse cx="0" cy="-3" rx="3.8" ry="1.6" fill="${c}"/><path d="M0.2 -4.8 C0 -7 2 -8.4 4.2 -8.2 C4 -6.2 2.4 -4.9 0.2 -4.8 Z" fill="${c}"/>`;
    case 'b_tattoo': // 刺青機（斜斜的握把、針、後面的電線，針尖滴一滴墨）
      return `<g transform="rotate(40)"><rect x="-2.6" y="-6.6" width="5.2" height="8" rx="2" fill="${c}"/><path d="M-2.6 -3.6 H2.6 M-2.6 -1.6 H2.6" stroke="#00000044" stroke-width="0.9"/><path d="M-1.6 1.4 H1.6 L0.5 4.4 H-0.5 Z" fill="${c}"/><path d="M0 4.4 V5.8" ${s} stroke-width="1.1"/><path d="M0 -6.6 C0 -8.6 2.6 -8.4 2.4 -10" ${s} stroke-width="1.2"/></g><path d="M-3.4 4.8 C-4.4 6.2 -4.8 6.9 -4.8 7.5 a1.4 1.4 0 0 0 2.8 0 C-2 6.9 -2.4 6.2 -3.4 4.8 Z" fill="${c}"/>`;
    // ---- 選物雜貨的細類（2026-12-21 使用者說選物雜貨新增細類；「其他」畫購物袋）----
    case 'g_flower': // 一束花（三朵花、包裝紙、緞帶）
      return `<path d="M-3.8 0.6 H3.8 L1.3 7.6 H-1.3 Z" fill="${c}"/><path d="M-1.8 4.2 H1.8" stroke="#00000055" stroke-width="1.1" stroke-linecap="round"/><circle cx="-3.5" cy="-2.4" r="2.6" fill="${c}"/><circle cx="3.5" cy="-2.4" r="2.6" fill="${c}"/><circle cx="0" cy="-5" r="2.8" fill="${c}"/><circle cx="-3.5" cy="-2.4" r="0.9" fill="#00000055"/><circle cx="3.5" cy="-2.4" r="0.9" fill="#00000055"/><circle cx="0" cy="-5" r="1" fill="#00000055"/>`;
    case 'g_glasses': // 眼鏡（兩片鏡片、鼻樑、鏡腳）
      return `<circle cx="-3.9" cy="1.2" r="3.2" fill="${c}" fill-opacity="0.35" stroke="${c}" stroke-width="1.9"/><circle cx="3.9" cy="1.2" r="3.2" fill="${c}" fill-opacity="0.35" stroke="${c}" stroke-width="1.9"/><path d="M-1.3 0.2 q1.3 -1.3 2.6 0" ${s} stroke-width="1.5"/><path d="M-7 0.4 L-7.8 -3.4 M7 0.4 L7.8 -3.4" ${s} stroke-width="1.5"/>`;
    case 'g_stationery': // 鉛筆（斜斜的，筆尾的橡皮擦、削好的筆尖）
      return `<g transform="rotate(45)"><rect x="-2.4" y="-7.8" width="4.8" height="10.6" rx="0.6" fill="${c}"/><rect x="-2.4" y="-7.8" width="4.8" height="2.3" rx="0.6" fill="#00000044"/><path d="M-2.4 2.8 H2.4 L0 7.8 Z" fill="${c}"/><path d="M-0.9 5.9 L0 7.8 L0.9 5.9 Z" fill="#00000077"/><path d="M0 -4.6 V2.2" stroke="#00000033" stroke-width="0.9"/></g>`;
    case 'g_clothes': // 衣服（跟新增類型的衣服一樣）
      return glyphSvg('shirt', c);
    case 'g_living': // 花瓶（陶器、家居；一道線、波浪紋）
      return `<path d="M-2 -7.2 H2 V-5.6 C2 -4.4 5.6 -2.8 5.6 1.4 C5.6 4.9 3.4 7.2 0 7.2 C-3.4 7.2 -5.6 4.9 -5.6 1.4 C-5.6 -2.8 -2 -4.4 -2 -5.6 Z" fill="${c}"/><path d="M-4.6 0.6 H4.6" stroke="#00000044" stroke-width="1.1"/><path d="M-3.4 3.4 q1.7 -1.4 3.4 0 q1.7 1.4 3.4 0" stroke="#00000044" stroke-width="1" fill="none" stroke-linecap="round"/>`;
    case 'g_scent': // 香水瓶（噴頭、噴氣球、噴出來的小點）
      return `<rect x="-4.6" y="-1.4" width="9.6" height="8.8" rx="2.4" fill="${c}"/><rect x="-1.4" y="-4.2" width="3.2" height="3" rx="0.6" fill="${c}"/><path d="M1.8 -3.2 H4.2" ${s} stroke-width="1.2"/><circle cx="5.7" cy="-3.2" r="1.7" fill="${c}"/><circle cx="-3.4" cy="-4.4" r="0.75" fill="${c}"/><circle cx="-5.6" cy="-5.6" r="0.75" fill="${c}"/><circle cx="-4.6" cy="-7.4" r="0.65" fill="${c}"/><circle cx="-6.8" cy="-3.4" r="0.65" fill="${c}"/><path d="M-2.4 1.4 V4.6" stroke="#00000044" stroke-width="1.3" stroke-linecap="round"/>`;
    case 'g_toy': // 小熊（耳朵、口鼻）
      return `<circle cx="-4.6" cy="-4.4" r="2.6" fill="${c}"/><circle cx="4.6" cy="-4.4" r="2.6" fill="${c}"/><circle cx="-4.6" cy="-4.4" r="1.1" fill="#00000044"/><circle cx="4.6" cy="-4.4" r="1.1" fill="#00000044"/><circle cx="0" cy="1" r="6.3" fill="${c}"/><ellipse cx="0" cy="3.3" rx="2.7" ry="2.1" fill="#00000033"/><circle cx="-2.4" cy="-0.4" r="0.95" fill="#00000077"/><circle cx="2.4" cy="-0.4" r="0.95" fill="#00000077"/><ellipse cx="0" cy="2.5" rx="1" ry="0.75" fill="#00000077"/>`;
    case 'g_tech': // 老電視（天線、螢幕、兩顆旋鈕、腳；家電 3C）
      return `<rect x="-7" y="-3.4" width="14" height="10" rx="1.8" fill="${c}"/><rect x="-5.2" y="-1.6" width="8" height="6.4" rx="1" fill="#00000055"/><circle cx="4.8" cy="0" r="0.9" fill="#00000055"/><circle cx="4.8" cy="3" r="0.9" fill="#00000055"/><path d="M-2.6 -7.4 L0 -3.6 L2.6 -7.4" ${s} stroke-width="1.4"/><path d="M-4.4 6.6 V7.8 M4.4 6.6 V7.8" ${s} stroke-width="1.4"/>`;
    case 'g_food': // 禮物盒（伴手禮）
      return glyphSvg('gift', c);
    case 'g_craft': // 毛線球和兩根棒針（手作）
      return `<circle cx="-1" cy="1.6" r="5.8" fill="${c}"/><path d="M-6.2 0.2 C-3 -1.8 1 -2.2 4.6 -0.4 M-5.8 3.6 C-2 1.8 2 1.8 4.4 4 M-3.6 -3.4 C-1.2 0.2 -1.4 4.2 -3.2 6.8" stroke="#00000044" stroke-width="1" fill="none" stroke-linecap="round"/><path d="M1.6 -2.6 L7.2 -8 M-1.6 -3 L1.8 -8.4" ${s} stroke-width="1.3"/><path d="M4.4 5 C6 6.2 6.8 5.6 7.6 7.6" ${s} stroke-width="1.2"/>`;
    case 'g_sport': // 球（運動用品）
      return glyphSvg('ball', c);
    case 'other': // 小店面（遮雨棚加門）
      return `<path d="M-7 -2 L-5.5 -6.5 H5.5 L7 -2 Z" fill="${c}"/><rect x="-5.5" y="-1" width="11" height="7.5" fill="${c}"/><rect x="-1.6" y="1.8" width="3.2" height="4.7" fill="#00000055"/>`;
    // 新增類型可以選的圖示（CUSTOM_ICONS）
    case 'star':
      return `<path d="M0 -7 L1.94 -2.07 L7.23 -1.75 L3.14 1.62 L4.47 6.75 L0 3.9 L-4.47 6.75 L-3.14 1.62 L-7.23 -1.75 L-1.94 -2.07 Z" fill="${c}"/>`;
    case 'paw': // 腳印
      return `<ellipse cx="0" cy="3.2" rx="3.9" ry="3.2" fill="${c}"/><circle cx="-5.2" cy="-1.2" r="1.7" fill="${c}"/><circle cx="-2.1" cy="-4.9" r="1.8" fill="${c}"/><circle cx="2.1" cy="-4.9" r="1.8" fill="${c}"/><circle cx="5.2" cy="-1.2" r="1.7" fill="${c}"/>`;
    case 'leaf':
      return `<path d="M-6.5 6.5 C-6.5 -2 -1.5 -7 7 -7 C7 1.5 2 6.5 -6.5 6.5 Z" fill="${c}"/><path d="M-6.5 6.5 L3.5 -3.5" stroke="#00000055" stroke-width="1.2" stroke-linecap="round"/>`;
    case 'flower':
      return `${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(3.7 * Math.sin((a * Math.PI) / 180)).toFixed(2)}" cy="${(-3.7 * Math.cos((a * Math.PI) / 180)).toFixed(2)}" r="3" fill="${c}"/>`).join('')}<circle r="2" fill="#00000055"/>`;
    case 'sun':
      return `<circle r="3.8" fill="${c}"/>${[0, 45, 90, 135, 180, 225, 270, 315]
        .map((a) => {
          const s0 = Math.sin((a * Math.PI) / 180);
          const c0 = Math.cos((a * Math.PI) / 180);
          return `<path d="M${(5.4 * s0).toFixed(2)} ${(-5.4 * c0).toFixed(2)} L${(7.6 * s0).toFixed(2)} ${(-7.6 * c0).toFixed(2)}" ${s} stroke-width="1.6"/>`;
        })
        .join('')}`;
    case 'moon': // 彎月
      return `<path d="M-0.79 -6.96 A7 7 0 1 0 6.68 2.11 A5.9 5.9 0 0 1 -0.79 -6.96 Z" fill="${c}"/>`;
    case 'camera':
      return `<rect x="-7" y="-3.6" width="14" height="10" rx="1.6" fill="${c}"/><rect x="-3" y="-6" width="6" height="3" rx="0.8" fill="${c}"/><circle cx="0" cy="1.4" r="3.1" fill="#00000055"/><circle cx="0" cy="1.4" r="1.5" fill="${c}"/>`;
    case 'house':
      return `<path d="M-7.5 -0.5 L0 -7 L7.5 -0.5" ${s} stroke-width="1.9"/><path d="M-5.4 -1.6 L0 -6.2 L5.4 -1.6 V6.5 H-5.4 Z" fill="${c}"/><rect x="-1.5" y="1.8" width="3" height="4.7" fill="#00000055"/>`;
    case 'ball':
      return `<circle r="6.9" fill="${c}"/><path d="M-6.9 0 H6.9 M0 -6.9 C-3.6 -3 -3.6 3 0 6.9 M0 -6.9 C3.6 -3 3.6 3 0 6.9" stroke="#00000055" stroke-width="1.1" fill="none"/>`;
    case 'bell':
      return `<path d="M0 -7 C-4 -7 -5.2 -3.8 -5.2 -0.8 V2.4 L-6.8 4.6 H6.8 L5.2 2.4 V-0.8 C5.2 -3.8 4 -7 0 -7 Z" fill="${c}"/><circle cx="0" cy="6.2" r="1.6" fill="${c}"/>`;
    case 'tag':
      return `<path d="M-7 -1 V-6 a1 1 0 0 1 1 -1 H-1 L7 1 L1 7 Z" fill="${c}"/><circle cx="-4" cy="-4" r="1.3" fill="#00000066"/>`;
    case 'bike':
      return `<circle cx="-4.6" cy="3" r="3.3" ${s} stroke-width="1.5"/><circle cx="4.6" cy="3" r="3.3" ${s} stroke-width="1.5"/><path d="M-4.6 3 L-1.6 -2.6 H3.2 L4.6 3 M-1.6 -2.6 L0.4 3 L3.2 -2.6 M-2.8 -4.6 H-0.4 M2.6 -2.6 L2 -5 H4.2" ${s} stroke-width="1.4"/>`;
    // 2026-12-01 新增的（蛋糕、音符、愛心用上面內建的）
    case 'cookie': // 一塊圓餅乾，右上角咬了一口，上面幾顆巧克力豆
      return `<path d="M6.2 -3.4 A7 7 0 1 1 3.4 -6.2 A2.6 2.6 0 0 0 6.2 -3.4 Z" fill="${c}"/><circle cx="-2.6" cy="-2" r="1.2" fill="#00000055"/><circle cx="1.8" cy="1.2" r="1.2" fill="#00000055"/><circle cx="-2.2" cy="3.4" r="1" fill="#00000055"/><circle cx="3.6" cy="-1.4" r="0.9" fill="#00000055"/><circle cx="-4.6" cy="0.8" r="0.8" fill="#00000055"/>`;
    case 'c_sweet': // 甜品（餐廳細類）跟新增類型的豆花同一個圖
    case 'douhua': // 一碗豆花：碗口下一道弧線是滑滑的豆花面，上面三顆芋圓、粉圓，右邊斜插一支湯匙
      return `<path d="M-7.4 -0.6 H7.4 C7.4 4 4 6.4 0 6.4 C-4 6.4 -7.4 4 -7.4 -0.6 Z" fill="${c}"/><rect x="-2.6" y="6.6" width="5.2" height="1.3" rx="0.6" fill="${c}"/><path d="M-5.6 1.2 C-2.4 2.6 2.4 2.6 5.6 1.2" stroke="#00000044" stroke-width="1.1" fill="none" stroke-linecap="round"/><circle cx="-3.8" cy="-2.6" r="1.9" fill="${c}"/><circle cx="-0.2" cy="-3.2" r="2" fill="${c}"/><circle cx="-2" cy="-5.6" r="1.4" fill="${c}"/><path d="M2.6 -1.4 L6.6 -7.4" ${s} stroke-width="1.5"/><ellipse cx="2.2" cy="-1.2" rx="1.6" ry="1" transform="rotate(-56 2.2 -1.2)" fill="${c}"/>`;
    case 'foodsafe': // 食品安全：一碗飯（上面一球白飯），右下角一個小盾牌、裡面打勾；盾牌外一圈深色細縫跟碗分開
      return `<path d="M-6.4 -1.8 C-6 -5.6 -1 -6.8 1.6 -3.6 C2.4 -2.8 2.6 -2.2 2.6 -1.8 Z" fill="${c}"/><path d="M-7.8 -1 H3.8 C3.8 3.4 0.6 5.6 -2 5.6 C-4.6 5.6 -7.8 3.4 -7.8 -1 Z" fill="${c}"/><rect x="-4.4" y="5.8" width="4.8" height="1.3" rx="0.6" fill="${c}"/><path d="M4.4 -2.8 L8 -1.3 V2 C8 4.9 6.2 6.8 4.4 7.7 C2.6 6.8 0.8 4.9 0.8 2 V-1.3 Z" fill="${c}" stroke="#00000066" stroke-width="1.3" paint-order="stroke"/><path d="M2.6 2.1 L3.9 3.5 L6.2 0.6" stroke="#00000088" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'rat': // 老鼠（側面朝左、可愛的）：圓圓的身體、一隻大圓耳朵、小眼睛、鼻頭，尾巴往上捲，兩隻小腳
      return `<path d="M6.2 3.4 C8.8 3.2 8.8 -0.8 6.6 -1.4" ${s} stroke-width="1.3"/><path d="M-7.6 1.8 C-6.6 -1.6 -3.4 -3.4 0.4 -3.4 C4.4 -3.4 6.8 -0.6 6.8 2.4 C6.8 4.4 5.6 5.4 3.8 5.4 H-3.2 C-5.4 5.4 -7.6 3.8 -7.6 1.8 Z" fill="${c}"/><circle cx="-2.2" cy="-3.8" r="2.6" fill="${c}"/><circle cx="-2.2" cy="-3.8" r="1.3" fill="#00000033"/><circle cx="-4.6" cy="0.3" r="0.8" fill="#00000099"/><circle cx="-7.5" cy="1.8" r="0.7" fill="#00000088"/><rect x="-3" y="5" width="2.2" height="1.8" rx="0.9" fill="${c}"/><rect x="2" y="5" width="2.2" height="1.8" rx="0.9" fill="${c}"/>`;
    case 'magnet': // 磁鐵：開口朝上的 U 形，兩端各一道深色橫紋，開口上面吸著一顆星星（公民雷達的「統戰」用）
      return `<path d="M-6.6 -1.6 V0.9 A6.6 6.6 0 0 0 6.6 0.9 V-1.6 H2.7 V0.9 A2.7 2.7 0 0 1 -2.7 0.9 V-1.6 Z" fill="${c}"/><path d="M-6.6 0.7 H-2.7 M2.7 0.7 H6.6" stroke="#00000066" stroke-width="1.2"/><path d="M0.00 -8.30 L0.87 -6.20 L3.14 -6.02 L1.41 -4.54 L1.94 -2.33 L0.00 -3.52 L-1.94 -2.33 L-1.41 -4.54 L-3.14 -6.02 L-0.87 -6.20 Z" fill="${c}"/>`;
    case 'shavedice': // 一碗剉冰（跟餐廳細類「冰品」同一個圖）
      return glyphSvg('c_ice', c);
    case 'bread': // 一條麵包，上面三道割紋
      return `<path d="M-7.5 3.4 C-7.5 -3.4 -3.6 -6 0 -6 C3.6 -6 7.5 -3.4 7.5 3.4 Q7.5 5.6 5.4 5.6 H-5.4 Q-7.5 5.6 -7.5 3.4 Z" fill="${c}"/><path d="M-4.6 0.4 L-2.6 -3 M-1 1 L1 -2.6 M2.6 1.4 L4.4 -1.6" stroke="#00000055" stroke-width="1.3" stroke-linecap="round"/>`;
    case 'icecream': // 甜筒：一球冰淇淋（下緣滴下來的波浪）、餅乾筒
      return `<path d="M-4.6 -1.6 A4.6 4.6 0 0 1 4.6 -1.6 Q3.5 -0.2 2.3 -1.2 Q1.2 0 0 -1.2 Q-1.2 0 -2.3 -1.2 Q-3.5 -0.2 -4.6 -1.6 Z" fill="${c}"/><path d="M-3.8 0.6 L0 7.6 L3.8 0.6 Z" fill="${c}"/><path d="M-2.6 2 L2.9 1.5 M-1.6 4 L2 3.6" stroke="#00000055" stroke-width="1"/>`;
    case 'plant': // 盆栽：兩片葉子、花盆
      return `<path d="M-0.4 0 C-5.6 0 -7 -3.6 -6.6 -5.6 C-2.8 -5.8 -0.6 -3.6 -0.4 0 Z" fill="${c}"/><path d="M0.4 0 C0.4 -4.6 3 -7.4 6.8 -7.2 C7 -3.2 4.6 0 0.4 0 Z" fill="${c}"/><path d="M-5.4 1.2 H5.4 V3 H-5.4 Z M-4.4 3.6 H4.4 L3.4 7.4 H-3.4 Z" fill="${c}"/>`;
    case 'shirt': // T 恤
      return `<path d="M-2.6 -6.6 C-1.8 -4.9 1.8 -4.9 2.6 -6.6 L7.4 -3.8 L5.6 -0.2 L4 -1 V6.8 H-4 V-1 L-5.6 -0.2 L-7.4 -3.8 Z" fill="${c}"/>`;
    case 'sofa': // 沙發：椅背、坐墊、兩邊扶手
      return `<rect x="-5.2" y="-5.6" width="10.4" height="5" rx="1.4" fill="${c}"/><rect x="-4.6" y="0.2" width="9.2" height="3.8" rx="0.8" fill="${c}"/><rect x="-8" y="-2.2" width="2.6" height="7.2" rx="1.2" fill="${c}"/><rect x="5.4" y="-2.2" width="2.6" height="7.2" rx="1.2" fill="${c}"/><path d="M-6.7 5 V7.2 M6.7 5 V7.2" ${s} stroke-width="1.4"/>`;
    case 'briefcase': // 公事包
      return `<path d="M-2.6 -3.4 V-5.4 a1 1 0 0 1 1 -1 H1.6 a1 1 0 0 1 1 1 V-3.4" ${s} stroke-width="1.5"/><rect x="-7.2" y="-3.4" width="14.4" height="10" rx="1.6" fill="${c}"/><path d="M-7.2 0.8 H7.2" stroke="#00000055" stroke-width="1.1"/><rect x="-1.3" y="-0.3" width="2.6" height="2.2" rx="0.5" fill="#00000066"/>`;
    case 'cap': // 學士帽
      return `<path d="M0 -6.4 L8 -2.6 L0 1.2 L-8 -2.6 Z" fill="${c}"/><path d="M-4.6 0 L0 2.1 L4.6 0 V3.8 C4.6 5.8 -4.6 5.8 -4.6 3.8 Z" fill="${c}"/><path d="M6.2 -1.8 V3.4" ${s} stroke-width="1.1"/><rect x="5.3" y="3.2" width="1.8" height="2.6" rx="0.6" fill="${c}"/>`;
    case 'stage': // 舞台：上面的布簾、兩邊拉開的布幕、地板
      return `<rect x="-7.5" y="-7" width="15" height="2.6" rx="0.6" fill="${c}"/><path d="M-7.5 -3.8 H-2.6 C-2.6 0 -4.2 2.6 -4.2 5 H-7.5 Z M7.5 -3.8 H2.6 C2.6 0 4.2 2.6 4.2 5 H7.5 Z" fill="${c}"/><rect x="-7.5" y="5.6" width="15" height="1.8" rx="0.5" fill="${c}"/><path d="M0 -2.6 L0.7 -0.9 L2.4 -0.7 L1.1 0.5 L1.5 2.2 L0 1.3 L-1.5 2.2 L-1.1 0.5 L-2.4 -0.7 L-0.7 -0.9 Z" fill="${c}"/>`;
    case 'crystal': // 水晶球（占卜）：球、底座、裡面一顆閃光
      return `<circle cx="0" cy="-1.6" r="5.5" fill="${c}"/><path d="M-5 7.4 L-3.6 4.8 H3.6 L5 7.4 Z" fill="${c}"/><path d="M-1.8 -5.6 L-1.2 -4 L0.4 -3.4 L-1.2 -2.8 L-1.8 -1.2 L-2.4 -2.8 L-4 -3.4 L-2.4 -4 Z" fill="#00000055"/>`;
    case 'people': // 兩個人
      return `<circle cx="-3.8" cy="-3.6" r="2.5" fill="${c}"/><circle cx="3.8" cy="-3.6" r="2.5" fill="${c}"/><path d="M-7.3 6.4 V4 C-7.3 1.6 -5.8 0 -3.8 0 C-1.8 0 -0.4 1.6 -0.4 4 V6.4 Z M0.4 6.4 V4 C0.4 1.6 1.8 0 3.8 0 C5.8 0 7.3 1.6 7.3 4 V6.4 Z" fill="${c}"/>`;
    default: {
      // 新增的類型：畫選的圖示
      const t = customs.get(key);
      return t ? glyphSvg(t.icon, c) : '';
    }
  }
}

/**
 * 類型按鈕上的小圖示：跟地圖、雷達一樣的圓點加白色圖示（店家照類型的顏色）；
 * sub 是細類（2026-12-03）：圖示畫細類的、顏色照類型，細類沒有自己的圖示（其他）畫類型的
 */
export const topicChipSvg = (key: string, sub?: string | null): string =>
  `<svg class="type-ic" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="11.5" fill="${typeColor(key) ?? 'var(--blip-activity)'}"/>${glyphSvg(subGlyph(sub) ?? key, '#ffffff')}</svg>`;
