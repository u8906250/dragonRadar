/**
 * 模組：同一套雷達、地圖、清單、回報，換不同主題的資料（跟伺服器的 worker/src/modules.ts 對應）。
 * 洋流有自己的官方航線、車掃、漂流瓶、地標、搜尋關鍵字；其他模組只有大家回報的貼文。
 */
import { BEAUTY_SUBS, BOOK_TYPES, CUISINE_SUBS, FOOD_RESTAURANT_EXCLUDES, FOOD_SHOP_TYPES, ISSUE_TYPES, PET_TYPES, SHOP_SUBS, SIGHT_TYPES, STORE_TYPES, type SubType } from './topic-icons';

export type ModuleId = 'current' | 'dog' | 'badminton' | 'food' | 'work' | 'taipai' | 'books' | 'sights' | 'party';

export interface ModuleDef {
  id: ModuleId;
  /** 完整名稱，也是頁面標題（活動雷達換成洋流以外的主題時用主題的名稱） */
  name: string;
  /** 標題列上的短名稱 */
  short: string;
  /** 切換選單上的說明 */
  tagline: string;
  emoji: string;
  /** 切換選單上的小圖（SVG），沒有就用 emoji */
  icon?: string;
  /** 洋流才有：官方航線、車掃、漂流瓶、地標、搜尋關鍵字、開始時推播 */
  current: boolean;
  /** 清單上一個項目的量詞 */
  unit: string;
  /**
   * 政黨雷達：雷達塗各區的選舉結果（election.ts），清單列各縣市。2026-12-06 起管理者可以回報某個地點的市政問題（issues），
   * 標在塗色上面、清單最上面一段
   */
  election?: boolean;
  /**
   * 政黨雷達的市政問題（2026-12-06 使用者說政黨雷達做成回報、只開放管理員）：店家那套（storeTypes 是問題類型），
   * 沒有營業時間（不寫營業中、休息中，照常顯示），只有管理者看得到回報按鈕（v1.967 拿掉，2026-12-11 使用者說加回來）
   */
  issues?: boolean;
  /** 收店家的雷達（台派雷達、書店雷達、景點雷達）才有：店家類型，補充資料的類型選單、類型按鈕照這個 */
  storeTypes?: Array<{ key: string; label: string }>;
  /**
   * 景點雷達（2026-12-02）：店家那套的說法換成景點的（「開放中」「開放時間」「個」），沒寫開放時間的照常顯示、不變淡（使用者選的），
   * 卡片放回報貼文的第一張圖
   */
  sights?: boolean;
  /**
   * 美食品味手動新增的店家（2026-11-30）：店家類型。這個雷達本身不是店家雷達（出攤、推薦、揪團照舊），
   * 只有手動新增的那幾家是店家，類型按鈕、回報問題的類型照這個。
   * 寵物友善（2026-12-03）也一樣：店家、活動、照顧寵物、走失協尋混在一起，只有店家照這個類型
   */
  shopTypes?: Array<{ key: string; label: string }>;
  /**
   * 有細類的店家類型（2026-12-03 使用者說餐廳、美容分細類）：類型 key → 細類（topic-icons.ts）；
   * 跟伺服器 worker/src/subtypes.ts 的 subTypesOf 一樣（台派的餐廳、美容，寵物友善的餐廳，美食雷達的餐廳）
   */
  subTypes?: Record<string, SubType[]>;
  /** 可以「手動新增店家」（不用貼文直接填）：只有美食雷達（2026-12-03 寵物友善也有 shopTypes，但不開放手動新增） */
  manualShops?: boolean;
  /** 手動新增店家的關鍵字建議（2026-11-30 使用者說 hashtag 手動加入，例如甜點、輕食、早午餐，其他我想的），分組列出 */
  shopTagGroups?: Array<{ title: string; tags: string[] }>;
  /** 店家的關鍵字建議（補充資料、回報問題的關鍵字；跟 worker extract.ts MODULE_TAGS 一樣）；沒有的用洋流的常見詞 */
  tagSuggest?: string[];
  emptyText: string;
  searchPlaceholder: string;
  /** 回報面板的說明 */
  reportIntro: string;
  reportTips: string[];
  /** 判讀結果：不是這個模組要的貼文 */
  notEventText: string;
  noPlaceText: string;
  /** 「說明」按鈕打開的頁面 */
  helpPage: string;
}

