/**
 * 地球 3D 大地圖、小地圖上的地標和路名（2026-12-22 使用者說「叫車 選目的地 地圖沒有地標顯示 例如101 很難選地點」，
 * 選了「地標、常去的地方、整個範圍都做」）：有哪些、停哪裡、字怎麼排才不重疊（純函式；畫的在 earth-map-labels.ts）。
 * 2026-12-23 起範圍是大安區、信義區，12-28 加中山區。名稱、位置：© OpenStreetMap contributors（ODbL）；座標是公尺 [東, 北]，跟 earth3d/index.json 一樣
 */
import { EARTH_ROADS } from './earth-roads';
import type { Box, Pt } from './woof-land';

export type PlaceKind = 'tower' | 'gov' | 'hall' | 'office' | 'bus' | 'metro' | 'shop' | 'hotel' | 'park' | 'stadium' | 'school' | 'peak' | 'market' | 'hospital' | 'train';
export interface EarthPlace {
  name: string;
  /** 地圖上寫短一點的（捷運站有圖示，不用寫「捷運」） */
  label?: string;
  /** 寫在地圖上的位置 */
  at: Pt;
  /** 車子開到哪裡（門口的人行道；車子停在旁邊的馬路邊） */
  go: Pt;
  /** 走路時瞬間移動到哪裡（沒寫就是 go） */
  stand?: Pt;
  /** 瞬間移動過去的時候面向哪裡（雷達上的點：店的招牌） */
  face?: Pt;
  kind: PlaceKind;
  /** 1 一直寫、2 拉近一點、3 再拉近才寫 */
  rank: 1 | 2 | 3;
  /** 小地圖也寫 */
  mini?: true;
  /** 「常去的地方」的按鈕 */
  chip?: string;
}
export const EARTH_PLACES: readonly EarthPlace[] = [
  // 大的先排：看整個範圍的時候，後面的寫不下就不寫
  { name: '台北101', at: [525, -634], go: [533, -686], kind: 'tower', rank: 1, mini: true, chip: '台北101' },
  { name: '國父紀念館', at: [70, 67], go: [66, -186], stand: [68, 2], kind: 'hall', rank: 1, mini: true, chip: '國父紀念館' },
  { name: '臺北市政府', at: [491, -208], go: [416, -208], kind: 'gov', rank: 1, mini: true, chip: '市政府' },
  { name: '臺北市議會', at: [243, -106], go: [207, -106], kind: 'gov', rank: 1, mini: true, chip: '市議會' },
  { name: '大安森林公園', at: [-2458, -1077], go: [-2239, -1080], stand: [-2458, -1077], kind: 'park', rank: 1, mini: true, chip: '大安森林公園' },
  { name: '國立臺灣大學', label: '臺灣大學', at: [-2250, -2470], go: [-2598, -2503], kind: 'school', rank: 1, mini: true, chip: '臺灣大學' },
  { name: '象山', at: [1608, -1422], go: [1100, -1083], kind: 'peak', rank: 1, mini: true, chip: '象山' },
  { name: 'SOGO復興館', at: [-1660, 180], go: [-1661, 143], kind: 'shop', rank: 1, mini: true, chip: 'SOGO復興館' },
  { name: '松山車站', at: [2026, 1083], go: [2052, 1085], kind: 'train', rank: 1, mini: true, chip: '松山車站' },
  { name: '永康街', at: [-3005, -844], go: [-3021, -843], kind: 'market', rank: 1, mini: true, chip: '永康街' },
  { name: '臨江街夜市', at: [-424, -1052], go: [-435, -1107], kind: 'market', rank: 1, mini: true, chip: '臨江街夜市' },
  { name: '師大夜市', at: [-3082, -1628], go: [-3052, -1624], kind: 'market', rank: 1, mini: true, chip: '師大夜市' },
  { name: '松山文創園區', label: '松山文創', at: [121, 500], go: [244, 605], kind: 'park', rank: 1, mini: true, chip: '松山文創園區' },
  { name: '世貿一館', at: [263, -593], go: [276, -698], kind: 'office', rank: 1, mini: true, chip: '世貿一館' },
  { name: '市府轉運站', at: [555, 126], go: [520, 176], kind: 'bus', rank: 1, chip: '市府轉運站' },
  { name: '捷運市政府站', label: '市政府站', at: [593, 211], go: [580, 176], kind: 'metro', rank: 1, chip: '捷運市政府站' },
  { name: '捷運台北101/世貿站', label: '101/世貿站', at: [371, -684], go: [371, -690], kind: 'metro', rank: 1, chip: '捷運101/世貿站' },
  { name: '捷運國父紀念館站', label: '國父紀念館站', at: [-168, 192], go: [-168, 192], kind: 'metro', rank: 1, chip: '捷運國父紀念館站' },
  { name: '捷運忠孝復興站', label: '忠孝復興站', at: [-1597, 237], go: [-1596, 230], kind: 'metro', rank: 1, chip: '捷運忠孝復興站' },
  { name: '捷運象山站', label: '象山站', at: [1024, -722], go: [1022, -730], kind: 'metro', rank: 1, chip: '捷運象山站' },
  { name: '捷運大安站', label: '大安站', at: [-1609, -722], go: [-1612, -720], kind: 'metro', rank: 1 },
  { name: '捷運忠孝敦化站', label: '忠孝敦化站', at: [-908, 230], go: [-910, 230], kind: 'metro', rank: 1 },
  { name: '捷運信義安和站', label: '信義安和站', at: [-693, -693], go: [-695, -690], kind: 'metro', rank: 1 },
  { name: '捷運大安森林公園站', label: '大安森林公園站', at: [-2443, -660], go: [-2444, -662], kind: 'metro', rank: 1 },
  { name: '捷運東門站', label: '東門站', at: [-3074, -605], go: [-3072, -602], kind: 'metro', rank: 1 },
  { name: '捷運科技大樓站', label: '科技大樓站', at: [-1628, -1471], go: [-1627, -1473], kind: 'metro', rank: 1 },
  { name: '捷運六張犁站', label: '六張犁站', at: [-653, -1723], go: [-642, -1756], kind: 'metro', rank: 1 },
  { name: '捷運麟光站', label: '麟光站', at: [-70, -2318], go: [-69, -2343], kind: 'metro', rank: 1 },
  { name: '捷運公館站', label: '公館站', at: [-2546, -2726], go: [-2547, -2729], kind: 'metro', rank: 1 },
  { name: '捷運台電大樓站', label: '台電大樓站', at: [-2880, -2370], go: [-2879, -2368], kind: 'metro', rank: 1 },
  { name: '捷運永春站', label: '永春站', at: [1624, 163], go: [1624, 153], kind: 'metro', rank: 1 },
  { name: '捷運後山埤站', label: '後山埤站', at: [2292, 591], go: [2256, 559], kind: 'metro', rank: 1 },
  { name: '行天宮', at: [-2597, 2619], go: [-2593, 2652], kind: 'hall', rank: 1, mini: true, chip: '行天宮' },
  { name: '圓山大飯店', at: [-3368, 4353], go: [-3490, 4320], kind: 'hotel', rank: 1, mini: true, chip: '圓山大飯店' },
  { name: '臺北市立美術館', label: '北美館', at: [-3524, 3608], go: [-3585, 3633], kind: 'hall', rank: 1, mini: true, chip: '北美館' },
  { name: '美麗華百樂園', label: '美麗華', at: [-190, 4840], go: [-197, 4789], kind: 'shop', rank: 1, mini: true, chip: '美麗華' },
  { name: '國民革命忠烈祠', label: '忠烈祠', at: [-2696, 4431], go: [-2678, 4297], kind: 'hall', rank: 1, mini: true, chip: '忠烈祠' },
  { name: '大佳河濱公園', at: [-2078, 3907], go: [-2220, 3765], stand: [-2078, 3907], kind: 'park', rank: 1, mini: true, chip: '大佳河濱公園' },
  { name: '榮星花園公園', label: '榮星花園', at: [-2068, 2606], go: [-2074, 2561], stand: [-2068, 2606], kind: 'park', rank: 1, mini: true, chip: '榮星花園' },
  { name: '捷運中山站', label: '中山站', at: [-3954, 1462], go: [-3951, 1463], kind: 'metro', rank: 1, chip: '捷運中山站' },
  { name: '捷運松江南京站', label: '松江南京站', at: [-2679, 1395], go: [-2681, 1397], kind: 'metro', rank: 1 },
  { name: '捷運行天宮站', label: '行天宮站', at: [-2667, 2213], go: [-2667, 2213], kind: 'metro', rank: 1 },
  { name: '捷運中山國小站', label: '中山國小站', at: [-3328, 2574], go: [-3325, 2575], kind: 'metro', rank: 1 },
  { name: '捷運中山國中站', label: '中山國中站', at: [-1553, 2354], go: [-1553, 2354], kind: 'metro', rank: 1 },
  { name: '捷運南京復興站', label: '南京復興站', at: [-1577, 1375], go: [-1571, 1375], kind: 'metro', rank: 1 },
  { name: '捷運民權西路站', label: '民權西路站', at: [-4054, 2593], go: [-4054, 2593], kind: 'metro', rank: 1 },
  { name: '捷運圓山站', label: '圓山站', at: [-3980, 3540], go: [-3988, 3545], kind: 'metro', rank: 1 },
  { name: '捷運大直站', label: '大直站', at: [-1226, 4474], go: [-1228, 4468], kind: 'metro', rank: 1, chip: '捷運大直站' },
  { name: '捷運劍南路站', label: '劍南路站', at: [-398, 5026], go: [-398, 5026], kind: 'metro', rank: 1 },
  { name: '捷運忠孝新生站', label: '忠孝新生站', at: [-2699, 319], go: [-2698, 325], kind: 'metro', rank: 1 },
  { name: '捷運雙連站', label: '雙連站', at: [-3924, 2016], go: [-3926, 2014], kind: 'metro', rank: 1 },
  { name: '臺北大巨蛋', at: [-2, 330], go: [-2, 212], kind: 'stadium', rank: 2 },
  { name: '微風南山', at: [675, -555], go: [606, -555], kind: 'shop', rank: 2 },
  { name: 'ATT 4 FUN', at: [650, -451], go: [606, -451], kind: 'shop', rank: 2 },
  { name: '統一時代百貨', at: [610, 131], go: [610, 176], kind: 'shop', rank: 2 },
  { name: '君悅酒店', at: [306, -453], go: [386, -430], kind: 'hotel', rank: 2 },
  { name: '國際會議中心', at: [113, -645], go: [150, -694], kind: 'office', rank: 2 },
  { name: '國貿大樓', at: [164, -550], go: [130, -540], kind: 'office', rank: 2 },
  { name: '市民廣場', at: [318, -205], go: [385, -205], stand: [318, -205], kind: 'park', rank: 2 },
  { name: '松智公園', at: [615, -211], go: [606, -211], kind: 'park', rank: 2 },
  { name: '信義21號廣場', at: [492, -514], go: [418, -514], stand: [492, -514], kind: 'park', rank: 2 },
  { name: 'SOGO忠孝館', at: [-1484, 299], go: [-1483, 259], kind: 'shop', rank: 2 },
  { name: 'SOGO敦化館', at: [-1140, 80], go: [-1157, 79], kind: 'shop', rank: 2 },
  { name: '遠企購物中心', at: [-1021, -1468], go: [-977, -1459], kind: 'shop', rank: 2 },
  { name: '五分埔商圈', label: '五分埔', at: [1982, 816], go: [2114, 819], kind: 'market', rank: 2 },
  { name: '公館夜市', at: [-2470, -2893], go: [-2435, -2866], kind: 'market', rank: 2 },
  { name: '四四南村', at: [237, -894], go: [178, -891], stand: [237, -894], kind: 'hall', rank: 2 },
  { name: '大安區行政中心', at: [-2542, -1422], go: [-2546, -1453], kind: 'gov', rank: 2 },
  { name: '信義區行政中心', at: [2257, -183], go: [2268, -214], kind: 'gov', rank: 2 },
  { name: '臺灣當代文化實驗場', label: '空總 C-LAB', at: [-2026, 43], go: [-2154, 12], kind: 'hall', rank: 2 },
  { name: '臺北清真寺', at: [-2580, -1269], go: [-2541, -1256], kind: 'hall', rank: 2 },
  { name: '市立圖書館總館', at: [-2146, -1130], go: [-2173, -1130], kind: 'hall', rank: 2 },
  { name: '臺北科技大學', at: [-2393, 386], go: [-2450, 297], kind: 'school', rank: 2 },
  { name: '臺灣科技大學', at: [-1795, -2866], go: [-1686, -2894], kind: 'school', rank: 2 },
  { name: '臺灣師範大學', at: [-3135, -1463], go: [-3134, -1463], kind: 'school', rank: 2 },
  { name: '臺北醫學大學附設醫院', label: '北醫附醫', at: [349, -1437], go: [367, -1458], kind: 'hospital', rank: 2 },
  { name: '國泰綜合醫院', label: '國泰醫院', at: [-590, -285], go: [-587, -206], kind: 'hospital', rank: 2 },
  { name: '仁愛醫院', at: [-1385, -203], go: [-1374, -203], kind: 'hospital', rank: 2 },
  { name: '大安運動中心', at: [-1368, -2067], go: [-1398, -2098], kind: 'stadium', rank: 2 },
  { name: '信義運動中心', at: [723, -855], go: [725, -830], kind: 'stadium', rank: 2 },
  { name: '松山奉天宮', label: '奉天宮', at: [2510, -246], go: [2410, -175], kind: 'hall', rank: 2 },
  { name: '六巨石', at: [1470, -1386], go: [1100, -1083], stand: [1470, -1386], kind: 'peak', rank: 2 },
  { name: '虎山峰', at: [2422, -896], go: [2180, -684], stand: [2422, -896], kind: 'peak', rank: 2 },
  { name: '拇指山', at: [2497, -2086], go: [1950, -1179], stand: [2497, -2086], kind: 'peak', rank: 2 },
  { name: '福州山公園', label: '福州山', at: [-569, -2566], go: [-686, -2731], kind: 'peak', rank: 2 },
  { name: '晶華酒店', at: [-3559, 1628], go: [-3566, 1615], kind: 'hotel', rank: 2 },
  { name: '新光三越南西店', label: '新光三越南西', at: [-3883, 1403], go: [-3850, 1407], kind: 'shop', rank: 2 },
  { name: '馬偕紀念醫院', label: '馬偕醫院', at: [-3771, 2120], go: [-3726, 2114], kind: 'hospital', rank: 2 },
  { name: '中山區行政中心', at: [-2633, 2756], go: [-2641, 2761], kind: 'gov', rank: 2 },
  { name: '林森公園', at: [-3347, 1509], go: [-3358, 1426], stand: [-3347, 1509], kind: 'park', rank: 2 },
  { name: '新生公園', at: [-2924, 3404], go: [-2960, 3540], stand: [-2924, 3404], kind: 'park', rank: 2 },
  { name: '林安泰古厝', at: [-2939, 3652], go: [-2909, 3704], kind: 'hall', rank: 2 },
  { name: '台北故事館', at: [-3528, 3729], go: [-3516, 3731], kind: 'hall', rank: 2 },
  { name: '臨濟護國禪寺', at: [-3879, 3661], go: [-3931, 3675], kind: 'hall', rank: 2 },
  { name: '劍潭山', at: [-3055, 4961], go: [-3490, 4320], stand: [-3055, 4961], kind: 'peak', rank: 2 },
  { name: '實踐大學', at: [-1432, 4984], go: [-1467, 4939], kind: 'school', rank: 2 },
  { name: '大同大學', at: [-3889, 3073], go: [-3770, 3041], kind: 'school', rank: 2 },
  { name: '臺北大學台北校區', label: '臺北大學', at: [-1726, 2135], go: [-1736, 2142], kind: 'school', rank: 2 },
  { name: '遼寧街夜市', at: [-1763, 1106], go: [-1763, 1106], kind: 'market', rank: 2 },
  { name: '晴光市場', at: [-3554, 2753], go: [-3551, 2753], kind: 'market', rank: 2 },
  { name: '四平商圈', at: [-2583, 1574], go: [-2585, 1572], kind: 'market', rank: 2 },
  { name: '上引水產', at: [-2286, 3018], go: [-2283, 3030], kind: 'market', rank: 2 },
  { name: '台北啤酒工場', at: [-2513, 879], go: [-2532, 913], kind: 'hall', rank: 2 },
  { name: '中山運動中心', at: [-3841, 1708], go: [-3832, 1708], kind: 'stadium', rank: 2 },
  { name: '美麗新廣場', at: [-580, 5028], go: [-558, 5057], kind: 'shop', rank: 2 },
  { name: '誠品生活松菸', at: [162, 566], go: [163, 614], kind: 'shop', rank: 3 },
  { name: '師大附中', at: [-1904, -444], go: [-2021, -443], kind: 'school', rank: 3 },
  { name: '遠雄金融中心', at: [464, 24], go: [464, -14], kind: 'office', rank: 3 },
  { name: '統一國際大樓', at: [583, 35], go: [583, -14], kind: 'office', rank: 3 },
  { name: '聯合報大樓', at: [358, 241], go: [358, 212], kind: 'office', rank: 3 },
  { name: '世貿廣場', at: [189, -467], go: [150, -467], stand: [189, -467], kind: 'park', rank: 3 },
  { name: '信義廣場', at: [659, -652], go: [606, -652], kind: 'park', rank: 3 },
  { name: '正和公園', at: [-31, -371], go: [-31, -371], kind: 'park', rank: 3 },
  { name: '光復市場', at: [92, -345], go: [80, -330], kind: 'shop', rank: 3 },
  { name: '翠湖', at: [-74, -109], go: [-74, -186], stand: [-74, -109], kind: 'park', rank: 3 },
  { name: '光點台北', at: [-3772, 1526], go: [-3751, 1526], kind: 'hall', rank: 3 },
  { name: '亞都麗緻飯店', at: [-2985, 2591], go: [-2990, 2580], kind: 'hotel', rank: 3 },
  { name: '欣欣百貨', at: [-3406, 1625], go: [-3385, 1646], kind: 'shop', rank: 3 },
  { name: '維多麗亞酒店', at: [-63, 4970], go: [-98, 4979], kind: 'hotel', rank: 3 },
  { name: '濱江市場', at: [-2306, 3170], go: [-2306, 3170], kind: 'market', rank: 3 },
  { name: '四平公園', at: [-2527, 1516], go: [-2509, 1516], stand: [-2527, 1516], kind: 'park', rank: 3 },
  { name: '大直市場', at: [-1439, 4349], go: [-1449, 4342], kind: 'market', rank: 3 },
  { name: '花博農民市集', at: [-3858, 3463], go: [-3998, 3481], kind: 'market', rank: 3 },
];

