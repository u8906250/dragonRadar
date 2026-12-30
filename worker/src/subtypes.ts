/**
 * 店家的細類（2026-12-03 使用者說餐廳、美容分細類）：類型不變（類型按鈕不會變多），類型下面多一層「細類」，
 * 卡片寫「餐廳｜義式」「美容｜美甲」，選了有細類的類型按鈕，下面多一排細類按鈕；圖示照細類換（顏色照類型）。
 * - 台派雷達：餐廳（eat）分料理、美容（beauty）分美容細類、選物雜貨（shop）分賣什麼（2026-12-21 使用者說選物雜貨新增細類，例如花藝、眼鏡行、文具）
 * - 美食雷達：餐廳（restaurant）分料理，但美食雷達自己有早午餐、甜點、小吃這些類型，料理不放早午餐、冰品、甜品、台式料理
 * - 寵物友善：餐廳（eat）分料理（全部）
 * 存在 events.extra.sub（細類的 key）；代碼前面加 c_（料理）、b_（美容）、g_（選物雜貨），不跟店家類型、活動主題、新增類型的圖示重複。
 * 跟網頁的 topic-icons.ts 一樣（名稱、順序都要一樣）。
 */
import type { ModuleId } from './modules';

/** 料理（餐廳的細類） */
export const CUISINE_SUBS: Record<string, string> = {
  c_italian: '義式',
  c_american: '美式',
  c_japanese: '日式',
  c_korean: '韓式',
  c_thai: '泰式東南亞',
  c_chinese: '中式港式',
  c_taiwanese: '台式料理', // 2026-12-28 使用者說「台式小吃」改成「台式料理」
  c_stirfry: '熱炒',
  c_hotpot: '火鍋',
  c_grill: '燒烤',
  c_noodle: '拉麵麵食',
  c_veg: '素食',
  c_brunch: '早午餐',
  c_ice: '冰品',
  c_sweet: '甜品', // 2026-12-30 使用者說餐廳新增甜品
  c_other: '其他',
};

/** 美容的細類 */
export const BEAUTY_SUBS: Record<string, string> = {
  b_hair: '理髮',
  b_nail: '美甲',
  b_lash: '美睫',
  b_skin: '美容護膚',
  b_massage: '按摩',
  b_tattoo: '刺青',
  b_other: '其他',
};

/** 選物雜貨的細類（照 2026-12-21 雷達上 55 家選物雜貨分的，使用者說照建議） */
export const SHOP_SUBS: Record<string, string> = {
  g_flower: '花藝',
  g_glasses: '眼鏡鐘錶',
  g_stationery: '文具',
  g_clothes: '服飾',
  g_living: '生活選物',
  g_scent: '香氛美妝',
  g_toy: '玩具動漫',
  g_tech: '家電3C',
  g_food: '食品伴手禮',
  g_craft: '手作工藝',
  g_sport: '運動戶外',
  g_other: '其他',
};

/** 美食雷達的餐廳不分的料理：美食雷達本來就有早午餐（brunch）、甜點（dessert，冰品、甜品算這裡）、小吃（snack）類型 */
export const FOOD_RESTAURANT_EXCLUDES: readonly string[] = ['c_brunch', 'c_ice', 'c_sweet', 'c_taiwanese'];
const FOOD_RESTAURANT_SUBS: Record<string, string> = Object.fromEntries(Object.entries(CUISINE_SUBS).filter(([k]) => !FOOD_RESTAURANT_EXCLUDES.includes(k)));