/** 紅貴賓（寵物友善（原狗狗陪伴）的小圖，v1.752 使用者說換紅貴賓）：捲捲的頭頂、垂下來的捲毛耳朵、淺一點的嘴巴，emoji 的貴賓狗是灰白的 */
export const RED_POODLE = '<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><g fill="#b4532b"><circle cx="9" cy="17" r="5"/><circle cx="7.6" cy="23" r="5"/><circle cx="8.6" cy="29" r="4.6"/><circle cx="31" cy="17" r="5"/><circle cx="32.4" cy="23" r="5"/><circle cx="31.4" cy="29" r="4.6"/></g><g fill="#c8693a"><circle cx="13.5" cy="10" r="5.6"/><circle cx="20" cy="7" r="6.4"/><circle cx="26.5" cy="10" r="5.6"/><ellipse cx="20" cy="20" rx="10" ry="10.4"/></g><g fill="none" stroke="#8f3d1d" stroke-width="1.1" stroke-linecap="round"><path d="M6 21 q2 -2 4 0 M6.5 27 q2 -2 4 0 M29.5 21 q2 -2 4 0 M29.5 27 q2 -2 4 0 M16.5 6 q2 -2 4 0 M21 9 q2 -2 4 0 M11 11 q2 -2 4 0"/></g><ellipse cx="20" cy="25.6" rx="5.6" ry="4.6" fill="#e0925c"/><circle cx="15.6" cy="19.2" r="2" fill="#2b1810"/><circle cx="24.4" cy="19.2" r="2" fill="#2b1810"/><circle cx="16.2" cy="18.5" r="0.7" fill="#fff"/><circle cx="25" cy="18.5" r="0.7" fill="#fff"/><ellipse cx="20" cy="23.6" rx="2.1" ry="1.5" fill="#2b1810"/><path d="M20 25 v1.6 M17.6 27 q2.4 1.8 4.8 0" fill="none" stroke="#2b1810" stroke-width="1" stroke-linecap="round"/><path d="M19 27.9 q1 2.6 2 0 z" fill="#ef8a8a"/></svg>';

/** 台灣本島（台派雷達的小圖）：Natural Earth 的海岸線簡化，綠色、中間一顆小愛心 */
const TAIWAN_HEART = '<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><path d="M27.6 7.2 L26.7 8.8 L26.8 10.1 L27.4 10.5 L26.5 12.1 L26.4 13.2 L25 15.4 L25.2 16 L23.2 24.2 L21.3 27.7 L20 28.9 L19.3 30.1 L18.7 31.8 L18.3 36 L17.7 35.5 L17.3 35.7 L16.4 32.3 L13.5 29.6 L13.2 29 L12.3 25.8 L11.5 25.2 L11.9 24.7 L11.6 24.1 L12.4 22.6 L12.1 20.7 L12.7 18.3 L17.1 10.5 L18.2 9.9 L20.2 6.2 L23 5.2 L23.5 4.4 L24.8 4 L25.8 5.2 L27.6 5.7 L27.7 6.5 L28.5 6.7 Z" fill="#3f9b5f" stroke="#256b3e" stroke-width="1.2" stroke-linejoin="round"/><path d="M18.6 23.6 c-2.5 -1.7 -3.8 -3 -3.8 -4.6 a1.9 1.9 0 0 1 3.8 -0.6 a1.9 1.9 0 0 1 3.8 0.6 c0 1.6 -1.3 2.9 -3.8 4.6 z" fill="#fff"/></svg>';

/** 書架上的書（書店雷達的小圖）：三本站著、一本斜靠，暖色木頭書架 */
const BOOK_SHELF = '<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><rect x="6" y="10" width="7" height="24" rx="1.2" fill="#c8693a"/><rect x="13.5" y="6" width="6.5" height="28" rx="1.2" fill="#3f9b5f"/><rect x="20.5" y="11.5" width="6" height="22.5" rx="1.2" fill="#4a7bd0"/><rect x="27.5" y="11" width="5.6" height="23" rx="1.2" fill="#e0a530" transform="rotate(12 27.5 34)"/><path d="M6 14.5 h7 M6 29.5 h7 M13.5 10.5 h6.5 M13.5 29.5 h6.5 M20.5 15.5 h6 M20.5 30 h6" stroke="#ffffffa0" stroke-width="1.4"/><path d="M16.75 22.6 c-1.7 -1.1 -2.5 -2 -2.5 -3 a1.25 1.25 0 0 1 2.5 -0.4 a1.25 1.25 0 0 1 2.5 0.4 c0 1 -0.8 1.9 -2.5 3 z" fill="#fff"/><rect x="3.5" y="34" width="33" height="2.6" rx="1.1" fill="#8a5a3c"/></svg>';