/** 字的寬度（em）：中文 1、英數大約 0.58 */
const em = (ch: string): number => (ch.charCodeAt(0) < 0x2e80 ? 0.58 : 1);
export const textEm = (s: string): number => [...s].reduce((n, c) => n + em(c), 0);

/** 排好的地標：畫面上（CSS 像素，畫布左上是 0,0）圖示的中間、半徑，字的中間、大小 */
export interface PlaceMark {
  place: EarthPlace;
  /** 寫在地圖上的名字（小地圖寫短的） */
  text: string;
  x: number;
  y: number;
  r: number;
  tx: number;
  ty: number;
  size: number;
  /** 名字寫不寫得下（小地圖靠邊的只畫圖示） */
  named: boolean;
  /** 點得到的範圍（圖示、字） */
  hit: Box[];
}
/** 排好的路名：一個字一個字的位置（字是正的，沿著路排） */
export interface RoadMark {
  size: number;
  chars: Array<{ ch: string; x: number; y: number }>;
}

const hits = (a: Box, b: Box, m = 0): boolean => a[0] - m < b[2] && a[2] + m > b[0] && a[1] - m < b[3] && a[3] + m > b[1];

/** 每一級從多近開始寫（每個 CSS 像素幾公尺） */
const SHOW: Record<1 | 2 | 3, number> = { 1: Infinity, 2: 2.3, 3: 1.35 };
const LANES = 0.95;

