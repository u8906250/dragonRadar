/** 比對店名用的（events.ts 判斷重複、knownStores.ts 拿台派雷達的店家當地點參考） */

/** 店名比對用：小寫、拿掉空白和符號、臺台不分 */
export const storeKey = (s: string): string => s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '').replace(/臺/g, '台');

/** 很多店都有的字、地名：比店名有沒有一段一樣之前先拿掉，不然附近兩家咖啡店、兩家「大稻埕…」會被當成同一家 */
const COMMON_HAN =
  /咖啡[廳館店]?|珈琲|喫茶|(?:二手|獨立)?書店|書[房屋]|冊店|餐酒館|餐廳|食堂|小吃|早午餐|早餐|甜點|烘焙|麵包|麵[店館]|飯店|酒吧|茶[館屋]|飲料|花[藝店]|選物|眼鏡|光學|美[髮甲容睫]|髮[廊型]|瑜[伽珈]|健身|工作室|教室|專[賣門]店|有限公司|企業社|[總本分]店|門市|店|[台新]北市?|桃園|新竹|台[中南東]市?|高雄|基隆|宜蘭|花蓮|大稻埕|西門町|[^街路]{2}[街路]|夜市|市場|商圈/gu;
const COMMON_LATIN = /\b(?:coffee|caf[eé]|kaffe|roasters?|studio|bar|bistro|kitchen|restaurant|bakery|dessert|books?|bookstore|shop|store|house|salon|hair|nails?|florist|space|lab|the|and|taipei|taiwan)\b/g;
/** 店名裡認得出是哪一家的字：有中文名稱的只看中文 */
export function nameCore(title: string): string {
  const t = title.normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/\([^)]*\)/g, ' ').replace(COMMON_LATIN, ' ');
  const han = t.replace(/[^\p{Script=Han}]/gu, '').replace(COMMON_HAN, '');
  return [...han].length >= 2 ? han : storeKey(t).replace(COMMON_HAN, '');
}