/** 投票箱（政黨雷達的小圖）：選票上蓋了紅色的圈選章，正要投進票箱 */
const BALLOT_BOX = '<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><rect x="13" y="3.5" width="14" height="17" rx="1.4" fill="#fff" stroke="#8a93a6" stroke-width="1.2" transform="rotate(-8 20 12)"/><circle cx="20.4" cy="11" r="4.2" fill="none" stroke="#d6312b" stroke-width="1.6"/><path d="M20.4 7.9 v6.2 M20.4 10.6 l2.4 1.4" stroke="#d6312b" stroke-width="1.5" stroke-linecap="round"/><rect x="5" y="17" width="30" height="18.5" rx="2.4" fill="#4a6fa5"/><rect x="5" y="17" width="30" height="4.6" rx="2" fill="#3b5d8f"/><rect x="12" y="18.4" width="16" height="1.8" rx="0.9" fill="#1f3354"/><path d="M14.5 27.5 c-1.7 -1.1 -2.5 -2 -2.5 -3 a1.25 1.25 0 0 1 2.5 -0.4 a1.25 1.25 0 0 1 2.5 0.4 c0 1 -0.8 1.9 -2.5 3 z" fill="#fff" transform="translate(5.5 1.5)"/></svg>';

/** 洋流的回報說明（改版後只判斷活動）；index.html 的 #report-intro 也是這段 */
const REPORT_INTRO = '看到活動的 Threads 貼文、YouTube 社群貼文，或 ACCUPASS 活動通、OPENTIX、Peatix、Luma、KKTIX 的活動頁？貼上連結，雷達會判斷是什麼活動（遊行、講座、市集、表演…），讀出活動內容、地點、開始時間，三個都讀到才會標到雷達上給大家看；沒寫幾點開始的從發文的時間算，結束時間可以不寫。';

export const MODULES: ModuleDef[] = [
  {
    id: 'current',
    name: '活動雷達',
    short: '活動雷達',
    tagline: '附近可以參加的活動',
    emoji: '🌊',
    current: true,
    unit: '個',
    emptyText: '',
    searchPlaceholder: '搜尋標題、地點、物品、週六…',
    reportIntro: REPORT_INTRO,
    reportTips: [],
    notEventText: '這則看起來不是可以到場參加的活動。貼文要寫出做什麼、在哪裡、哪天幾點開始，雷達才會收。',
    noPlaceText: '看得出是活動，但貼文寫的地點在地圖上查不到，所以還沒放上雷達。知道在哪裡的話，可以在下面補上完整地址或店名，或在雷達上標出位置。',
    helpPage: 'help.html',
  },
];

MODULES.push({
  id: 'taipai',
  name: '台派雷達',
  short: '台派雷達',
  tagline: '附近的台派店家：吃的、喝的、書店、選物…',
  emoji: '🏪',
  icon: TAIWAN_HEART,
  current: false,
  unit: '家',
  storeTypes: STORE_TYPES,
  // 2026-12-03 使用者說餐廳、美容分細類（以前在咖啡的冰品、早午餐改成餐廳的細類）；2026-12-21 選物雜貨也分（花藝、眼鏡鐘錶、文具…）
  subTypes: { eat: CUISINE_SUBS, beauty: BEAUTY_SUBS, shop: SHOP_SUBS },
  tagSuggest: ['咖啡', '甜點', '早午餐', '素食', '書店', '酒吧', '選物', '寵物友善', '市民之夜'],
  emptyText: '附近還沒有台派店家',
  searchPlaceholder: '搜尋店名、地點、咖啡、週一…',
  reportIntro: '看到介紹台派店家的 Threads 貼文（店家自己表態，或網友推薦、整理的台派店家）？貼上連結，雷達會讀出每一家店的名稱、地點、營業時間和類型，標到雷達上。',
  reportTips: [
    '貼文要寫出這家店是台派（例如「台派店家」「挺台灣」），店家自己帳號的簡介寫了也算，店家在店裡發飄帶也算；看不出是台派的，可以在「補充資料」說明，或送給管理者判斷。抵制、黑名單不收。',
    '一則貼文可以有好幾家店（最多 10 家）。營業時間照貼文寫的，貼文沒寫會看店家帳號的簡介，雷達會標現在有沒有開；都沒寫也收。',
    '也可以直接貼店家的 Threads 個人頁（https://www.threads.com/@帳號）：只讀得到帳號的名稱和簡介（讀不到個人頁上的貼文），簡介要寫出台派才算；看不出是台派的一樣可以送給管理者判斷，簡介沒寫地址的請在「補充資料」補上。同一個帳號只算一家。',
    '確認前可以按「補充資料」直接改店名、地點、營業時間、類型，位置不對可以在雷達上標。確認後先送給管理者審核，通過才放上雷達；放上雷達後一年內都會顯示，原貼文刪除會自動下架。',
  ],
  notEventText: '這則看起來不是在介紹實體店家（抵制、黑名單、網拍外送、活動和市集不收）。貼文要寫出店名或地點；判斷錯了可以按「補充資料」說明。',
  noPlaceText: '看得出是台派店家，但貼文沒寫地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地址或在雷達上標出位置。',
  helpPage: 'help-taipai.html',
});