/** 判讀說明裡細類後面的補充（使用者給的例子），名稱看不出來的才加 */
const SUB_HINTS: Record<string, string> = {
  c_italian: '義大利麵、披薩、燉飯',
  c_american: '漢堡、炸雞、美式餐廳',
  c_japanese: '壽司、丼飯、定食、日本料理',
  c_korean: '韓式炸雞、拌飯、部隊鍋',
  c_thai: '泰式、越南、印尼、馬來、南洋料理',
  c_chinese: '中式合菜、港式茶餐廳、點心、川菜、湘菜',
  // 2026-12-28 使用者說台菜餐廳、湯包也分進來（以前只有小吃，台菜、湯包會分到中式港式）
  c_taiwanese: '台菜餐廳、台灣家常菜、湯包、台式小吃、便當、滷肉飯、麵線、自助餐',
  c_stirfry: '熱炒、快炒、海產店',
  c_hotpot: '火鍋、涮涮鍋、麻辣鍋、薑母鴨',
  c_grill: '燒肉、燒烤、串燒、烤肉',
  c_noodle: '拉麵、牛肉麵、麵館、餃子館',
  c_veg: '素食、蔬食、純素',
  c_brunch: '早午餐、早餐店',
  // 2026-12-09 使用者照建議把台派的「豆花」「剉冰」類型併進餐廳的冰品；2026-12-30 有了甜品，豆花、甜湯改算甜品
  c_ice: '冰店、刨冰、剉冰、雪花冰、冰淇淋、霜淇淋',
  c_sweet: '豆花、甜湯、糖水、湯圓、芋圓、仙草、港式甜品；蛋糕、西式甜點不算',
  c_other: '上面都不是的料理，例如印度、墨西哥、中東、法式',
  b_hair: '美髮、剪髮、染燙、理容、男士理髮',
  b_nail: '美甲、手足保養',
  b_lash: '美睫、接睫毛、霧眉',
  b_skin: '臉部保養、做臉、除毛',
  b_massage: '按摩、推拿、腳底按摩、SPA',
  b_tattoo: '刺青、紋身',
  b_other: '上面都不是的美容',
  g_flower: '花店、花藝、花束、乾燥花、永生花、花市',
  g_glasses: '眼鏡行、光學、隱形眼鏡、鐘錶、手錶',
  g_stationery: '文具、紙品、筆、貼紙、印章、印刷',
  g_clothes: '服飾、古著、童裝、帽子、鞋、內衣、和服、布料',
  g_living: '選物店、生活雜貨、家居、家飾、日系雜貨、vintage 老物',
  g_scent: '香水、香氛、蠟燭、精油、保養品、美妝',
  g_toy: '玩具、公仔、模型、動漫、扭蛋',
  g_tech: '家電、電器行、電腦、手機、相機、攝影器材、沖印',
  g_food: '茶葉、伴手禮、肉鬆、南北貨、蔘藥行、食材、超市',
  g_craft: '手作、木工、雕刻、陶藝、金工、皮件',
  g_sport: '運動用品、球具、戶外用品、登山、單車、機車用品、安全帽',
  g_other: '上面都不是的，例如五金行、彩券行、唱片行',
};

/**
 * 這個雷達這個類型的細類（沒有細類是 null）。key 各雷達不重複，但同一個 key 在不同雷達可以不一樣（美食雷達的餐廳少三種），
 * 所以照雷達加類型查
 */
export function subTypesOf(module: ModuleId | string | null | undefined, type: unknown): Record<string, string> | null {
  if (typeof type !== 'string') return null;
  if (module === 'taipai') return type === 'eat' ? CUISINE_SUBS : type === 'beauty' ? BEAUTY_SUBS : type === 'shop' ? SHOP_SUBS : null;
  if (module === 'dog') return type === 'eat' ? CUISINE_SUBS : null;
  if (module === 'food') return type === 'restaurant' ? FOOD_RESTAURANT_SUBS : null;
  return null;
}

/** 是這個雷達這個類型的細類 */
export const isSubOf = (module: ModuleId | string | null | undefined, type: unknown, v: unknown): v is string => {
  const subs = subTypesOf(module, type);
  return !!subs && typeof v === 'string' && Object.prototype.hasOwnProperty.call(subs, v);
};

/** 細類的名稱（所有雷達；key 不重複）；不是細類的是 undefined */
export const subTypeName = (key: unknown): string | undefined => {
  if (typeof key !== 'string') return undefined;
  const subs = [CUISINE_SUBS, BEAUTY_SUBS, SHOP_SUBS].find((x) => Object.prototype.hasOwnProperty.call(x, key));
  return subs ? subs[key] : undefined;
};

/** 所有細類的 key（判讀的 schema 用） */
export const ALL_SUB_KEYS: readonly string[] = [...Object.keys(CUISINE_SUBS), ...Object.keys(BEAUTY_SUBS), ...Object.keys(SHOP_SUBS)];

/** 有台式料理的雷達，中式港式後面多寫一句（美食雷達的餐廳沒有台式料理，不寫，不然台菜會變成「其他」） */
const NOT_CHINESE = '；台菜、湯包不算，選 c_taiwanese';

/** 判讀說明裡列細類：「c_italian（義式：義大利麵、披薩、燉飯）、c_american（美式：…）…」 */
export const subPromptList = (subs: Record<string, string>): string =>
  Object.entries(subs)
    .map(([k, label]) => `${k}（${label}${SUB_HINTS[k] ? `：${SUB_HINTS[k]}` : ''}${k === 'c_chinese' && 'c_taiwanese' in subs ? NOT_CHINESE : ''}）`)
    .join('、');

/** 判讀的 schema：細類（key 或 null） */
export const subSchema = (subs: readonly string[] = ALL_SUB_KEYS): Record<string, unknown> => ({ type: ['string', 'null'], enum: [...subs, null] });