/**
 * 地圖中間是 c、每個 CSS 像素 mpp 公尺、畫布 w×h（CSS 像素）：寫得下哪些字。大的先排，後面的碰到前面的就換一邊，都放不下就不寫。
 * mini：小地圖，只寫最大的幾個；busy：已經有東西的地方（市政問題的圖示）
 */
export function layoutMap(c: Pt, mpp: number, w: number, h: number, mini = false, busy: readonly Box[] = []): { places: PlaceMark[]; roads: RoadMark[] } {
  const at = (p: Pt): Pt => [w / 2 + (p[0] - c[0]) / mpp, h / 2 - (p[1] - c[1]) / mpp];
  const taken: Box[] = [];
  const free = (b: Box): boolean => taken.every((t) => !hits(b, t, 1.5));
  const clear = (b: Box): boolean => free(b) && busy.every((t) => !hits(b, t));
  const places: PlaceMark[] = [];
  const roads: RoadMark[] = [];
  const put = (rank: 1 | 2 | 3): void => {
    if (!mini && mpp > SHOW[rank]) return;
    // 手機上看整個範圍時小一點，才寫得下
    const tight = mpp > 2.2 ? 1 : 0;
    const r = mini ? 6 : [0, 10 - tight * 1.5, 8, 6.5][rank];
    const size = mini ? 10.5 : [0, 13.5 - tight, 12, 11.5][rank];
    for (const place of EARTH_PLACES) {
      if (place.rank !== rank || (mini && !place.mini)) continue;
      const [x, y] = at(place.at);
      if (x < -r || y < -r || x > w + r || y > h + r) continue;
      const name = (mini && place.chip) || (place.label ?? place.name);
      const tw = textEm(name) * size + 4;
      const th = size * 1.25;
      const icon: Box = [x - r, y - r, x + r, y + r];
      if (!free(icon)) continue;
      // 小地圖是圓的：整個字都要在圓裡面，寫不下只畫圖示
      const round = (b: Box): boolean => [b[0], b[2]].every((bx) => [b[1], b[3]].every((by) => Math.hypot(bx - w / 2, by - h / 2) < w / 2 - 3));
      if (mini && !round(icon)) continue;
      let named = false;
      // 字：下面、右邊、左邊、上面、斜下、斜上，哪裡放得下（不超出畫布）
      const spots: Pt[] = [
        [x, y + r + th / 2 + 1],
        [x + r + tw / 2 + 1, y],
        [x - r - tw / 2 - 1, y],
        [x, y - r - th / 2 - 1],
        ...[1, -1].flatMap((v): Pt[] => [1, -1].map((u): Pt => [x + u * (tw / 2 - r), y + v * (r + th / 2 + 1)])),
      ];
      for (const [tx, ty] of spots) {
        const text: Box = [tx - tw / 2, ty - th / 2, tx + tw / 2, ty + th / 2];
        if (mini ? !round(text) : text[0] < 0 || text[1] < 0 || text[2] > w || text[3] > h) continue;
        if (!clear(text)) continue;
        taken.push(icon, text);
        places.push({ place, text: name, x, y, r, tx, ty, size, named: true, hit: [icon, text] });
        named = true;
        break;
      }
      if (mini && !named) {
        taken.push(icon);
        places.push({ place, text: name, x, y, r, tx: x, ty: y, size, named, hit: [icon] });
      }
    }
  };
  const lay = (lane: 0 | 1): void => {
    const size = lane ? 10.5 : 11.5;
    for (const [name, ex, ey, deg, sm] of EARTH_ROADS) {
      if (sm !== lane) continue;
      const [x, y] = at([ex, ey]);
      if (x < 0 || y < 0 || x > w || y > h) continue;
      // 畫面上的方向（y 往下）：橫的由左到右、直的由上到下
      let [dx, dy] = [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
      if (Math.abs(dx) >= Math.abs(dy) ? dx < 0 : dy < 0) [dx, dy] = [-dx, -dy];
      // 斜的、直的一個字佔一格高；橫的照字寬
      const step = (ch: string): number => (em(ch) * Math.abs(dx) + 1.06 * Math.abs(dy)) * size * 1.06;
      const all = [...name];
      const len = all.reduce((n, ch) => n + step(ch), 0);
      let s = -len / 2;
      const chars = all.map((ch) => {
        const k = s + step(ch) / 2;
        s += step(ch);
        return { ch, x: x + dx * k, y: y + dy * k };
      });
      const boxes = chars.map((q): Box => [q.x - size * 0.55, q.y - size * 0.6, q.x + size * 0.55, q.y + size * 0.6]);
      if (boxes.some((b) => b[0] < 0 || b[1] < 0 || b[2] > w || b[3] > h) || !boxes.every(clear)) continue;
      taken.push(...boxes);
      roads.push({ size, chars });
    }
  };
  put(1);
  if (mini) return { places, roads };
  lay(0);
  put(2);
  if (mpp <= LANES) lay(1);
  put(3);
  return { places, roads };
}

/** 畫面上 (x, y) 點到哪個地標（圖示或名字，手指點的多給幾像素） */
export function placeAt(marks: readonly PlaceMark[], x: number, y: number): EarthPlace | null {
  for (const slop of [0, 5]) {
    const m = marks.find((q) => q.hit.some((b) => x >= b[0] - slop && x <= b[2] + slop && y >= b[1] - slop && y <= b[3] + slop));
    if (m) return m.place;
  }
  return null;
}