MODULES.push({
  id: 'dog',
  // 2026-12-03 使用者說狗狗陪伴改成寵物友善：收寵物友善店家（和寵物服務）、寵物活動、照顧寵物、走失協尋與送養；代碼照舊是 dog，圖示照舊紅貴賓
  name: '寵物友善',
  short: '寵物友善',
  tagline: '附近的寵物友善店家、寵物活動、照顧寵物，和走失協尋、送養',
  emoji: '🐶',
  icon: RED_POODLE,
  current: false,
  unit: '個',
  shopTypes: PET_TYPES,
  // 2026-12-03 使用者說餐廳分細類：寵物友善的餐廳跟台派一樣分料理
  subTypes: { eat: CUISINE_SUBS },
  tagSuggest: ['寵物友善', '遛狗', '寄宿', '到府', '走失', '協尋', '送養', '認養', '市集', '義診', '戶外', '免費'],
  emptyText: '附近還沒有寵物友善的資料',
  searchPlaceholder: '搜尋店名、地點、走失、送養、週六…',
  reportIntro: '看到寵物友善店家、寵物活動、徵人照顧寵物，或走失協尋、撿到、送養的 Threads 貼文？貼上連結，雷達會判讀是哪一種，讀出名稱、地點、時間，標到雷達上。⚠️ 照顧寵物、走失協尋常有詐騙，雷達會提醒要注意的地方，但不保證是真的。',
  reportTips: [
    '收四種：寵物友善店家和寵物服務（餐廳、咖啡、住宿、商店、戶外場地要寫出歡迎寵物；寵物醫院、寵物美容、寵物旅館、寵物用品店都算，店家自己的廣告也收）、寵物活動（寵物市集、聚會、講座、義診、送養會…）、照顧寵物（徵人照顧、可以幫忙照顧）、走失協尋、撿到和送養。買賣動物不收。',
    '店家：一則貼文可以有好幾家，營業時間照貼文寫的，雷達會標現在有沒有開；放上雷達後一年內都會顯示，原貼文刪除會自動下架。',
    '寵物活動只收單次的，要寫哪天幾點、在哪裡。照顧寵物要寫哪天照顧，最多連續 7 天；沒寫日期的、長期的不收。',
    '走失協尋、撿到、送養：為了保護隱私，雷達只標到「區」（例如「臺北市大安區」），不標門牌、巷弄。走失、撿到顯示 14 天，送養顯示 30 天；原貼文改成「已找到」「已送養」或刪除會自動下架，已經找到、送養的不收。',
    '確認前可以按「補充資料」直接改名稱、地點、營業時間、日期，位置不對可以在雷達上標（走失協尋、撿到、送養只能改到哪一區）。',
    '也可以直接貼店家的 Threads 個人頁（https://www.threads.com/@帳號）：照帳號的名稱和簡介判斷是不是寵物友善店家或寵物服務（讀不到個人頁上的貼文；餐廳、咖啡這些一樣要寫出歡迎寵物），簡介沒寫地址的請在「補充資料」補上。同一個帳號只算一家。',
  ],
  notEventText: '這則看起來不是寵物友善店家、寵物活動、照顧寵物，也不是走失協尋、撿到或送養的貼文（買賣動物不收）。要寫出在哪裡、做什麼，雷達才會收；判斷錯了可以按「補充資料」說明。',
  noPlaceText: '看得出是寵物友善的資料，但貼文沒寫地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地點（走失協尋、撿到、送養寫到哪一區就好）。',
  helpPage: 'help-dog.html',
});

MODULES.push({
  id: 'books',
  name: '書店雷達',
  short: '書店雷達',
  tagline: '附近的獨立書店、二手書店',
  emoji: '📚',
  icon: BOOK_SHELF,
  current: false,
  unit: '家',
  storeTypes: BOOK_TYPES,
  tagSuggest: ['二手書', '繪本', '女性主義', '性別', '同志', '詩集', '漫畫', '咖啡', '講座', '寵物友善'],
  emptyText: '附近還沒有書店',
  searchPlaceholder: '搜尋店名、地點、繪本、週一…',
  reportIntro: '看到介紹獨立書店、二手書店的 Threads 貼文（書店自己介紹，或網友推薦、整理的書店）？貼上連結，雷達會讀出每一家書店的名稱、地點、營業時間和類型，標到雷達上。',
  reportTips: [
    '收獨立書店和二手書店（社區書店、主題書店、書店兼咖啡都算）；連鎖書店、出版社、網路書店不收。主要在宣傳講座、讀書會的貼文請到活動雷達回報。',
    '一則貼文可以有好幾家（最多 10 家）。營業時間照貼文寫的，貼文沒寫會看書店帳號的簡介，雷達會標現在有沒有開；都沒寫也收。',
    '也可以直接貼書店的 Threads 個人頁（https://www.threads.com/@帳號）：只讀得到帳號的名稱和簡介（讀不到個人頁上的貼文），簡介沒寫地址的請在「補充資料」補上。同一個帳號只算一家。',
    '確認前可以按「補充資料」直接改店名、地點、營業時間、類型，位置不對可以在雷達上標。放上雷達後一年內都會顯示，原貼文刪除會自動下架。',
  ],
  notEventText: '這則看起來不是在介紹獨立書店或二手書店（連鎖書店、出版社、網路書店、書店的活動公告不收）。貼文要寫出店名或地點；判斷錯了可以按「補充資料」說明。',
  noPlaceText: '看得出是書店，但貼文沒寫地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地址或在雷達上標出位置。',
  helpPage: 'help-books.html',
});

MODULES.push({
  id: 'food',
  // v1.929 使用者說「美食品味」改成「美食雷達」（只改網頁顯示，判讀說明照舊）
  name: '美食雷達',
  short: '美食雷達',
  tagline: '附近的餐車、市集攤位，網友推薦的店，揪團吃飯',
  emoji: '🍜',
  current: false,
  unit: '個',
  emptyText: '附近還沒有美食雷達的資料',
  searchPlaceholder: '搜尋店名、吃什麼、地點、週六…',
  reportIntro: '看到餐車、市集攤位出攤，網友推薦的店，或揪團吃飯的 Threads 貼文？貼上連結，雷達會判讀地點、時間、吃什麼、價位，標到雷達上。',
  reportTips: [
    '收三種：出攤（餐車、市集攤位公告哪天幾點在哪裡）、推薦（網友推薦某家店）、揪團（揪人一起吃飯）。店家自己的優惠、限量、新開幕廣告不收。',
    '只收單次的：出攤要寫出哪天幾點、在哪裡；「每週六都在 xx 市集」這種每週固定擺攤、網友推薦的店（長期都在）不收。',
    '揪團要寫出約的時間，顯示到那時；沒寫時間的不收。原貼文刪除或改成「今天不出攤」「揪滿了」會自動下架。',
    '沒有貼文也可以按「手動新增店家」：填類型、店名、地點、營業時間、關鍵字和 Instagram／Facebook／Threads 連結（店名、地點一定要填），直接放上雷達、一直顯示，照營業時間標營業中、休息中。',
    '也可以直接貼店家的 Threads 個人頁（https://www.threads.com/@帳號）：照帳號的名稱和簡介判斷是不是吃的店家，是的話跟手動新增的一樣放上雷達；簡介沒寫地址的請在「補充資料」補上。同一個帳號只算一家。',
  ],
  notEventText: '這則看起來不是出攤、推薦或揪團吃飯的貼文。要寫出店名、攤位或地點，雷達才會收。',
  noPlaceText: '看得出是吃的，但貼文沒寫店名、地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地點。',
  shopTypes: FOOD_SHOP_TYPES,
  // 2026-12-03 使用者說餐廳分細類：美食雷達本來就有早午餐、甜點、小吃這幾個類型，餐廳的料理不列早午餐、冰品、台式小吃
  subTypes: { restaurant: CUISINE_SUBS.filter((s) => !FOOD_RESTAURANT_EXCLUDES.includes(s.key)) },
  manualShops: true,
  shopTagGroups: [
    { title: '吃什麼', tags: ['甜點', '輕食', '早午餐', '早餐', '下午茶', '宵夜', '咖啡', '手搖飲', '麵包', '蛋糕', '冰品', '豆花', '小吃', '便當', '麵食', '牛肉麵', '火鍋', '燒肉', '拉麵', '丼飯', '壽司', '炸物', '滷味', '熱炒', '調酒', '精釀啤酒'] },
    { title: '料理', tags: ['台菜', '日式', '韓式', '泰式', '越式', '港式', '美式', '義式', '川菜'] },
    { title: '飲食需求', tags: ['素食', '純素', '無麩質', '低醣', '健康餐'] },
    { title: '店的特色', tags: ['寵物友善', '親子友善', '不限時', '有插座', '可包場', '外帶', '平價', '老店', '排隊名店', '深夜營業', '一人用餐', '適合聚餐', '景觀'] },
  ],
  helpPage: 'help-food.html',
});

/** 山和太陽（景點雷達的小圖）：兩座山（山頂有雪）、太陽，山腳一條河 */
const MOUNTAIN_SUN =
  '<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><circle cx="29" cy="11" r="5" fill="#f2b632"/><path d="M3 33 L15 12.5 L22 24 L27 16.5 L37 33 Z" fill="#3f9b5f"/><path d="M15 12.5 L18.6 18.6 L16 17.8 L14 19.8 L11.8 18.2 Z" fill="#fff"/><path d="M27 16.5 L29.8 21 L27.6 20.3 L26 21.6 L24.6 20.6 Z" fill="#fff"/><rect x="3" y="33" width="34" height="3" rx="1.2" fill="#4a7bd0"/></svg>';

MODULES.push({
  id: 'sights',
  name: '景點雷達',
  short: '景點雷達',
  tagline: '附近值得走走的景點：自然風景、古蹟、廟宇、展館、公園、老街夜市，和大家分享的景點規劃',
  emoji: '⛰️',
  icon: MOUNTAIN_SUN,
  current: false,
  unit: '個',
  storeTypes: SIGHT_TYPES,
  sights: true,
  tagSuggest: ['步道', '海景', '夕陽', '賞花', '親子', '免費', '寵物友善', '古蹟', '老街', '夜景', '登山', '拍照'],
  emptyText: '附近還沒有景點',
  searchPlaceholder: '搜尋景點、地點、步道、週六…',
  reportIntro: '看到介紹景點的 Threads 貼文（自然風景、步道、古蹟、廟宇、博物館、公園、老街夜市…，景點自己介紹或網友的遊記、推薦都可以）？貼上連結，雷達會讀出每個景點的名稱、地點、開放時間和類型，標到雷達上；貼文有附圖的話，第一張當景點的照片。照順序走好幾站的行程、散步路線也可以分享，會變成一個景點規劃。',
  reportTips: [
    '收值得去走走的地方：自然風景、步道、溫泉、古蹟、廟宇、博物館美術館、公園、老街夜市、休閒農場和觀光工廠、車站鐵道。餐廳、咖啡、店家請到美食雷達、台派雷達；活動請到活動雷達；住宿不收。',
    '一則貼文可以有好幾個景點（最多 10 個），遊記、一日遊、推薦清單都可以。開放時間照貼文寫的，雷達會標現在有沒有開；沒寫開放時間的也收，照常顯示。',
    '景點規劃：貼文照順序寫了好幾站（第一站、第二站，或行程、一日遊、散步路線），雷達會讀成一個規劃，每一站照順序編號、用虛線連起來；規劃裡的咖啡、餐廳也算一站。同一個帳號之後的後續貼文，點開規劃的一站按「＋後續貼文」加進去。',
    '確認前可以按「補充資料」直接改名稱、地點、開放時間、類型，位置不對可以在雷達上標。放上雷達後一年內都會顯示，原貼文刪除會自動下架，照片也一起刪。',
  ],
  notEventText: '這則看起來不是在介紹景點（餐廳、咖啡、店家請到美食雷達、台派雷達；活動請到活動雷達；住宿不收）。貼文要寫出景點名稱或地點；判斷錯了可以按「補充資料」說明。',
  noPlaceText: '看得出是景點，但貼文沒寫地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地址或在雷達上標出位置。',
  helpPage: 'help-sights.html',
});

MODULES.push({
  id: 'work',
  // v1.929 使用者說「找工作」改成「工作雷達」（只改網頁顯示，判讀說明照舊）
  name: '工作雷達',
  short: '工作雷達',
  tagline: '附近的短期、兼職、工讀，和想找這類工作的人（請注意安全）',
  emoji: '🐝',
  current: false,
  unit: '個刊登',
  emptyText: '附近還沒有找工作的刊登',
  searchPlaceholder: '搜尋地點、工作內容、時薪、週六…',
  reportIntro: '看到徵短期、兼職、工讀，或有人想找這類工作的 Threads 貼文？貼上連結，雷達會判讀工作內容、地點、期間、時段、薪資、怎麼應徵，標到雷達上。⚠️ 網路上常有假職缺，雷達會標出可疑的地方，但不保證是真的。',
  reportTips: [
    '收兩種：徵人（選舉、活動、展場、店家的工讀、兼職、臨時工）、求職（個人想找短期、兼職、工讀）。正職、人力銀行或派遣的職缺廣告、沒有薪水的志工招募不收。',
    '貼文要寫出地點，最好有門牌或區；只寫到區或城市的會標成約略位置（例如「主要在大安區」）。',
    '只收單次的：要寫哪天上工，最多連續 7 天；沒寫日期的、長期的（長期徵人、求職）不放上雷達。會顯示到工作期間最後一天，原貼文刪除或改成「已徵到」「已找到」會自動下架。',
  ],
  notEventText: '這則看起來不是短期、兼職、工讀的徵人，也不是想找這類工作的貼文。要寫出在哪裡、做什麼，雷達才會收。',
  noPlaceText: '看得出是找工作的刊登，但貼文沒寫地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地點。',
  helpPage: 'help-work.html',
});

// 2026-12-03 使用者說羽球放在工作下面
MODULES.push({
  id: 'badminton',
  name: '羽球臨打',
  short: '羽球臨打',
  tagline: '附近開放臨打的球團，和想找臨打的球友',
  emoji: '🏸',
  current: false,
  unit: '場',
  emptyText: '附近還沒有羽球臨打',
  searchPlaceholder: '搜尋球館、程度、費用、週六…',
  reportIntro: '看到招臨打（球團開放名額）、找臨打（球友想找地方打）或場地出讓（訂了場地不能打）的 Threads 貼文？貼上連結，雷達會判讀球館、時段、費用、程度、缺幾位，標到雷達上。',
  reportTips: [
    '收三種：招臨打（球團、場主開放臨打名額）、找臨打（球友想找球團、找人一起打）、場地出讓（訂了場地不能打，整個讓給別人）。賣球具、教練招生、比賽報名不收。',
    '只收單次的：招臨打要寫出球館和哪天幾點；「每週三 19:00–22:00」這種每週固定場不收。',
    '找臨打要寫出想打的時段（例如「這週六下午」），顯示到那個時段結束；沒寫時間的不收。原貼文刪除或改成「名額已滿」「臨打取消」會自動下架。',
  ],
  notEventText: '這則看起來不是招臨打、找臨打或場地出讓的貼文。要寫出球館和時段（或想打的地區），雷達才會收。',
  noPlaceText: '看得出是羽球臨打，但貼文沒寫球館或地區（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地點。',
  helpPage: 'help-badminton.html',
});

// 2026-12-03 使用者說政黨雷達放到最後一個
MODULES.push({
  id: 'party',
  // 2026-12-11 使用者說加了市政問題，名稱改「公民雷達」（只改網頁顯示，代碼照舊 party；判讀說明的舊名不動）
  name: '公民雷達',
  short: '公民雷達',
  tagline: '各區選舉得票（縣市長、議員、總統、立委），和市政問題',
  emoji: '🗳️',
  icon: BALLOT_BOX,
  current: false,
  election: true,
  issues: true,
  storeTypes: ISSUE_TYPES,
  tagSuggest: ['人行道', '坑洞', '行人安全', '號誌', '違停', '垃圾', '積水', '路燈', '公園', '噪音'],
  unit: '個縣市',
  emptyText: '',
  searchPlaceholder: '',
  reportIntro: '貼上講某個地點市政問題的 Threads 貼文連結（道路坑洞、人行道、號誌、違停、垃圾、積水、公園設施、路燈、噪音…），雷達會讀出每個問題的標題、地點和類型，標在公民雷達上。大家都可以回報，管理者審核通過才會放上雷達。',
  reportTips: [
    '寫得出地點的照地點標：路名、路口、地址、公園、學校、車站都可以；沒寫地點的市政問題先放在台北市政府裡面。政策宣傳、政見、活動、單純的政治評論不收。',
    '一則貼文講好幾個地點的問題，每個地點各標一個（最多 10 個）。標題只寫地點和問題本身，不寫誰提出、不評論。',
    '確認前可以按「補充資料」直接改標題、地點、類型，位置不對可以在雷達上標。按「對，送給管理者審核」送出，通過後放上雷達，一年內都會顯示；原貼文刪除會自動下架，管理者也可以下架。',
  ],
  notEventText: '這則看起來不是要政府處理的市政問題（政策宣傳、政見、活動、單純的政治評論不收）。判斷錯了可以按「補充資料」說明地點和問題。',
  noPlaceText: '看得出是市政問題，但貼文沒寫地點（或查不到），所以還沒放上雷達。知道在哪裡的話，可以在下面補上地址或在雷達上標出位置。',
  helpPage: 'help-party.html',
});

/**
 * 切換選單的順序（2026-12-08 使用者說景點雷達放到活動雷達下面，寵物友善、書店、美食、工作、羽球放到最下面、統一收在「其他雷達」裡面；
 * 2026-12-14 使用者說景點雷達也放到其他雷達裡面）：活動、台派、公民，最下面「其他雷達」展開才看得到景點和這幾個
 */
export const OTHER_MODULES: readonly ModuleId[] = ['sights', 'dog', 'books', 'food', 'work', 'badminton'];
const MENU_ORDER: readonly ModuleId[] = ['current', 'taipai', 'party', ...OTHER_MODULES];
MODULES.sort((a, b) => MENU_ORDER.indexOf(a.id) - MENU_ORDER.indexOf(b.id));

export const DEFAULT_MODULE: ModuleId = 'current';
export const getModule = (id: string | null | undefined): ModuleDef => MODULES.find((m) => m.id === id) ?? (MODULES[0] as ModuleDef);
/** 這個雷達、這個店家類型的細類（2026-12-03）；沒有細類是 null */
export const subTypesFor = (moduleId: string, type: string | null | undefined): SubType[] | null => (type ? (getModule(moduleId).subTypes?.[type] ?? null) : null);
/** 細類是不是這個雷達、這個類型的（類型改了、複製到別的雷達，不合的細類不算） */
export const isSubOf = (moduleId: string, type: string | null | undefined, sub: unknown): sub is string => typeof sub === 'string' && !!subTypesFor(moduleId, type)?.some((s) => s.key === sub);

/** 職缺的防詐提醒（伺服器判讀時標的） */
export const JOB_RISK_TEXT: Record<string, string> = {
  no_employer: '沒寫雇主或單位名稱',
  form_only: '只留表單，沒有電話也沒有單位名稱：常見蒐集個資的手法',
  line_only: '只要你加 LINE，沒有電話也沒有單位名稱：常見把人引到私下聊天再詐騙',
  money: '提到保證金、先付款、提款卡或帳戶：詐騙常見，千萬不要給',
};

/** 可照顧（個人說可以幫忙照顧）：給飼主的安全提醒（2026-12-03 寵物友善起不只狗狗，改寫寵物） */
export const OFFER_SAFETY_TIPS = [
  '把寵物交給陌生人前，先見面、看看照顧的環境，確認對方的真實姓名和聯絡方式。',
  '先說好照顧方式、時間、緊急時的處理和就醫，留下寵物的病歷、晶片資料。',
  '不要預付費用或保證金；說是免費的，中途要求收費要特別小心。',
  '照顧期間請對方定時傳照片、影片回報；覺得不對勁就提早接回。',
];

/**
 * 寵物友善的走失協尋、撿到、送養（2026-12-03）：每則都顯示的安全提醒。
 * 走失的是給撿到的人、撿到的是給飼主、送養的是給想認養的人看的
 */
export const NOTICE_SAFETY_TIPS: Record<'lost' | 'found' | 'adopt', string[]> = {
  lost: [
    '說撿到你的寵物、要你先匯運費、醫藥費、保證金的，多半是詐騙，不要先付錢。',
    '有人說撿到了：請對方傳現在的照片、影片，或到動物醫院掃晶片確認，再約在公開場所或動物醫院見面。',
    '不要在公開的留言寫電話、住址；雷達只標到區，是為了保護隱私。',
  ],
  found: [
    '認領時請對方出示寵物的照片、影片或晶片資料，確認真的是飼主再交還。',
    '自稱飼主卻要你先付錢、或說不出寵物特徵的，要特別小心。',
    '交還約在公開場所或動物醫院；不要在公開的留言寫電話、住址。',
  ],
  adopt: [
    '要先匯「運費」「保證金」才能認養、又看不到動物本人的，多半是詐騙。',
    '認養前先見面，看看動物的健康和個性，問清楚疫苗、結紮、晶片。',
    '見面約在公開場所；不要在公開的留言寫電話、住址。',
  ],
};

/** 求職（找工作：個人想找工作）：聯絡前的安全提醒（看的人可能是要找人的，也可能是想找工作的） */
export const SEEK_SAFETY_TIPS = [
  '要找人：私訊說清楚單位名稱、工作內容、時薪、地點和時間。',
  '想找工作：說要先付保證金、訓練費，或要你給提款卡、帳戶的都是詐騙。',
  '第一次見面約在公開場所，告訴家人朋友去哪裡、跟誰。',
  '不要在公開的留言寫電話、身分證字號、住址。',
];

/** 揪團吃飯：跟網友吃飯前的安全提醒 */
export const MEETUP_SAFETY_TIPS = [
  '第一次見面約在人多的店或公開場所，告訴家人朋友去哪裡、跟誰。',
  '各付各的；不要先轉帳給不認識的人「幫忙訂位」。',
  '喝酒要節制，自己的飲料不要離開視線；覺得不對勁就先離開。',
];

/** 每則職缺都顯示的防詐提醒 */
export const JOB_SAFETY_TIPS = [
  '不要先付任何費用（保證金、押金、訓練費、代墊）。',
  '不要給身分證、提款卡、存摺、網銀帳密，也不要幫忙收款、轉帳。',
  '先確認雇主是誰、在哪裡；見面約在公開場所，告訴家人朋友。',
  '「高薪、輕鬆、只留表單或 LINE」要特別小心。遇到可疑的打 165 反詐騙專線。',
];
