import { MOVER_SVG } from './mover-svg';
import type { BlipStyle, EventKind, Phase, SweepStyle } from './types';
import { bottleSize } from './geo';
import { BlipCanvas, type DotItem, type DotLook, pickDot, readLook } from './blip-canvas';
import { glyphSvg, STORE_GLYPH_MIN_SCALE, storeColor, storeIconScale, subGlyph, topicGlyph, typeColor } from './topic-icons';
import { DOME_SVG, idlePhase, isSceneKind, PATROL_SVG, sceneSvg, SCOOTER_SVG, SOCCER_SVG, TRUCK_SVG, WALKER_SVG, windSvg, type SceneKind } from './hq-scenes';
import { alongLine, BOAT_SVG, crackSvg, FITBUS_BODY, FITBUS_SVG, hqMotionKm, HQ_NET_LABEL_KM, BIKE_SVG, HIKER_SVG, PETWALK_SVG, FISH_SVG, WETLAND_BIRDS, MUSIC_NOTES, bikePhase, fitbusPhase, fitbusStopSvg, cultureSvg, regrowSvg, serviceSvg, stitchSvg, BOAT_TITLE, boatPhase, fireworksSvg, FIREWORKS_MS, flowOut, HQ_VOYAGE_MS, RAINBOW_FLOW_TOTAL, RAINBOW_STAGGER_MS, riverHalfWidth, surge, SURGE_TOTAL, voyagePhase, voyageTimeOf } from './flow';

/** 灰階的光點（結案的市政問題，2026-12-10）用的灰色 */
const GRAY_TINT = '#9a9a9a';
/**
 * 稍後才開始的活動：主題色往灰色混一半（2026-12-11 使用者說即將開始跟稍後開始分不出來；
 * 即將開始的清楚、外面一圈黃色環，稍後開始的偏灰、淡）。用算好的顏色、不用 CSS filter（光點多的時候 filter 很慢）
 */
function mutedTint(hex: string | null, gray = 0.5): string | null {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const mix = (i: number): string => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - gray) + 0xa8 * gray).toString(16).padStart(2, '0');
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/**
 * 稍後開始的越近越清楚（2026-12-11 使用者說時間越近圖示越清楚，選「連續變化、差距加大」）：
 * clarity 是 0（一週以上）到 1（剛好再 30 分鐘就算即將開始）；回傳混多少灰、整個光點的透明度。
 * 最清楚也混兩成灰、不是全不透明，跟即將開始（原色＋黃環）分得開
 */
export function laterLook(clarity: number): { gray: number; opacity: number } {
  const c = Math.max(0, Math.min(1, clarity));
  return { gray: 0.2 + 0.55 * (1 - c), opacity: 0.35 + 0.5 * c };
}

/**
 * 離開始越近越清楚：left 是離開始還有幾秒，span 是時間範圍（「全部」算一週）。從即將開始（30 分鐘）那一刻算起取對數、一小時為單位，
 * 近的幾個小時變化最多：再 1 小時 0.92、3 小時 0.76、半天 0.51、一天 0.38、三天 0.16、一週以上 0
 */
export function startClarity(left: number, span: number, soon = 30 * 60): number {
  const range = span - soon;
  if (!(range > 0)) return 1;
  const t = Math.max(0, left - soon);
  return 1 - Math.min(1, Math.log1p(t / 3600) / Math.log1p(range / 3600));
}

export interface RadarItem {
  id: number;
  kind: EventKind;
  /** 店家（台派、書店雷達；顏色跟活動一樣，kind 是 activity）：營業中不閃、不擴散（v1.871，幾百家店一起閃會卡） */
  store?: boolean;
  distanceKm: number;
  bearing: number;
  phase: Phase;
  /** 固定據點，畫成菱形 */
  spot?: boolean;
  /** 服務處、競選總部的固定據點，畫成房子形狀（店家、餐廳等是菱形） */
  office?: boolean;
  /** 約略位置，畫成空心 */
  approx?: boolean;
  /** 圖示外面一圈淡淡的光慢慢一明一暗（2026-12-15 使用者說台派分數到 10 的店家閃淡淡的銅光） */
  glow?: 'bronze';
  /** 灰階（2026-12-10 結案的市政問題）：灰色的小點（2026-12-22 起不畫圖示）、名稱是灰色 */
  gray?: boolean;
  /** 不在範圍內（全螢幕鋪滿時畫面角落、外圈外面的）：畫小、畫淡 */
  outside?: boolean;
  /** 還沒開始的清楚程度：1 快開始了（清楚）… 0 一週以上（淡、模糊）；沒給就照原樣 */
  fade?: number;
  /** 光點下方的小字，例如還沒開始的「5小時」「2天」 */
  badge?: string;
  /** 那個小字的顏色（自己排的規劃每天一個顏色，2026-12-23）；沒給照原本的 */
  badgeColor?: string;
  /** 車掃的起點、終點：畫成 🚩、🏁（不畫圓點） */
  flag?: string;
  /** 活動的主題（「講座」「市集」）：圓點畫大一點、裡面畫這一類的小圖示（topic-icons.ts） */
  topic?: string | null;
  /** 店家的細類（2026-12-03 使用者說餐廳、美容分細類，「義式」「美甲」）：小圖示換成細類的，顏色、大小照類型；沒有自己圖示的照類型畫 */
  sub?: string | null;
  label: string;
  showLabel: boolean;
  selected: boolean;
}

/** 雷達上的車掃路線：每個點的方位與距離 */
export interface RadarRoute {
  id: string;
  /** planned 還沒出發（虛線）；live 車掃中；done 已抵達（不畫） */
  state: 'planned' | 'live' | 'done';
  /** 畫成彩虹（同志遊行） */
  rainbow?: boolean;
  /** 線的顏色（自己排的規劃每天一個顏色，2026-12-23）；沒給照主題色 */
  color?: string;
  /** 沿著路的路線（規劃兩站之間）：下面墊一條淺色的邊，跟地圖上的路分得開；搭車是實線、走路是圓點 */
  road?: 'car' | 'walk';
  /** 不是正在看的那一天：畫淡、細一點（2026-12-25） */
  faint?: boolean;
  /** 點得到的路線（規劃的第幾天）：點了用 onRouteTap 告訴外面 */
  day?: number;
  points: Array<{ bearing: number; distanceKm: number }>;
  /** 分開畫的幾段（遊行的北、南兩條路線同時走，各自從出發流到終點）；沒有就整條 points 一段 */
  parts?: Array<Array<{ bearing: number; distanceKm: number }>>;
  /** 洋流車掃（台北大洋流官方的）：路線畫成一道往前流的水（水紋、浪花），進行中再加每隔一段時間湧一次的浪 */
  ocean?: boolean;
  /** 彩虹從出發的地方流出、洋流湧過去：開始的時間（Date.now() 的毫秒）；沒有是不流 */
  flowAt?: number;
  /** 中間點（官方車掃轉彎的地方）：路線上的小圓點，title 是預計經過的時間和名稱；點了打開時間表 */
  marks?: Array<{ bearing: number; distanceKm: number; title: string }>;
  /** 洋流號：沿著路線一直重複開的船（動畫，不是車隊的實際位置） */
  boat?: boolean;
  /** 只開一趟的洋流號（點了洋流總部，開到台北市政府）：出發的時間（Date.now() 的毫秒）；路線跟著淡入淡出 */
  voyage?: number;
  /** 終點放煙火：開始放的時間（Date.now() 的毫秒） */
  fireworks?: number;
  /** 經過的地方：船經過時（at，Date.now() 的毫秒）寫一下名字再淡掉；keep 的一直寫著（終點）；stay 的出現後留著；dy 是字離那一點多高（螢幕像素，預設 -10） */
  stops?: Array<{ bearing: number; distanceKm: number; label: string; at: number; keep?: boolean; stay?: boolean; dy?: number; hideKm?: number }>;
  /** 終點用虛線畫出來的外框（台北市政府） */
  outline?: Array<{ bearing: number; distanceKm: number }>;
  /** 畫成一條河（洋流總部的特效）：跟著船（voyage）從起點長出來，寬度自然變化、越往下游越寬，河面上一道道波光往下游流；河岸兩邊跟著長出一棵棵樹 */
  river?: boolean;
  /** 老水路（水域政策「把水找回來」）：船到 at（Date.now() 的毫秒）前先浮出虛線的鬼影，到了從第一點（源頭）注水填滿；label（名字）寫在中間、留著 */
  canals?: Array<{ points: Array<{ bearing: number; distanceKm: number }>; at: number; label: string }>;
  /** 湧泉（堀仔頭）：船到 at 時一圈圈漣漪冒出來、留著；label 寫在旁邊 */
  springs?: Array<{ bearing: number; distanceKm: number; at: number; label: string }>;
  /** 老水塘（雙連陂）：船到 at 前先浮出虛線的鬼影，到了填成水、留著；label 寫在中間 */
  ponds?: Array<{ ring: Array<{ bearing: number; distanceKm: number }>; at: number; label: string }>;
  /**
   * 種樹的地方（都市微森林）：船經過時（at，Date.now() 的毫秒）在那裡長出一叢樹。cut 是有砍樹爭議的地方（「把樹種回來」：多一點、一圈光環、寫名字），
   * plant 是政見說要加強種樹的公園、商圈、公有建築（長幾棵就好）
   */
  plantings?: Array<{ bearing: number; distanceKm: number; at: number; kind: 'cut' | 'plant'; label?: string; spreadM?: number }>;
  /** 街道的路樹（都市微森林）：船經過市區時（at，Date.now() 的毫秒）離路線稍遠的一個中心（在街道上）往四周的街道長出一排排的樹，離中心越遠越晚長 */
  blooms?: Array<{ center: { bearing: number; distanceKm: number }; at: number; streets: Array<{ pts: Array<{ bearing: number; distanceKm: number }>; mid: number }> }>;
  /** 真的河（水域政策「親水」）：船沿河走時（at）水面亮成藍色、留著（OpenStreetMap 的淡水河、基隆河、新店溪） */
  rivers?: Array<{ ring: Array<{ bearing: number; distanceKm: number }>; at: number }>;
  /**
   * 一條線從頭長到尾（at 開始、REVEAL_MS 長完）：trail 山林徑（土色）、bridge 自行車橋（粗的雙線，長完有腳踏車的點在上面跑）、stars 星座（金色細線）、
   * culture 文化徑的線（color）；label 寫在尾端（文化徑寫在中間）、留著
   */
  reveals?: Array<{ points: Array<{ bearing: number; distanceKm: number }>; at: number; kind: 'trail' | 'bridge' | 'stars' | 'culture' | 'light'; label?: string; color?: string; labelAt?: number; hideKm?: number }>;
  /** 騎自行車的人：沿著 points 從頭騎到尾（start 開始、一趟 lap 毫秒），拉遠收起來 */
  bikes?: Array<{ points: Array<{ bearing: number; distanceKm: number }>; start: number; lap: number; kind?: 'bike' | 'hiker' | 'pet' | 'truck' | 'walker' | 'patrol' | 'scooter'; loop?: boolean; color?: string }>;
  /** 健身小巴：沿著 points 繞圈（start 出發、stopAt 是各站在路線上的位置），停站時那一站冒出運動的長輩；lineAt 路線畫出來；focus 是政策按鈕（衛福）亮著 */
  fitbuses?: Array<{ points: Array<{ bearing: number; distanceKm: number }>; start: number; lineAt: number; stopAt: number[]; stops: Array<{ point: { bearing: number; distanceKm: number }; label: string }>; focus?: boolean; size?: number; dim?: boolean; driveMs: number }>;
  /** 縫合（市民大道）：at 裂縫畫出來、healAt 縫完變淡；stitches 一個一個縫（along 是路上的下一點，算方向）；walkers 人流小點從 from 走到 to */
  seams?: Array<{
    points: Array<{ bearing: number; distanceKm: number }>;
    at: number;
    healAt: number;
    label: string;
    labelAt: number;
    stitches: Array<{ at: number; center: { bearing: number; distanceKm: number }; along: { bearing: number; distanceKm: number }; label: string; below?: boolean }>;
    walkers: Array<{ from: { bearing: number; distanceKm: number }; to: { bearing: number; distanceKm: number }; at: number; south?: boolean }>;
  }>;
  /** 綠覆率：整個台北市（ring）在 steps 的每個時間再鋪一層很淡的綠 */
  green?: { ring: Array<{ bearing: number; distanceKm: number }>; steps: number[] };
  /** 洋流號的河什麼時候淡掉（到終點後拿掉，政策的東西才看得清楚；使用者說的） */
  riverOut?: number;
  /** 一塊地方（社子島）：at 時淡入、留著，虛線外框、名字寫在中間 */
  /** 一塊夜色（條通）：at 慢慢暗下來 */
  nights?: Array<{ ring: Array<{ bearing: number; distanceKm: number }>; at: number }>;
  areas?: Array<{ ring: Array<{ bearing: number; distanceKm: number }>; center: { bearing: number; distanceKm: number }; at: number; label: string; zones?: Array<Array<{ bearing: number; distanceKm: number }>>; zonesAt?: number }>;
  /** 文化網（點 —— 線 —— 面）：at 開始；先點亮 dots、再沿 lines 亮起來、最後每條線、每個點往外暈開連成一片 */
  network?: { at: number; lines: Array<{ points: Array<{ bearing: number; distanceKm: number }>; color: string }>; dots: Array<{ bearing: number; distanceKm: number; color: string }>; noFace?: boolean; faceR?: number };
  /**
   * 一個東西冒出來（at）：hut 登山中心、stadium 足球場、dome 運動中心、star 星星、regrow 樹樁（grow 時長回大樹）、culture 文化徑的點（char、color）；
   * label 留著（small 是寫在下面的小字，跟別的小字重疊就不寫）
   */
  icons?: Array<{ bearing: number; distanceKm: number; at: number; kind: 'hut' | 'stadium' | 'dome' | 'bigdome' | 'star' | 'regrow' | 'culture' | 'service' | 'wetland' | 'archbridge' | 'chest' | 'chestlock' | 'paw' | 'umusic' | 'uart' | 'uexhibit' | 'uyouth' | 'ushop' | 'usport' | 'ukids' | 'uanime' | 'fitbus' | SceneKind; label?: string; hideKm?: number; scale?: number; grow?: number; char?: string; color?: string; small?: boolean; focus?: boolean; rot?: number; calm?: boolean }>;
  /** 政策圖層開著：其他特效變淡，只有 focus 的地方、通學區的圈清楚 */
  focus?: boolean;
  /** 都更的基地範圍（at 時淡入） */
  sites?: Array<{ rings: Array<Array<{ bearing: number; distanceKm: number }>>; at: number }>;
  /** 通學區：國小四周 150 公尺（ring 是圓的折線），at 時淡入 */
  circles?: Array<{ ring: Array<{ bearing: number; distanceKm: number }>; at: number }>;
  /** 滑鼠移過去的介紹：看不見的感應圈（at 之後才感應，dy 是往上移幾像素） */
  hits?: Array<{ bearing: number; distanceKm: number; at: number; title: string; intro: string; dy?: number; r?: number }>;
  /** 水上活動：船經過時（at）河上出現 SUP、龍舟，留著在水上搖；heading 是船頭朝哪（度，0 是上、順時針） */
  boats?: Array<{ bearing: number; distanceKm: number; at: number; kind: 'sup' | 'dragon'; heading: number }>;
}

/**
 * 一張圖磚的道路（v1.720 使用者說快速拖遠時地圖跟不上：一張一張畫好留著，拖曳時整層平移，新進畫面的才畫）。
 * 每條線是 [往東 km, 往北 km, …]，離 RadarStreets.frame 的錨點；box 是範圍 [西, 南, 東, 北]（同樣離錨點的公里）
 */
export interface RadarStreetTile {
  key: string;
  box: [number, number, number, number];
  /** major 大路、minor 其他街道；lane 巷弄、path 步道（2 km 內、全螢幕才有，v1.781） */
  major: Float64Array[];
  minor: Float64Array[];
  lane: Float64Array[];
  path: Float64Array[];
  /** 海岸線（16 km 內，從街道圖磚來；畫成跟遠的海岸線一樣的虛線） */
  coast: Float64Array[];
  /** 公園綠地（全螢幕才有）：每一塊是外圈和挖空的圈 */
  green: Float64Array[][];
  /** 河面、湖、水庫、池塘（全螢幕才有，v1.734）：跟綠地一樣一塊一塊 */
  water: Float64Array[][];
  /** 比較窄的河（沒有河面的）、溪的線 */
  rivers: Float64Array[];
  streams: Float64Array[];
}

/** 放大時畫的街道：一張一張的圖磚，座標都是離錨點的公里（錨點換了 frame 就換，全部重畫） */
/** 政黨雷達的一區：形狀（方位、距離）、顏色、透明度 */
export interface RadarRegion {
  id: string;
  color: string;
  alpha: number;
  rings: Array<Array<{ bearing: number; distanceKm: number }>>;
}

export interface RadarStreets {
  frame: number;
  tiles: RadarStreetTile[];
  /** 寫在雷達上的地名、路名、車站：照重要的先排好，擠不下的不寫 */
  labels?: RadarLabel[];
  /** 名稱不能寫在上面的範圍（[西, 南, 東, 北]，離錨點的公里）：例如畫了樹冠、屋頂的中山公園 */
  noLabel?: Array<[number, number, number, number]>;
  /** 捷運、輕軌路線（2026-12-10 使用者說畫出紅線、藍線這些線路）：每條線一個顏色，d 是 SVG 的路徑（離錨點的公里，往東、往南） */
  metro?: RadarMetro[];
}
export interface RadarMetro {
  color: string;
  d: string;
}

/**
 * 雷達上的地名（v1.691 使用者說適度放縣市、區、路、地標，不要太亂）：x、y 跟道路一樣是離錨點的公里（東、北）。
 * 淡淡的小字、不壓在你的位置、光點、星星上，彼此不重疊、中間留空（PLACE_LABEL_GAP），一個畫面最多 PLACE_LABEL_MAX 個
 */
export interface RadarLabel {
  x: number;
  y: number;
  text: string;
  /** lane：巷弄（v1.783，寫短的、字小一點）；house：門牌（2026-12-02，只寫數字、最小、另外算數量） */
  kind: 'county' | 'town' | 'road' | 'lane' | 'station' | 'poi' | 'house';
  /** 認同一個名稱用的（同名不同地方的地標要分開）；沒有就用種類和名稱 */
  key?: string;
  /** 車站：小方塊的顏色（只有一條捷運線經過時是那條線的顏色；轉乘站、台鐵是 undefined，用中性的深色） */
  color?: string;
  /** 重要的程度（大的先排，可以擠掉已經寫出來、比較不重要的）；沒有算 0 */
  pri?: number;
  /** 路名：那一段路的形狀（[往東, 往北, …]，跟 x、y 一樣離錨點的公里），沿著路一個字一個字寫，字保持正的（v1.722） */
  path?: Float64Array;
  /** 路名那一點是 path 的第幾個點 */
  pathAt?: number;
}
/**
 * 名稱沿著路寫的一格一格：連在一起的數字算一格（「224巷」是「224」「巷」），直的路上數字也橫著擠在那一格（像直書的縱中橫，v1.783 巷弄）；
 * 疊在字上面、下面的母音、聲調（泰文）跟著那個字
 */
export const labelUnits = (text: string): string[] => text.match(/[0-9]+|\P{M}[\p{M}\u0E33]*|./gsu) ?? [];
/** 字母的名稱一個字母一格（數字也是），字母之間留一點點 */
const letterUnits = (text: string): string[] => labelUnits(text).flatMap((u) => (/^[0-9]/.test(u) ? [...u] : [u]));
const LETTER_GAP_EM = 0.05;
/** 半形數字的寬度（字的大小的幾倍） */
const DIGIT_EM = 0.58;
/** 字距：一個字寬多一點 */
const LABEL_STEP_EM = 1.12;
/**
 * 英文這種字母的名稱（2026-12-23 支援泰國的地圖；荷蘭、法國、美國的路名也是）：字母比中文字窄、直著一個一個疊不好讀，
 * 所以照字母的寬度排、順著路斜著寫。有中文、日文、韓文的照舊一格一個字
 */
export const isAlphabetic = (text: string): boolean => /[A-Za-z\u00C0-\u024F\u0E00-\u0E7F]/.test(text) && !/[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/.test(text);
/** 一個字母大約多寬（字的大小的幾倍） */
const letterEm = (u: string): number => (/^[iljtfrI.,'’\-() ]/.test(u) ? 0.36 : /^[mwMW]/.test(u) ? 0.88 : /^[A-Z\u00C0-\u00DE]/.test(u) ? 0.68 : 0.58);
/** 每一格沿著路的長度（字的大小的幾倍）：橫的路數字照數字寬，直的路一格一個字高 */
const unitEms = (units: string[], flat: boolean): number[] => units.map((u) => (flat && /^[0-9]/.test(u) ? u.length * DIGIT_EM : 1));
/** 每一格的中心離第一格的距離（字的大小的幾倍） */
function unitOffsets(lens: number[], gap = LABEL_STEP_EM - 1): number[] {
  const out = [0];
  for (let j = 1; j < lens.length; j++) out.push(out[j - 1] + lens[j - 1] / 2 + gap + lens[j] / 2);
  return out;
}
/** 沿著路寫，頭尾兩格中心的距離（字的大小的幾倍；橫的、直的取長的）：路名要找多長的一段路用 */
export function labelSpanEm(text: string): number {
  if (isAlphabetic(text)) return unitOffsets(letterUnits(text).map(letterEm), LETTER_GAP_EM).pop() ?? 0;
  const units = labelUnits(text);
  if (units.length < 2) return 0;
  return Math.max(...[true, false].map((flat) => unitOffsets(unitEms(units, flat)).pop()!));
}
/**
 * 車站（2026-12-10 使用者說車站、捷運站標示清楚一點）：站的位置畫一個小圓角方塊、裡面一節小火車，名稱寫在旁邊（右邊，擠不下寫左邊），
 * 方塊是名稱字高的幾倍；名稱和方塊離多遠（字高的幾倍）
 */
const STATION_ICON_EM = 1.25;
const STATION_GAP_EM = 0.3;
/** 車站跟別的名稱至少留多少（字的大小的幾倍）：左右、上下（別的名稱是 PLACE_LABEL_GAP） */
const STATION_LABEL_GAP = [1, 0.6];
/** 車站的名稱和小方塊（一組）：大小跟著字的大小（fs）設定，換了才重設 */
function stationLabel(text: string): SVGGElement {
  const g = el('g', { class: 'place-label pl-station' }) as SVGGElement;
  const t = el('text', {}) as SVGTextElement;
  t.textContent = text;
  g.append(el('rect', { class: 'st-badge' }), el('rect', { class: 'st-car' }), el('rect', { class: 'st-win' }), el('circle', { class: 'st-wheel' }), el('circle', { class: 'st-wheel' }), t);
  return g;
}
function sizeStation(g: SVGGElement, fs: number): void {
  const key = fs.toFixed(2);
  if (g.dataset.fs === key) return;
  g.dataset.fs = key;
  const s = fs * STATION_ICON_EM;
  const [badge, car, win, w1, w2] = [...g.children] as SVGElement[];
  const set = (e: SVGElement, a: Record<string, number>): void => {
    for (const [n, v] of Object.entries(a)) e.setAttribute(n, v.toFixed(2));
  };
  set(badge, { x: -s / 2, y: -s / 2, width: s, height: s, rx: s * 0.3 });
  // 一節小火車：圓圓的車身、一排窗、兩個輪子
  set(car, { x: -s * 0.27, y: -s * 0.3, width: s * 0.54, height: s * 0.5, rx: s * 0.12 });
  set(win, { x: -s * 0.19, y: -s * 0.22, width: s * 0.38, height: s * 0.16, rx: s * 0.04 });
  set(w1, { cx: -s * 0.14, cy: s * 0.3, r: s * 0.075 });
  set(w2, { cx: s * 0.14, cy: s * 0.3, r: s * 0.075 });
}
/**
 * 車站小方塊的顏色（2026-12-10 畫了捷運路線）：只有一條線經過的用那條線的顏色、小火車白色（黃色、淺色的線小火車用深色），
 * 沒有顏色的（轉乘站、台鐵）照 styles.css 用中性的深色
 */
function colorStation(g: SVGGElement, color: string | undefined): void {
  const key = color ?? '';
  if (g.dataset.color === key) return;
  g.dataset.color = key;
  const [badge, , win] = [...g.children] as SVGElement[];
  for (const e of [badge, win]) e.style.fill = color ?? '';
  g.classList.toggle('lined', !!color);
  const m = color ? /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color) : null;
  const lum = m ? (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) / 255 : 0;
  g.classList.toggle('light', lum > 0.68);
}
/** 字的大小（螢幕像素：雷達多大字都一樣大，電腦全螢幕不會變成大字） */
const PLACE_LABEL_PX: Record<RadarLabel['kind'], number> = { county: 13, town: 12, road: 10.5, lane: 9.5, station: 11, poi: 11, house: 8.5 };
/**
 * 門牌（2026-12-02 使用者說地圖上顯示號）：不算在上面的數量裡，另外最多寫幾個；彼此只留一點空（字的大小的幾倍），
 * 一樣要讓開路名、地名、光點，擠不下的不寫
 */
const HOUSE_LABEL_MAX = 160;
const HOUSE_LABEL_GAP = 0.35;
/** 門牌照看得到的面積：每這麼多平方像素一個（手機約 85 個）；多了拖曳時重畫字太多會卡（4 倍慢的手機 150 個就卡） */
const HOUSE_LABEL_PER_PX2 = 2600;
const HOUSE_LABEL_MIN = 60;
/**
 * 一個畫面最多幾個（只有全螢幕鋪滿時寫，v1.692）：照看得到的面積，每 12000 平方像素一個，手機約 18 個（跟以前一樣）、電腦最多 30 個。
 * v1.713 像 Google 地圖：主要靠名稱之間留空（PLACE_LABEL_GAP）、已經寫出來的多算重要程度（PLACE_LABEL_KEEP），
 * 以前一律 18 個、滿了以後進來一個差不多重要的就拿掉一個，離得很遠的小公園名字移動時會消失
 */
const PLACE_LABEL_PER_PX2 = 12000;
const PLACE_LABEL_MAX = [12, 30];
/** 名稱之間至少留多少（字的大小的幾倍）：左右、上下 */
const PLACE_LABEL_GAP = [2.5, 1.2];
/** 已經寫出來的名稱多算多少重要程度：差不多重要的新名稱擠不掉它，明顯比較重要的（主要道路、車站）才擠得掉 */
const PLACE_LABEL_KEEP = 10;
/** 道路圖磚：縮放停了多久才照新的比例重畫；一格最多重畫幾張（新進畫面的不算） */
const TILE_SETTLE_MS = 250;
/** 縮放停了多久才把光點整個重建（重新合群、排名稱、閃光；v1.921 縮放中光點只移位置） */
const BLIP_SETTLE_MS = 250;
/** 縮放中整層放大縮小的道路格子，比畫的時候的比例大小超過幾倍就照現在的比例重畫（太小了線太密、太大了線太粗糙） */
const CELL_ZOOM_MAX = 2;
/** 圖磚的索引：每張分成幾乘幾的小方格 */
const TILE_GRID = 16;
interface TileIndex {
  x0: number;
  y0: number;
  cw: number;
  ch: number;
  kinds: Array<{ boxes: Float64Array; buckets: number[][]; stamp: Uint32Array }>;
}
/**
 * 線（[x, y, x, y, …]）切在長方形 [x0, y0, x1, y1] 裡面的幾段（Liang–Barsky，一段一段切，連著的接起來）
 */
export function clipLine(l: ArrayLike<number>, r: [number, number, number, number]): number[][] {
  const out: number[][] = [];
  let cur: number[] | null = null;
  for (let q = 0; q + 3 < l.length; q += 2) {
    const [ax, ay, bx, by] = [l[q], l[q + 1], l[q + 2], l[q + 3]];
    const dx = bx - ax;
    const dy = by - ay;
    let t0 = 0;
    let t1 = 1;
    let ok = true;
    for (const [p, v] of [
      [-dx, ax - r[0]],
      [dx, r[2] - ax],
      [-dy, ay - r[1]],
      [dy, r[3] - ay],
    ]) {
      if (p === 0) {
        if (v < 0) ok = false;
      } else {
        const t = v / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
      if (!ok || t0 > t1) {
        ok = false;
        break;
      }
    }
    if (!ok) {
      cur = null;
      continue;
    }
    if (!cur || t0 > 0) {
      cur = [ax + t0 * dx, ay + t0 * dy];
      out.push(cur);
    }
    cur.push(ax + t1 * dx, ay + t1 * dy);
    if (t1 < 1) cur = null;
  }
  return out;
}

/** 一圈（[x, y, …]）切在長方形裡面（Sutherland–Hodgman，方向不變，nonzero 填色的外圈、挖空的圈照舊） */
export function clipRing(ring: ArrayLike<number>, r: [number, number, number, number]): number[] {
  let pts: number[] = Array.from(ring);
  const edges: Array<[(x: number, y: number) => boolean, (ax: number, ay: number, bx: number, by: number) => [number, number]]> = [
    [(x) => x >= r[0], (ax, ay, bx, by) => [r[0], ay + ((by - ay) * (r[0] - ax)) / (bx - ax)]],
    [(x) => x <= r[2], (ax, ay, bx, by) => [r[2], ay + ((by - ay) * (r[2] - ax)) / (bx - ax)]],
    [(_, y) => y >= r[1], (ax, ay, bx, by) => [ax + ((bx - ax) * (r[1] - ay)) / (by - ay), r[1]]],
    [(_, y) => y <= r[3], (ax, ay, bx, by) => [ax + ((bx - ax) * (r[3] - ay)) / (by - ay), r[3]]],
  ];
  for (const [inside, cross] of edges) {
    const out: number[] = [];
    const n = pts.length / 2;
    for (let q = 0; q < n; q++) {
      const [ax, ay] = [pts[2 * q], pts[2 * q + 1]];
      const [bx, by] = [pts[(2 * q + 2) % pts.length], pts[(2 * q + 3) % pts.length]];
      const ia = inside(ax, ay);
      const ib = inside(bx, by);
      if (ia) out.push(ax, ay);
      if (ia !== ib) out.push(...cross(ax, ay, bx, by));
    }
    pts = out;
    if (pts.length < 6) return [];
  }
  return pts;
}

/** 道路的幾層（由下往上）：綠地、河面湖泊、河、溪、海岸線、小路、大路；前兩層是面（全螢幕才畫） */
const TILE_CLASSES: Array<[string, Record<string, string>]> = [
  ['green-area', { 'fill-rule': 'nonzero' }],
  ['water-area', { 'fill-rule': 'nonzero' }],
  ['water-river', {}],
  ['water-stream', {}],
  ['region-outline open coast-line', {}],
  ['street-path', {}],
  ['street-lane', {}],
  ['street-minor', {}],
  ['street-major', {}],
];
/** 面的那幾層（照 TILE_CLASSES 的順序） */
const TILE_AREAS = 2;
/** 一張圖磚每一層的資料（照 TILE_CLASSES 的順序）：面是一塊一塊（外圈、挖空的圈），線是一條一條 */
const tileKinds = (t: RadarStreetTile): [Float64Array[][], Float64Array[][], Float64Array[], Float64Array[], Float64Array[], Float64Array[], Float64Array[], Float64Array[], Float64Array[]] => [
  t.green,
  t.water,
  t.rivers,
  t.streams,
  t.coast,
  t.path,
  t.lane,
  t.minor,
  t.major,
];
/** 全螢幕拖曳時光點那幾層整層平移：移動超過畫面短邊一半的幾成才重建一次；重建時畫面外多畫幾成（滑進來用） */
const PAN_REBUILD = 0.3;
const PAN_MARGIN = 0.4;
/**
 * 拖曳中整層平移（光點、海岸線）最多移多遠（公里），再遠就照新的位置重畫：平移是把地面當平的，
 * 往東西移時北邊的方向會跟著轉（緯度越高越多），每拖 1 km 畫面角落約差 0.1 px，跟範圍大小無關；
 * 拉近時移不了多遠就重建，拉遠到幾千公里時一下就差幾百 px（v1.743 使用者說接近球體時移動只有活動會轉、地圖不會轉）
 */
export const FLAT_PAN_KM = 20;
/** 縮放、轉動停了多久才算停下來（被擋住的名稱這時才試別的位置） */
const LABEL_SETTLE_MS = 300;
/** 名稱淡出多久（跟 styles.css 的 .place-label 一樣） */
const LABEL_FADE_MS = 250;

/**
 * 水上活動的船（螢幕像素，中心在 0,0，船頭朝右）：SUP 是一塊板子、站著划槳的人；龍舟是長長的紅船身、黃色的條、龍頭、一排划槳的人
 * （顏色寫在 styles.css）
 */
const SUP_SVG =
  '<path class="wb-wake" d="M-14 2.5q-4 0 -7 1.6"/>' +
  '<path class="wb-board" d="M-11 -2.6H9q4 0 5.5 2.6Q13 2.6 9 2.6H-11q-3.5 0 -3.5 -2.6Q-14.5 -2.6 -11 -2.6Z"/>' +
  '<path class="wb-stripe" d="M-9 0H9"/>' +
  '<path class="wb-paddle" d="M-2 -9.5L6 5.5"/>' +
  '<circle class="wb-head" cx="-1" cy="-7.8" r="2.2"/>' +
  '<path class="wb-body" d="M-1 -5.6V-1"/>';
const DRAGON_SVG =
  '<path class="wb-wake" d="M-24 3q-6 0 -10 2"/>' +
  '<path class="wb-hull" d="M-22 -3.2H18Q26 -3.2 29 0Q26 3.2 18 3.2H-22Q-26 3.2 -26 0Q-26 -3.2 -22 -3.2Z"/>' +
  '<path class="wb-stripe" d="M-21 0H18"/>' +
  '<path class="wb-dragon" d="M23 -3.4q6 -3 6 -8q2 3 0 6q4 1 2 5.4Z"/>' +
  '<circle class="wb-eye" cx="25.6" cy="-7.4" r="0.9"/>' +
  '<path class="wb-tail" d="M-26 0q-4 -4 -2 -8q1 3 4 5Z"/>' +
  Array.from({ length: 6 }, (_, i) => {
    const x = -16 + i * 6;
    return `<path class="wb-paddle" d="M${x} -4.5L${x + 3} -9"/><circle class="wb-head" cx="${x}" cy="-1.2" r="1.6"/>`;
  }).join('');
/** 冒出來的東西（螢幕像素，中心在 0,0；顏色在 styles.css）：登山中心是一間小屋、足球場是橢圓的場加草皮條紋、運動中心是圓頂、星星是五角星 */
const ICON_SVG: Record<'hut' | 'stadium' | 'dome' | 'bigdome' | 'star' | 'wetland' | 'archbridge' | 'chest' | 'chestlock' | 'paw' | 'umusic' | 'uart' | 'uexhibit' | 'uyouth' | 'ushop' | 'usport' | 'ukids' | 'uanime' | 'fitbus', string> = {
  // 點亮市民大道（v1.682）：華山的運動驛站（啞鈴）、兒童遊戲場（溜滑梯）、動漫 IP 基地（有臉的小星星）
  usport: '<circle class="ud-bg" r="9"/><path class="ud-ink" d="M-4 0H4"/><rect class="ud-dumb" x="-6.6" y="-3.6" width="2.8" height="7.2" rx="0.9"/><rect class="ud-dumb" x="3.8" y="-3.6" width="2.8" height="7.2" rx="0.9"/>',
  ukids: '<circle class="ud-bg" r="9"/><path class="ud-ink" d="M-5.5 5.5V-4.5H-2.5V5.5M-5.5 -1H-2.5M-5.5 2.5H-2.5"/><path class="ud-slide" d="M-2.5 -4.5Q1.5 -3.5 2.6 0.6Q3.6 4.4 6.6 5.2"/>',
  uanime: '<circle class="ud-bg" r="9"/><path class="ud-star" d="M0 -6.6L1.9 -2.3L6.5 -1.9L3 1.2L4.1 5.8L0 3.4L-4.1 5.8L-3 1.2L-6.5 -1.9L-1.9 -2.3Z"/><circle class="ud-fill" cx="-1.4" cy="0" r="0.75"/><circle class="ud-fill" cx="1.4" cy="0" r="0.75"/>',
  // 健身小巴停著（河濱、山林徑）：車身往上移，圖案的中心在車子中間
  fitbus: `<g transform="translate(0 9)">${FITBUS_BODY}</g>`,
  // 音樂的圖示飄出小音符（v1.534）
  umusic: '<circle class="ud-bg" r="9"/><path class="ud-ink" d="M-1.5 4V-5.5L5 -7.5V2"/><ellipse class="ud-fill" cx="-3.6" cy="4.2" rx="2.6" ry="2"/><ellipse class="ud-fill" cx="2.9" cy="2.2" rx="2.6" ry="2"/>' + MUSIC_NOTES,
  uart: '<circle class="ud-bg" r="9"/><path class="ud-pal" d="M-6 2Q-8 -6 0 -6.5Q7 -6.5 6.5 -1Q6 2 3 1.5Q1 1.2 1 3.5Q1 6 -2 5.5Q-5 5 -6 2Z"/><circle class="ud-c1" cx="-3" cy="-2.6" r="1.3"/><circle class="ud-c2" cx="0.8" cy="-4" r="1.3"/><circle class="ud-c3" cx="4" cy="-2" r="1.3"/>',
  uexhibit: '<circle class="ud-bg" r="9"/><rect class="ud-frame" x="-6" y="-5" width="12" height="9.5" rx="1"/><path class="ud-mtn" d="M-4.5 3L-1.5 -1L0.8 1.6L2.4 0L4.5 3Z"/><circle class="ud-c3" cx="2.4" cy="-2.6" r="1.2"/>',
  uyouth: '<circle class="ud-bg" r="9"/><path class="ud-bub" d="M-7 -5H1.5V1H-3L-5.2 3.2V1H-7Z"/><path class="ud-bub2" d="M-1.5 -1.5H7V4.5H5.2V6.6L3 4.5H-1.5Z"/>',
  ushop: '<circle class="ud-bg" r="9"/><rect class="ud-shop" x="-5.5" y="-2.5" width="11" height="8" rx="0.6"/><path class="ud-awn" d="M-7 -2.5L-5.5 -6.5H5.5L7 -2.5Z"/><path class="ud-awn-s" d="M-3.5 -6.5L-4.2 -2.5M0 -6.5V-2.5M3.5 -6.5L4.2 -2.5"/><rect class="ud-door" x="-1.6" y="0.6" width="3.2" height="4.9"/>',
  chest: '<path class="ch-beam" d="M-8 -7L-13 -21H13L8 -7Z"/><path class="ch-lid-o" d="M-11 -6Q-12 -17 0 -18Q12 -17 11 -6Z"/><path class="ch-lid-in" d="M-8.5 -6.5Q-9 -14 0 -14.8Q9 -14 8.5 -6.5Z"/><path class="ch-gold" d="M-10.5 -4.5Q-8 -9.5 -4 -6.5Q-1 -11 3 -7Q6 -10 10.5 -4.5Z"/><circle class="ch-coin" cx="-4.5" cy="-7.5" r="1.6"/><circle class="ch-coin" cx="3" cy="-8.6" r="1.6"/><rect class="ch-box" x="-12" y="-5" width="24" height="13" rx="3"/><path class="ch-dark" d="M-11.3 3.5H11.3V5.2Q11.3 7.3 9 7.3H-9Q-11.3 7.3 -11.3 5.2Z"/><rect class="ch-trim" x="-12" y="-1.6" width="24" height="2.6"/><rect class="ch-trim" x="-2.6" y="-5" width="5.2" height="13" rx="1"/><path class="ch-gem" d="M0 -2.6L2.4 0.2L0 3L-2.4 0.2Z"/><circle class="ch-hi" cx="-0.7" cy="-0.6" r="0.6"/><path class="ch-shine" d="M-9.4 -3V1.8"/><path class="kira k1" d="M-14.0 -17.2L-13.1 -14.9L-10.8 -14.0L-13.1 -13.1L-14.0 -10.8L-14.9 -13.1L-17.2 -14.0L-14.9 -14.9Z"/><path class="kira k2" d="M13.5 -13.6L14.2 -11.7L16.1 -11.0L14.2 -10.3L13.5 -8.4L12.8 -10.3L10.9 -11.0L12.8 -11.7Z"/><path class="kira k3" d="M8.0 -23.0L8.6 -21.6L10.0 -21.0L8.6 -20.4L8.0 -19.0L7.4 -20.4L6.0 -21.0L7.4 -21.6Z"/>',
  chestlock: '<path class="ch-lid-c" d="M-12 -4Q-12 -14.5 0 -14.5Q12 -14.5 12 -4Z"/><path class="ch-lid-hi" d="M-8.5 -7Q-8 -12 -2 -12.6"/><rect class="ch-box" x="-12" y="-4" width="24" height="12" rx="3"/><path class="ch-dark" d="M-11.3 3.5H11.3V5.2Q11.3 7.3 9 7.3H-9Q-11.3 7.3 -11.3 5.2Z"/><rect class="ch-trim" x="-12" y="-5" width="24" height="2.4"/><rect class="ch-trim" x="-8.4" y="-13" width="2.6" height="21" rx="1"/><rect class="ch-trim" x="5.8" y="-13" width="2.6" height="21" rx="1"/><path class="ch-shackle" d="M-2.4 -2V-5A2.4 2.4 0 0 1 2.4 -5V-2"/><rect class="ch-lockbody" x="-4" y="-2.4" width="8" height="6.6" rx="1.6"/><circle class="ch-key" cx="0" cy="0.2" r="1"/><path class="ch-keyline" d="M0 0.6V2.6"/><path class="ch-shine" d="M-9.4 -1.6V2"/><path class="kira k2" d="M13.5 -14.4L14.2 -12.7L15.9 -12.0L14.2 -11.3L13.5 -9.6L12.8 -11.3L11.1 -12.0L12.8 -12.7Z"/>',
  paw: '<ellipse class="pw" cx="0" cy="4" rx="6.5" ry="5.5"/><ellipse class="pw" cx="-8" cy="-3" rx="2.8" ry="3.6" transform="rotate(-20 -8 -3)"/><ellipse class="pw" cx="-3" cy="-8" rx="2.8" ry="3.8" transform="rotate(-6 -3 -8)"/><ellipse class="pw" cx="3" cy="-8" rx="2.8" ry="3.8" transform="rotate(6 3 -8)"/><ellipse class="pw" cx="8" cy="-3" rx="2.8" ry="3.6" transform="rotate(20 8 -3)"/>',
  archbridge: '<path class="ic-stone" d="M-16 -3H16V6H11A6 6 0 0 0 1 6H-1A6 6 0 0 0 -11 6H-16Z"/><path class="ic-stone-line" d="M-16 0H16M-6 -3V0M6 -3V0"/><path class="ic-lamp" d="M-13 -3V-8M0 -3V-8M13 -3V-8"/><circle class="ic-lamp-top" cx="-13" cy="-9" r="1.6"/><circle class="ic-lamp-top" cx="0" cy="-9" r="1.6"/><circle class="ic-lamp-top" cx="13" cy="-9" r="1.6"/>',
  // 濕地上兩隻小鳥飛起來繞一圈再降落（v1.534）
  wetland: '<ellipse class="ic-pond" cx="0" cy="4" rx="11" ry="4.5"/><path class="ic-reed" d="M-6 4V-7M-2 4V-11M2 4V-6M6 4V-9"/><path class="ic-reed-top" d="M-6 -7l1 -3.5M-2 -11l1 -3.5M2 -6l1 -3.5M6 -9l1 -3.5"/>' + WETLAND_BIRDS,
  hut: '<path class="ic-roof" d="M-9 -1L0 -11L9 -1Z"/><path class="ic-wall" d="M-7 -1H7V7H-7Z"/><path class="ic-door" d="M-2 7V2H2V7Z"/><path class="ic-flag" d="M0 -11V-17M0 -17H5L3.5 -15L5 -13H0"/>',
  // 關渡國際足球場射門、看台波浪；花博運動中心的無障礙坡道（v1.545，hq-scenes.ts）
  stadium: SOCCER_SVG,
  dome: DOME_SVG,
  // 大巨蛋：扁扁的銀灰色金屬屋頂（屋頂接縫、頂上一圈）、深色玻璃帶、淺灰外牆的直條（v1.522 使用者說外殼改成灰色比較貼近原本的樣子；花博旗艦運動中心照舊用 dome）
  bigdome: '<ellipse class="dm-shadow" cx="0" cy="7.4" rx="16.5" ry="2.1"/><path class="dm-base" d="M-16 6.6L-15 1H15L16 6.6Z"/><path class="dm-fin" d="M-12.5 2.6V6.2M-9.5 2.6V6.4M-6.5 2.6V6.4M-3.5 2.6V6.4M-0.5 2.6V6.4M2.5 2.6V6.4M5.5 2.6V6.4M8.5 2.6V6.4M11.5 2.6V6.4M14.2 2.6V6"/><path class="dm-glass" d="M-15 1H15L15.3 2.6H-15.3Z"/><path class="dm-roof" d="M-15 1C-12 -9 12 -9 15 1Z"/><path class="dm-sh" d="M15 1C13.2 -4.2 9 -6.1 4 -6.4C8.8 -4.6 11.8 -2 12.6 1Z"/><path class="dm-hi" d="M-12.6 -0.6C-10.4 -5 -5 -6.3 -0.5 -6.5C-5.2 -5.5 -8.8 -3.4 -10.4 0.2Z"/><path class="dm-rib" d="M0 -6.5V1M-5.2 -5.9Q-6.8 -2.6 -7.6 1M5.2 -5.9Q6.8 -2.6 7.6 1M-9.6 -3.9Q-11.4 -1.6 -12.2 1M9.6 -3.9Q11.4 -1.6 12.2 1"/><path class="dm-ring" d="M-6.2 -5.1Q0 -7.6 6.2 -5.1"/>',
  star: '<path class="ic-star" d="M0 -7L2 -2.2L7 -2.2L3 0.9L4.4 5.8L0 2.9L-4.4 5.8L-3 0.9L-7 -2.2L-2 -2.2Z"/>',
};
/** 線從頭長到尾要幾毫秒 */
const REVEAL_MS = 2200;
/** 社子島分區：一區接一區亮，隔幾毫秒 */
const ZONE_STEP_MS = 450;
/** 文化網：點亮之後多久線亮、多久暈開成面 */
const NET_LINE_MS = 900;
const NET_FACE_MS = 2100;
/**
 * 市民之夜的直播派對：發亮的小水滴（使用者說星星改成水滴、再大一點）：尖的在上、圓的在下，約 20 像素高；
 * 飛多久（styles.css 的 night-fly 一樣）、店名字多大、最多寫幾家
 */
const NIGHT_DROP = 'M0 -10 C3 -5.5 6.5 -2 6.5 2 A6.5 6.5 0 0 1 -6.5 2 C-6.5 -2 -3 -5.5 0 -10 Z';
const NIGHT_DEFS =
  '<defs><radialGradient id="night-glow"><stop offset="0" stop-color="#8fe3ff" stop-opacity="0.75"/><stop offset="0.45" stop-color="#4cc3ff" stop-opacity="0.3"/><stop offset="1" stop-color="#4cc3ff" stop-opacity="0"/></radialGradient>' +
  '<linearGradient id="night-drop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6fbff"/><stop offset="0.55" stop-color="#6fd6ff"/><stop offset="1" stop-color="#1e9be6"/></linearGradient></defs>';
const NIGHT_FLY_MS = 1300;
const NIGHT_NAME_PX = 11;
const NIGHT_MAX_NAMES = 80;
/** 星星轉走要幾毫秒（flow.ts 的 HQ_STAR_MS 一樣） */
const STAR_SPIN_MS = 1100;
/** 0～1 的固定亂數（照編號，重畫一樣） */
const hash = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** 種樹的地方長幾棵（砍樹的地方多一點）、一棵接一棵隔幾毫秒；老水路的鬼影在船到之前幾毫秒浮出來（洋流總部的特效）。樹故意畫大、畫密（使用者說要強調政策，不用管比例） */
const PLANT_CUT_TREES = 22;
const PLANT_TREES = 10;
const PLANT_STAGGER_MS = 45;
/** 街道的路樹每隔幾個螢幕像素一棵、離路中線幾個螢幕像素（兩邊各一排）、往外延伸每公尺晚幾毫秒長；老水路的鬼影在船到之前幾毫秒浮出來（接近才畫） */
const ROAD_TREE_STEP = 12;
const ROAD_TREE_SIDE = 3.2;
/** 河流每幾個點固定成一段 */
const RIVER_CHUNK = 24;
const STREET_GROW_MS_PER_M = 2.4;
const CANAL_GHOST_MS = 1200;
/** 河到終點後多久拿掉（淡出 1.5 秒，多留一點） */
const RIVER_GONE_MS = 1700;
/** 固定的地標（例如洋流總部），畫成星星 */
/** 市民之夜的直播派對地點（橘色小星星）：from 是洋流總部 */
export interface RadarNightStars {
  from: { bearing: number; distanceKm: number };
  /** label 是寫在地圖上的店名（短的），rank 越大越先寫（放不下的不寫） */
  stars: Array<{ id: string; bearing: number; distanceKm: number; at: number; title: string; intro: string; office: boolean; label: string; rank: number }>;
}

export interface RadarLandmark {
  id: string;
  label: string;
  bearing: number;
  distanceKm: number;
  selected: boolean;
}

/** 回報判讀完、還沒確認放上雷達的位置（v1.683 使用者說判讀到定位直接反映到雷達上）：虛線圈＋名稱，確認後換成真的光點 */
export interface RadarPreview {
  bearing: number;
  distanceKm: number;
  label: string;
  /** 主題的小圖示（topic-icons 的 key）；分不出來是 null，畫小圓點 */
  glyph: string | null;
  /** 可以拖到正確的位置（v1.699 使用者說回報的定位直接用雷達的地圖，不用切到地圖） */
  drag?: boolean;
  /** 漂流瓶自己選的落點：裡面畫瓶子（不畫主題圖示） */
  bottle?: boolean;
  /** 可以拖的時候名稱下面那一行（沒寫是「拖到正確的位置」） */
  hint?: string;
  /** 跟別的標記同一點：[第幾個, 共幾個]，畫的時候繞著那一點錯開（2026-12-02 同一點的兩筆活動才拖得開） */
  fan?: [number, number];
}
/** 同一點的標記錯開多遠（螢幕上的像素，跟著光點大小縮放） */
const PREVIEW_FAN_PX = 18;

/** 漂流瓶可以選的範圍：丟的地方（GPS）周圍的虛線圈 */
export interface RadarPickRange {
  bearing: number;
  distanceKm: number;
  radiusKm: number;
}

/** 漂流瓶：near 看得到（遠近都直接畫出來，不模糊）；pick 走到撿得起來的距離 */
export interface RadarBottle {
  id: number;
  bearing: number;
  distanceKm: number;
  state: 'near' | 'pick';
  mine: boolean;
  picked: boolean;
  selected: boolean;
  /** 這台裝置看過內容了：畫成空瓶（v1.658 使用者說的：沒有信卷；v1.659 軟木塞也拿掉） */
  read?: boolean;
  /** 範圍內沒有瓶子時，最近那一個貼在外圈指方向，旁邊寫這段文字（例如「1.2 km」） */
  hint?: string;
}

/** 瓶子旁邊的水流（viewBox -16 -10 32 20，瓶子中心在原點、瓶底約在 y = 9）：後面一道、前面一道 */
export const WAVE_BACK = 'M-15 3.4 q2.5 -2.2 5 0 t5 0 t5 0 t5 0 t5 0';
export const WAVE_FRONT = 'M-11 8 q2.6 -2.3 5.2 0 t5.2 0 t5.2 0 t5.2 0';
/** 雷達上漂浮的瓶子最多幾個（超過就不動，效能） */
const FLOAT_MAX = 40;
/**
 * 被收藏的瓶子的標記（v1.646 使用者說地圖上只要標記被收藏，不用真的把信放進瓶子；24 小時後進到收藏才放進瓶子）：
 * 瓶子右上角一顆小愛心。雷達、地圖、汪星海上的瓶子都用這個
 */
/**
 * 瓶子裡的信卷（v1.647 使用者說瓶子統一用透明色、裡面放信卷；v1.648 畫得像一點、不綁紅帶）：
 * 牛皮紙捲成的圓筒（右邊暗、左邊亮），上端看得到一圈圈捲起來的紙，外層的紙邊斜斜繞一圈；跟瓶子一樣斜 20 度
 */
export const LETTER_SCROLL =
  '<g class="letter-in" transform="rotate(-20)">' +
  '<rect x="-1.7" y="-1.3" width="3.4" height="7.3" rx="0.5" fill="#e2bb84" stroke="#8a5a2c" stroke-width="0.45" />' +
  '<path d="M0.75 -1.1 v6.9" stroke="#c4955a" stroke-width="1" />' +
  '<path d="M-1.05 -1 v6.7" stroke="#f3dcb2" stroke-width="0.5" />' +
  '<path d="M-1.7 1.6 C-0.6 1.9 0.6 2.3 1.7 2.9" fill="none" stroke="#8a5a2c" stroke-width="0.35" />' +
  '<ellipse cx="0" cy="-1.3" rx="1.7" ry="0.6" fill="#f1d7aa" stroke="#8a5a2c" stroke-width="0.4" />' +
  '<path d="M-0.15 -1.3 a0.45 0.2 0 1 1 0.6 0.05 a0.85 0.36 0 1 1 -1.3 -0.05" fill="none" stroke="#a57240" stroke-width="0.25" />' +
  '</g>';
/** 瓶口的軟木塞（v1.649 使用者說的）：塞在瓶頸上、露出一截，牛皮色、深褐框、一道亮面；跟瓶子一樣斜 20 度 */
export const BOTTLE_CORK =
  '<g class="cork" transform="rotate(-20)"><rect x="-1.55" y="-10" width="3.1" height="3" rx="0.7" fill="#dca468" stroke="#7a4a22" stroke-width="0.45" /><path d="M-0.9 -9.2 h1.4" stroke="#f3cf9c" stroke-width="0.45" stroke-linecap="round" /></g>';
export const TAKEN_MARK =
  '<path class="taken-mark" d="M5.6 -3.4 c-1.7 -1.2 -3.1 -2.3 -3.1 -3.7 a1.55 1.55 0 0 1 3.1 -0.45 a1.55 1.55 0 0 1 3.1 0.45 c0 1.4 -1.4 2.5 -3.1 3.7 z" fill="#ef6b5f" stroke="#b8392f" stroke-width="0.6" stroke-linejoin="round" />';
/** 瓶子的形狀（中心在原點，高約 16）；汪星海上的瓶子（space.ts）也用這個 */
export const BOTTLE_PATH = 'M-1.8 -8 h3.6 v3 l2.4 3 v8.2 a1.6 1.6 0 0 1 -1.6 1.6 h-5.2 a1.6 1.6 0 0 1 -1.6 -1.6 v-8.2 l2.4 -3 z';

/** 全螢幕鋪滿時你的 GPS 位置（像 Google 地圖的藍點）：手動移動了位置時不在正中間；accuracyKm 是 GPS 誤差 */
export interface RadarYou {
  bearing: number;
  distanceKm: number;
  accuracyKm: number | null;
}

/** 搜尋到的地點（全螢幕的搜尋地址，v1.785）：id 換了才重新插一次針（針落下來的動畫） */
/** 播放規劃時在路上走的小車、小人（plan-play.ts）：turn 是往哪邊走（方位），parked 停在站的旁邊 */
export interface RadarMover {
  look: keyof typeof MOVER_SVG;
  turn: number;
  parked: boolean;
  /** 正在走：腳才動 */
  going: boolean;
  bearing: number;
  distanceKm: number;
}
export interface RadarFound {
  id: string;
  bearing: number;
  distanceKm: number;
  label: string;
}

/** 點兩下放大：兩下的間隔、相距多少內才算，放大的動畫多久 */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
const TAP_ZOOM_MS = 500;
/**
 * 雙指縮放放開時手指還在快速捏合、張開：照當時的速度繼續縮放、慢慢停下（像 Google 地圖，捏越快滑越遠）。
 * 速度是 ln(倍數)／毫秒：量放開前多久的、快過多少才滑、放開前停多久就不滑、減速快慢（總共多滑 速度 × FLING_TAU_MS）、
 * 慢到多少就停、最多多滑幾倍
 */
const FLING_SAMPLE_MS = 100;
const FLING_MIN_SPEED = 0.0015;
/** 兩根手指放開的時間差這麼短（毫秒）才算一起放開（縮放接著滑）；放開一根、另一根還按著是要拖 */
const PINCH_BOTH_MS = 150;
const FLING_IDLE_MS = 60;
const FLING_TAU_MS = 150;
const FLING_STOP_SPEED = 0.0001;
const FLING_MAX = Math.log(3);
/**
 * 單指拖曳放開時手指還在快速移動：照當時的方向、速度繼續滑、慢慢停下（像 Google 地圖，甩越快滑越遠）。
 * 速度是螢幕像素／毫秒：量放開前多久的、快過多少才滑、最快算多少（總共最多滑 速度 × PAN_TAU_MS 像素）、減速快慢、慢到多少就停
 */
const PAN_FLING_MIN = 0.3;
const PAN_FLING_MAX = 3.5;
const PAN_TAU_MS = 250;
const PAN_STOP_SPEED = 0.02;
/** 滑鼠滾輪：一格約 0.2 秒滑過去（減速快慢），連續滾會疊上去（最多先疊幾格的量）；停了多久算縮放結束 */
const WHEEL_TAU_MS = 60;
const WHEEL_MAX = 1.5;
const WHEEL_DONE_MS = 200;
/** 點在這些東西上是點它（選光點、飛到星球…），不算點兩下放大 */
const TAP_TARGETS = '.blip, .landmark, .bottle, .dog-hit, .rocket-hit, .launch-hit, .park-statue, .space-hit, .route-mark-hit, [role="button"]';

export interface RadarStyle {
  sweep: SweepStyle;
  blip: BlipStyle;
  rose: boolean;
}

const SIZE = 400;
const C = SIZE / 2;
const R = 172;
/** 定位點多大（螢幕像素，跟 Google 地圖一樣不管螢幕多大都一樣大）：白邊、藍點、方向光束多長；光束張多開（度） */
const YOU_RING_PX = 9;
/** 搜尋到的地點的針（螢幕像素）：尖端在地點上，頭的中間在 FOUND_HEAD_Y */
const FOUND_PIN = 'M0 0 C-1.6 -5 -9 -11 -9 -19 A9 9 0 1 1 9 -19 C9 -11 1.6 -5 0 0 Z';
const FOUND_HEAD_Y = -19;
const FOUND_LABEL_PX = 12;
const YOU_DOT_PX = 6;
const YOU_BEAM_PX = 42;
const YOU_BEAM_DEG = 32;
/** 雷達的大小（space.ts 畫太空用）：inner 是光點最遠擺到哪 */
export const RADAR_GEOM = { size: SIZE, c: C, r: R, inner: R - 8 };
/**
 * 雷達看得到的範圍（SVG 單位，以圓心為中心的半寬 hx、半高 hy）：平常只看圓裡面（fill = false）；
 * 全螢幕時雷達的地圖鋪滿整個長方形（fill = true，短邊的一半是 C，比例跟平常一樣），
 * space.ts、park.ts 照這個決定畫到多遠（viewReach、viewRect）；heading 是太空、中山公園那幾層跟著指北針轉了幾度（畫的時候北在上，整層再轉）
 */
export const RADAR_VIEW = { fill: false, hx: C, hy: C, heading: 0 };
/** 看得到的最遠（離圓心，SVG 單位）：平常是光點範圍（inner），鋪滿時是長方形的角 */
export const viewReach = (): number => (RADAR_VIEW.fill ? Math.hypot(RADAR_VIEW.hx, RADAR_VIEW.hy) : R - 8);
/** 看得到的方框（SVG 座標 [左, 上, 右, 下]，四周多留 m）：平常是整個正方形 */
export const viewRect = (m = 0): [number, number, number, number] =>
  RADAR_VIEW.fill ? [C - RADAR_VIEW.hx - m, C - RADAR_VIEW.hy - m, C + RADAR_VIEW.hx + m, C + RADAR_VIEW.hy + m] : [-m, -m, SIZE + m, SIZE + m];
/** 鋪滿時光點、地標離畫面邊緣至少多遠（SVG 單位），超出的貼在邊上 */
const FILL_INSET = 12;
/** 「全球」的範圍（半個地球）：再拉遠就是太空 */
export const SPACE_FROM_KM = 20040;
/** 一光年幾公里 */
export const LY_KM = 9.4607e12;
/**
 * 比這個再遠是太陽系外面（第 1 號願望，v1.582）：整個太陽系縮成一個點，畫 Kepler-22b、銀河系和附近的星系（space.ts）；
 * 海王星的軌道在這裡約剩 6 個單位
 */
export const DEEP_FROM_KM = 2e11;
export const EARTH_KM = 6371;
/** 地球表面離圓心超過這個（四分之一圈）就在另一面，看不到 */
const HORIZON_KM = (Math.PI / 2) * EARTH_KM;
/** 太空裡地球小於這個（SVG 單位）就只剩一個點（space.ts 也是這個大小以上才畫海岸線）：光點、路線、地標都不畫，也不能拖 */
export const TINY_EARTH = 10;

/**
 * 太空裡地球的半徑是光點範圍（inner）的幾成：剛超過全球時塞滿雷達（接得上全球），
 * 拉遠到 4 倍以後照真實比例（跟外圈的公里數、月球、行星的距離一致），中間照對數慢慢接過去
 */
export function globeFrac(scaleKm: number): number {
  if (scaleKm <= SPACE_FROM_KM) return 1;
  const t = Math.min(1, Math.log(scaleKm / SPACE_FROM_KM) / Math.log(4));
  return (SPACE_FROM_KM / scaleKm) ** (1 - t) * (EARTH_KM / scaleKm) ** t;
}

/** 太陽系那幾層的看法：中心是哪一顆（null 是地球、你），繞中心左右轉、往下傾斜（弧度）；toward、u：中心往那一顆移了多少（火箭飛行，space.ts） */
export interface SpaceView {
  focus: string | null;
  yaw: number;
  pitch: number;
  toward?: string;
  u?: number;
}
/** 小火箭擺在哪、多大：底在 (x, y)、每公尺 k 像素（雷達的 SVG 座標，park.ts） */
export interface TripAt {
  x: number;
  y: number;
  k: number;
}
/** 太空的畫法（space.ts）：照範圍、地球半徑、3D 的看法畫成 SVG */
export type SpaceDraw = (scaleKm: number, earthR: number, view: SpaceView) => string;
/** 傾斜最多幾度（快要從側面看） */
const MAX_PITCH = (80 * Math.PI) / 180;
const SVG_NS = 'http://www.w3.org/2000/svg';
const ROSE: Array<[string, number]> = [
  ['N', 0],
  ['E', 90],
  ['S', 180],
  ['W', 270],
];

/** 掃描一圈幾秒（buildSweep 的動畫照這個）；波紋一個圈 5 秒擴散到外圈、兩個圈相隔 2.5 秒，所以每 2.5 秒掃過一次 */
const SWEEP_SEC: Record<SweepStyle, number> = { wedge: 4, needle: 6, ripple: 2.5 };
/** 扇形的前緣在旋轉角度 +45 度的地方 */
const WEDGE_LEAD_DEG = 45;
/** 多久看一次掃描線走到哪（毫秒） */
const FLASH_TICK_MS = 40;
/** 亮環最後放大到光點的幾倍 */
const RING_GROW = 3.2;
/**
 * 掃過時的閃光（毫秒，畫在閃光層）：光點後面一團淡淡的光暈、往外擴散一圈細環；光點本身稍微變亮見 BODY_FLASH。
 * 每一段都是「掃到的瞬間最亮，接著淡掉」，一圈裡其餘時間維持原狀。
 */
const FLASH_PARTS: Array<{ sel: string; ms: number; from: Keyframe; to: Keyframe }> = [
  { sel: '.fx-glow', ms: 500, from: { opacity: 0.6, transform: 'scale(1.3)' }, to: { opacity: 0, transform: 'scale(2.2)' } },
  // 亮環畫成最後的大小（3.2 倍），從 1/3.2 放大，線才不會跟著變粗
  { sel: '.fx-ring', ms: 700, from: { opacity: 0.6, transform: `scale(${1 / RING_GROW})` }, to: { opacity: 0, transform: 'scale(1)' } },
];
/** 光點本體亮一下：分兩段（最亮、一半亮），多久回原樣 */
const BODY_FLASH = ['', 'brightness(1.25) drop-shadow(0 0 2px rgba(255, 255, 255, 0.4))', 'brightness(1.5) drop-shadow(0 0 4px rgba(255, 255, 255, 0.8))'];
const BODY_FLASH_MS = 450;
const BODY_FLASH_MS_CALM = 600;
/** 系統設定「減少動態效果」時（Windows 關掉動畫效果的電腦常見）：不放大、不擴散，只亮一下 */
const FLASH_PARTS_CALM: typeof FLASH_PARTS = [
  { sel: '.fx-glow', ms: 600, from: { opacity: 0.6, transform: 'scale(1.6)' }, to: { opacity: 0, transform: 'scale(1.6)' } },
];
/** 會動的點（汪星的狗遠遠的白點）掃到時亮一下：淡淡的光暈，比光點的閃光淡、慢一點淡掉（減少動態效果時不放大） */
const GLINT: Keyframe[] = [{ opacity: 0.5, transform: 'scale(1.2)' }, { opacity: 0, transform: 'scale(1.7)' }];
const GLINT_CALM: Keyframe[] = [{ opacity: 0.5, transform: 'scale(1.4)' }, { opacity: 0, transform: 'scale(1.4)' }];
const GLINT_MS = 900;
/**
 * 汪星的狗（data-glint="strong"）：掃到時亮一下，比一般會動的點亮一點、多一圈淡淡的亮環（樹下、拉遠也看得出來），
 * 但不刺眼：使用者要「稍微要找一下，但不能完全不亮」
 */
const GLINT_STRONG: Keyframe[] = [{ opacity: 0.6, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.9)' }];
const GLINT_STRONG_CALM: Keyframe[] = [{ opacity: 0.55, transform: 'scale(1.4)' }, { opacity: 0, transform: 'scale(1.4)' }];
const GLINT_STRONG_MS = 1100;
/** 狗的光暈多大（SVG 單位，最小、最大：拉近時整隻狗很大，光暈不跟著那麼大） */
const GLINT_STRONG_R = [2.6, 5] as const;
/** 光暈至少多大（螢幕像素；手機上白點只有 2 像素左右，光暈跟著那麼小會看不出來） */
const GLINT_MIN_PX = 2.5;

/** 光點距離小於這個像素就合成一群 */
const GROUP_PX = 12;
/**
 * 活動圖示在螢幕上多大（像素，圓點的直徑；v1.737 使用者說圖示有點大、選了 22 px）：一般 22、進行中 26，跟地圖頁一樣；
 * 電腦、手機一樣大。光點整組（圓點、底色圈、點擊範圍、名稱、閃光）照這個換算，不跟著雷達畫面放大（以前電腦全螢幕有 40 px）
 */
const BLIP_PX = 22;
const BLIP_ACTIVE_PX = 26;
/** 圓點在雷達座標裡的直徑（dot 的 r = 10） */
const BLIP_UNITS = 20;
/** 點光點旁邊多遠也算點到（光點自己的單位，圓是 10）：手指比圖示大 */
const BLIP_HIT_R = 22;
/** 標籤每行高度 */
const LINE_PX = 14;
/** 沒選到也寫的名稱（v1.917 全螢幕拉近時每個都寫）最多多寬（em，中文一個字 1），太長的寫前面幾個字加「…」；選到的照舊寫全名 */
const AUTO_LABEL_EM = 8;
/** 名稱先寫誰：進行中（營業中）的先，再來快開始的、稍後的，休息中的最後 */
const LABEL_PHASE_ORDER: Record<Phase, number> = { active: 0, soon: 1, later: 2, closed: 3 };
/** 字寬（em）：英文、數字算半個多字 */
const textEm = (s: string): number => [...s].reduce((n, c) => n + (/[\u0000-\u024f]/.test(c) ? 0.58 : 1), 0);
/** 自動寫的名稱：超過 AUTO_LABEL_EM 寬就寫前面的加「…」 */
function shortLabel(s: string): string {
  if (textEm(s) <= AUTO_LABEL_EM) return s;
  let out = '';
  let em = 0;
  for (const c of s) {
    em += textEm(c);
    if (em > AUTO_LABEL_EM - 1) break;
    out += c;
  }
  return `${out.trimEnd()}…`;
}
/** 名稱寫在光點的哪一邊 */
type LabelAt = 'above' | 'below' | 'right' | 'left';
/** 名稱寫在光點的哪裡（光點自己的單位）：上方、下方照左右位置對齊；右邊、左邊寫在光點旁邊（跟光點同高） */
function labelSpot(at: LabelAt, side: 'start' | 'middle' | 'end'): { dx: number; dy: number; anchor: 'start' | 'middle' | 'end' } {
  const anchor = at === 'right' ? 'start' : at === 'left' ? 'end' : side;
  return { anchor, dx: at === 'right' ? 13 : at === 'left' ? -13 : anchor === 'end' ? 6 : anchor === 'start' ? -6 : 0, dy: at === 'below' ? 22 : at === 'above' ? -13 : 4 };
}
/** 建好的光點記著的：樣子、大小、名稱和小字（變了才改那一個，換邊只改位置，不重做） */
interface BlipMeta {
  look: string;
  big: number;
  body: SVGGElement | null;
  halo: SVGCircleElement | null;
  haloR: number;
  badgeEl: SVGTextElement | null;
  badgeText: string;
  labelEl: SVGTextElement | null;
  labelKey: string;
  labelText: string;
  titleEl: SVGTitleElement | null;
  tip: string;
}
/** 光點的樣子（Radar.blipLook） */
interface BlipLook {
  glyph: string | null;
  tint: string | null;
  shrink: number;
  big: number;
  img: string | null;
  /** img 的畫布（店家整批畫時用） */
  pic: HTMLCanvasElement | null;
  look: string;
}

/** 距離換成半徑比例（0 = 圓心，1 = 外圈，超出範圍會大於 1），全部照比例 */
/** 雷達在螢幕上的位置（getScreenCTM）最多記住多久（Radar.screenCTM） */
const CTM_KEEP_MS = 1000;
/** Douglas-Peucker：離頭尾連線不到 tol 的點拿掉（頭尾留著） */
function simplifyPts(pts: Array<{ x: number; y: number }>, tol: number, fixed?: Uint8Array): Array<{ x: number; y: number }> {
  // fixed：一定要留的點（塗海時兩塊陸地接在一起的那條邊，兩邊留一樣的點才接得密）
  const keep = fixed ? Uint8Array.from(fixed) : new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [];
  for (let i = 1, prev = 0; i < pts.length; i++) {
    if (!keep[i]) continue;
    stack.push([prev, i]);
    prev = i;
  }
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const [ax, ay, bx, by] = [pts[a].x, pts[a].y, pts[b].x, pts[b].y];
    const len = Math.hypot(bx - ax, by - ay);
    let far = -1;
    let best = tol;
    for (let i = a + 1; i < b; i++) {
      const d = len > 1e-9 ? Math.abs((bx - ax) * (ay - pts[i].y) - (ax - pts[i].x) * (by - ay)) / len : Math.hypot(pts[i].x - ax, pts[i].y - ay);
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function radiusRatio(km: number, scaleKm: number): number {
  return km / scaleKm;
}

export function fmtKm(km: number): string {
  // 太陽系外面：光年、萬光年
  if (km >= 1e12) {
    const ly = km / LY_KM;
    if (ly >= 1e4) return `${(ly / 1e4).toFixed(ly >= 1e5 ? 0 : 1)} 萬光年`;
    return `${ly >= 10 ? Math.round(ly) : ly.toFixed(ly >= 1 ? 1 : 2)} 光年`;
  }
  // 太空：幾萬、幾億公里
  if (km >= 1e8) return `${(km / 1e8).toFixed(km >= 1e9 ? 0 : 1)} 億 km`;
  if (km >= 1e5) return `${Math.round(km / 1e4)} 萬 km`;
  if (km >= 10) return `${Math.round(km)} km`;
  // 汪星的中山公園可以放大到 1 公尺以內：100 公尺內寫公尺、公分
  if (km < 0.1) {
    const m = km * 1000;
    if (m < 1) return `${Math.round(m * 100)} cm`;
    return `${m >= 10 ? Math.round(m) : Number.isInteger(m) ? m : m.toFixed(1)} m`;
  }
  return `${Number.isInteger(km) ? km : km.toFixed(1)} km`;
}

/** 靠近左右邊緣的標籤往內對齊，避免被雷達外框切掉 */
function anchorAt(x: number): 'start' | 'middle' | 'end' {
  return x > C + R * 0.45 ? 'end' : x < C - R * 0.45 ? 'start' : 'middle';
}

/** 五角星的路徑，r 是外接圓半徑 */
function starPath(r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(rr * Math.sin(a)).toFixed(2)} ${(-rr * Math.cos(a)).toFixed(2)}`);
  }
  return `M${pts.join(' L')} Z`;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

/** 以圓心為原點、0 度朝上順時針的極座標轉成 SVG 座標 */
function polar(deg: number, r: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: C + r * Math.sin(rad), y: C - r * Math.cos(rad) };
}

/**
 * SVG 雷達：使用者在圓心，光點依方位與距離擺放。
 * 顏色全部走 CSS 變數，掃描樣式與光點形狀由主題決定。
 * heading 不為 0 時以手機朝向為上，羅盤字會跟著移動，文字維持正立。
 */
/** 合群、排名稱用的一個光點：位置（SVG 單位，全螢幕是照縮放分段算的相對位置）、是不是貼在外圈的小點 */
interface LayoutEntry {
  it: RadarItem;
  x: number;
  y: number;
  out: boolean;
}
/** 合群、名稱排好的結果：每一群（代表在第一個）、代表的名稱寫在哪（box 是離光點的方框 [左, 上, 右, 下]）、還有多久的小字 */
interface BlipLayout {
  groups: number[][];
  labels: Map<number, { text: string; at: LabelAt; anchor: 'start' | 'middle' | 'end'; box: [number, number, number, number] }>;
  badges: Map<number, [number, number, number, number]>;
}
/** 方框（SVG 單位） */
interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** 方框照格子放（排名稱時只跟附近的比，幾百家店不用兩兩比） */
class BoxGrid<T extends Box> {
  private cells = new Map<number, T[]>();
  constructor(private size: number) {}
  private span(b: Box): [number, number, number, number] {
    return [Math.floor(b.left / this.size), Math.floor(b.top / this.size), Math.floor(b.right / this.size), Math.floor(b.bottom / this.size)];
  }
  add(b: T): void {
    const [x0, y0, x1, y1] = this.span(b);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = x * 65536 + y;
        const list = this.cells.get(k);
        if (list) list.push(b);
        else this.cells.set(k, [b]);
      }
  }
  /** 有沒有跟 b 重疊、而且 ok 的 */
  hits(b: Box, ok: (q: T) => boolean = () => true): boolean {
    const [x0, y0, x1, y1] = this.span(b);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (const q of this.cells.get(x * 65536 + y) ?? []) if (q.left < b.right && b.left < q.right && q.top < b.bottom && b.top < q.bottom && ok(q)) return true;
    return false;
  }
}

/** 全螢幕的名稱照縮放分段：每 2 倍分幾段，同一段裡名稱、合群都一樣（v1.928） */
const LABEL_LEVELS = 4;

/**
 * 合群、排名稱（v1.928 使用者說回到看過的畫面名稱少了，選了「名稱只看畫面本身」）：只看光點彼此的位置，順序固定
 * （選到的 → 進行中、營業中 → 快開始 → 稍後 → 休息中，一樣的照編號），不看離正中間多近、也不看之前寫在哪，所以同樣的位置一定排出一樣的結果。
 * 疊在一起（GROUP_PX 內）合成一群，代表是順序最前面的那個，名稱加「+N」，點下去再選。
 * 選到的先寫（上方，擠不下下方），再來還有多久開始的小字佔位置，其他照順序試上方、右邊、左邊、下方（有小字的不放下方），
 * 碰到已經寫的字、別群的光點就不寫。screen：照螢幕位置排的時候（一般雷達）名稱不超出畫面、上方下方照左右位置對齊
 */
function layoutBlips(entries: LayoutEntry[], bs: number, screen: [number, number, number, number] | null): BlipLayout {
  const rank = (it: RadarItem): number => (it.selected ? -1 : LABEL_PHASE_ORDER[it.phase]);
  const sorted = [...entries].sort((a, b) => rank(a.it) - rank(b.it) || a.it.id - b.it.id);
  const gs: LayoutEntry[][] = [];
  // 合群：跟最早成群、代表在 GROUP_PX 內的那一群（代表照格子找附近的）
  const gr = GROUP_PX * bs;
  const leads = new Map<number, number[]>();
  const cellOf = (x: number, y: number): [number, number] => [Math.floor(x / gr), Math.floor(y / gr)];
  for (const e of sorted) {
    const [cx, cy] = cellOf(e.x, e.y);
    let best = -1;
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (const i of leads.get(x * 65536 + y) ?? []) if ((best < 0 || i < best) && Math.hypot(gs[i][0].x - e.x, gs[i][0].y - e.y) < gr) best = i;
    if (best >= 0) gs[best].push(e);
    else {
      const k = cx * 65536 + cy;
      const list = leads.get(k);
      if (list) list.push(gs.length);
      else leads.set(k, [gs.length]);
      gs.push([e]);
    }
  }
  const groupOf = new Map<number, number>();
  gs.forEach((g, i) => g.forEach((e) => groupOf.set(e.it.id, i)));
  const dots = new BoxGrid<Box & { g: number }>(48 * bs);
  for (const e of entries) if (!e.out) dots.add({ g: groupOf.get(e.it.id)!, left: e.x - 11 * bs, right: e.x + 11 * bs, top: e.y - 11 * bs, bottom: e.y + 11 * bs });
  const placed = new BoxGrid<Box>(48 * bs);
  const labels: BlipLayout['labels'] = new Map();
  const badges: BlipLayout['badges'] = new Map();
  const tryLabel = (g: LayoutEntry[], tries: LabelAt[]): void => {
    const lead = g[0];
    // 沒選到、自動寫的（v1.917 全螢幕拉近時）寫短的、不蓋到別的光點
    const auto = !lead.it.selected;
    const name = auto ? shortLabel(lead.it.label) : lead.it.label;
    const text = g.length > 1 ? `${name} +${g.length - 1}` : name;
    const anchor = screen ? anchorAt(lead.x) : 'middle';
    const gi = groupOf.get(lead.it.id);
    const w = textEm(text) * 12 * bs;
    const h = LINE_PX * bs;
    for (const at of tries) {
      const left = at === 'right' ? lead.x + 13 * bs : at === 'left' ? lead.x - 13 * bs - w : anchor === 'end' ? lead.x + 6 * bs - w : anchor === 'start' ? lead.x - 6 * bs : lead.x - w / 2;
      const top = at === 'below' ? lead.y + 8 * bs : at === 'above' ? lead.y - 9 * bs - h : lead.y - h / 2;
      const box = { left, right: left + w, top, bottom: top + h };
      if (screen && (box.top < screen[1] || box.bottom > screen[3])) continue;
      if (screen && auto && (box.left < screen[0] || box.right > screen[2])) continue;
      if (placed.hits(box)) continue;
      if (auto && dots.hits(box, (d) => d.g !== gi)) continue;
      placed.add(box);
      labels.set(lead.it.id, { text, at, anchor, box: [box.left - lead.x, box.top - lead.y, box.right - lead.x, box.bottom - lead.y] });
      return;
    }
  };
  const labeled = gs.filter((g) => g[0].it.showLabel);
  for (const g of labeled) if (g[0].it.selected) tryLabel(g, ['above', 'below']);
  for (const g of gs) {
    const lead = g[0];
    if (!lead.it.badge || labels.get(lead.it.id)?.at === 'below') continue;
    const w = textEm(lead.it.badge) * 10 * bs;
    placed.add({ left: lead.x - w / 2, right: lead.x + w / 2, top: lead.y + 10 * bs, bottom: lead.y + 21 * bs });
    badges.set(lead.it.id, [-w / 2, 10 * bs, w / 2, 21 * bs]);
  }
  for (const g of labeled) {
    const lead = g[0];
    if (lead.it.selected || lead.out) continue;
    tryLabel(g, lead.it.badge ? ['above', 'right', 'left'] : ['above', 'right', 'left', 'below']);
  }
  return { groups: gs.map((g) => g.map((e) => e.it.id)), labels, badges };
}

/**
 * 光點裡的小圖示先畫成圖片（v1.922 使用者說開始畫圖示之後就不順、原本只有圓點的時候很順，選了「圖示改成預先畫好的小圖片」）：
 * 每一種圖示、顏色畫一次 PNG，幾百家店共用；拖曳、縮放時瀏覽器只要貼圖片，不用每一格重畫每個圖示的線條。還沒畫好的先照舊用線條畫，畫好再重畫一次
 */
const GLYPH_IMG_PX = 96;
/** 圖示＋顏色 → 圖片網址；'' 是畫圖中，null 是畫不出來（照舊用線條） */
const glyphImgs = new Map<string, string | null>();
/** 同一張圖的畫布（店家整批畫在畫布上時貼這個，blip-canvas.ts） */
const glyphPics = new Map<string, HTMLCanvasElement>();
function glyphImage(key: string, color: string, ready: () => void): string | null {
  const k = `${key}|${color}`;
  const got = glyphImgs.get(k);
  if (got !== undefined) return got || null;
  glyphImgs.set(k, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 20 20" width="${GLYPH_IMG_PX}" height="${GLYPH_IMG_PX}"><g transform="scale(0.9)">${glyphSvg(key, color)}</g></svg>`;
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.onload = () => {
    let url = src;
    try {
      const c = document.createElement('canvas');
      c.width = c.height = GLYPH_IMG_PX;
      c.getContext('2d')!.drawImage(img, 0, 0, GLYPH_IMG_PX, GLYPH_IMG_PX);
      glyphPics.set(k, c);
      url = c.toDataURL('image/png');
    } catch {
      /* 瀏覽器不讓 SVG 畫進 canvas 再讀出來：直接用 SVG 圖片 */
    }
    glyphImgs.set(k, url);
    ready();
  };
  img.onerror = () => glyphImgs.set(k, null);
  img.src = src;
  return null;
}

/** 規劃的路線離點的地方多近算點到（螢幕像素）；兩天的路線疊在一起時差不到這麼多的都算 */
const ROUTE_TAP_PX = 14;
const ROUTE_SAME_PX = 4;
/** 站的圖示看得到的大小（圓的半徑，加一點邊）；點在圖示旁邊時要更準才算點路線 */
const BLIP_SEEN_PX = 15;
const ROUTE_BESIDE_PX = 6;
/** 一點離一條折線多遠 */
export function distToLine(at: { x: number; y: number }, pts: Array<{ x: number; y: number }>): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(at.x - a.x - dx * t, at.y - a.y - dy * t));
  }
  return best;
}

/** 兩組光點一樣嗎（照順序、每個欄位；淡的程度差不到 0.05 算一樣） */
function sameItems(a: RadarItem[], b: RadarItem[]): boolean {
  if (a.length !== b.length) return false;
  const fade = (v: number | undefined): number | undefined => (v === undefined ? v : Math.round(v * 20));
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.distanceKm !== y.distanceKm ||
      x.bearing !== y.bearing ||
      x.phase !== y.phase ||
      x.selected !== y.selected ||
      x.showLabel !== y.showLabel ||
      x.label !== y.label ||
      x.badge !== y.badge ||
      x.badgeColor !== y.badgeColor ||
      fade(x.fade) !== fade(y.fade) ||
      x.kind !== y.kind ||
      x.store !== y.store ||
      x.spot !== y.spot ||
      x.office !== y.office ||
      x.approx !== y.approx ||
      !!x.gray !== !!y.gray ||
      x.glow !== y.glow ||
      x.outside !== y.outside ||
      x.flag !== y.flag ||
      x.topic !== y.topic ||
      x.sub !== y.sub
    )
      return false;
  }
  return true;
}

/** 圖示外面的光環（drawGlow）：半徑（圓點是 10），一明一暗一次幾毫秒（跟 styles.css 的 blip-glow 一樣） */
const GLOW_R = 21;
const GLOW_MS = 2600;

export class Radar {
  /**
   * 雷達分好幾層，疊在一起：base 外框和底色、sweepBox 掃描（只放目前主題那一種，整層用 CSS 旋轉）、
   * fx 漂流瓶的霧和可撿範圍（小 SVG）、flashBox 擴散圈和掃到時的閃光（div，只動 transform、opacity）、
   * svg 主圖層（格線、道路、光點、文字，接觸控）。
   * 主圖層有一千多個元素，裡面只要有東西每一格在動，整層每一格都要重算樣式、排版、重畫（待機 CPU 兩成以上），
   * 所以會動的都搬出去；主圖層只在資料、範圍變了，或光點亮一下、閃爍換一段時才改
   */
  private readonly svg: SVGSVGElement;
  private readonly base: SVGSVGElement;
  private readonly sweepSvg: SVGSVGElement;
  /** 掃描層外面包的 div：扇形、指針轉的是它（SVG 元素的動畫 Chrome 不交給顯示晶片，div 的才會） */
  private readonly sweepBox: HTMLDivElement;
  /** 波紋的兩個圈（div）放在這個跟雷達同比例、置中的正方形裡 */
  private readonly sweepSquare: HTMLDivElement;
  private readonly fx: SVGSVGElement;
  private readonly fxLayer: SVGGElement;
  /**
   * 閃光層：掃到時的光暈、亮環用一般的 div 畫，只動 transform、opacity，整個交給顯示晶片
   * （SVG 裡的動畫每一格都要重畫整層）；square 是跟雷達同比例、置中的正方形，--u 是一個 SVG 單位幾像素
   */
  private readonly flashBox: HTMLDivElement;
  private readonly flashSquare: HTMLDivElement;
  /** 會動的點（汪星的狗遠遠的白點）掃到時的光暈：疊在主圖層上面（閃光層在主圖層下面，會被汪星的陸地、公園蓋住） */
  private readonly glintBox: HTMLDivElement;
  /**
   * 漂流瓶（漂浮的 HTML 瓶子）、圖示外面的光環（drawGlow）放在主圖上面這一層（2026-12-14 使用者發現丟在國館裡面就看不到：以前跟光點的閃光放在主圖下面，
   * 中山公園的航照、樹、草地是不透明的，整個蓋住；街道只有線，其他地方才看得到）。不擋點擊，點的是主圖上瓶子的範圍
   */
  private readonly bottleBox: HTMLDivElement;
  private readonly bottleSquare: HTMLDivElement;
  private readonly glintSquare: HTMLDivElement;
  /** 你的位置的藍點（v1.1157 使用者說地圖定位的藍點應該最上方）：疊在圖示、標題、圖釘、漂流瓶上面，不擋點擊；誤差圈、方向光束還是在主圖裡的光點下面 */
  private readonly youTop: SVGSVGElement;
  /** 店家的圓點、圖示、名稱（2026-12-27）：全螢幕、雷達上只有店家時整批畫在這張畫布上，在主圖上面，不擋點擊 */
  private readonly blipCanvas = new BlipCanvas();
  /** 畫布上面的東西：選到的那一家（亮環會動）、回報的位置、搜尋的針、播放的小車、火箭；空的地方不擋點擊 */
  private readonly top: SVGSVGElement;
  /** 用畫布時選到的那一家畫在這裡（沒用畫布時跟其他光點一起在 blipLayer） */
  private readonly selLayer: SVGGElement;
  /** 量樣子用的（blip-canvas.ts readLook）：接在文件上才讀得到 styles.css 的顏色，不顯示 */
  private readonly probe: SVGGElement;
  /** 雷達上只有店家（沒有活動、據點、規劃的站）：可以用畫布畫 */
  private onlyStores = false;
  /** 雷達的正方形幾像素 */
  private squarePx = 0;
  private resized = 0;
  /** 雷達這一塊的大小（像素）：鋪滿時換算長方形 */
  private boxPx = { w: 0, h: 0 };
  /** 全螢幕：地圖鋪滿整個長方形（不裁成圓、沒有外框） */
  private fill = false;
  /** 鋪滿時看得到的範圍變了（換方向、改視窗大小）：main.ts 重抓道路 */
  onView?: () => void;
  private flashOf = new WeakMap<SVGGElement, HTMLDivElement>();
  /** 光點在閃光層的位置、光暈大小：閃光層那一組等真的要閃才建（v1.871，台派雷達幾百家店每次重畫都先建一千多個元素會卡） */
  private flashPos = new WeakMap<SVGGElement, { x: number; y: number; r: number }>();
  /** 有沒有會閃爍的光點（進行中的活動）：沒有就不切換整個雷達的 blink class（切一次所有光點的樣式都要重算） */
  private hasBlink = false;
  /** 主圖層的瓶子 → 特效層裡同位置、同 class（顏色照舊）的那一組 */
  private fxOf = new WeakMap<SVGGElement, SVGGElement>();
  /** 掃描動畫：掃到光點的時間照它的進度算；沒有（瀏覽器不支援）就不閃 */
  private sweepClock: Animation | null = null;
  private sweepAnims: Animation[] = [];
  /** 雷達有沒有顯示（切到地圖時沒有）：ResizeObserver 更新，不用每一格量大小（量大小會逼瀏覽器每一格重新排版） */
  private shown = true;
  /** 整個被 3D 蓋住（setCovered） */
  private covered = false;
  /** 亮一下的光點本體：分兩段變暗，每一段才改一次樣式，不是每一格都改 */
  private lit: Array<{ el: SVGElement; at: number; ms: number; base: string; blur: string; level: number }> = [];
  /** 進行中的光點閃爍目前在第幾段（-1 是還沒開始） */
  private blinkStep = -1;
  private readonly blipLayer: SVGGElement;
  private readonly scaleLabels: SVGGElement;
  /** 全螢幕鋪滿時的比例尺（main.ts 給的，放在左下的按鈕上面）；沒有是 null */
  private scaleBarEl: HTMLElement | null = null;
  /** 全螢幕鋪滿、指北針轉的時候右上角的小指北針（main.ts 給的）；沒有是 null */
  private compassEl: HTMLElement | null = null;
  private readonly rings: SVGGElement;
  private readonly roseLayer: SVGGElement;
  private readonly routeLayer: SVGGElement;
  private routes: RadarRoute[] = [];
  private outline: Array<Array<{ bearing: number; distanceKm: number }>> = [];
  /** 不封閉的線（縣市交界），只畫虛線、不填色 */
  private outlineLines: Array<Array<{ bearing: number; distanceKm: number }>> = [];
  private readonly outlineLayer: SVGGElement;
  private readonly seaLayer: SVGGElement;
  private readonly electionLayer: SVGGElement;
  /** 政黨雷達點的縣市的外框（畫在地圖上面，跟著塗色的那層一起平移、縮放） */
  private readonly frameLayer: SVGGElement;
  private streets: RadarStreets | null = null;
  /** 道路從算的那一點（main.ts 的錨點）到正中間的位移（公里，東、北）：拖曳時不重算道路，只移過去 */
  private streetShift: [number, number] = [0, 0];
  /** 上次建好的道路：拖曳時只位移了，平移整層就好，超出多畫的那一圈（margin，公里）才重建 */
  private readonly streetLayer: SVGGElement;
  /** 地球上的中山公園（park.ts，跟汪星共用）：照雷達外圈的公里數畫成 SVG（北在上）；不在附近是 null */
  private parkDraw: ((scaleKm: number) => string) | null = null;
  private readonly parkLayer: SVGGElement;
  /** 捷運、輕軌路線（畫在道路上面、名稱下面） */
  private readonly metroLayer: SVGGElement;
  private metroShown: RadarMetro[] | null = null;
  private landmarks: RadarLandmark[] = [];
  /** 你在哪一顆（搭火箭到汪星就在汪星）：在汪星時點地球只是看過去（跟別的星球一樣），不會回到你在地球的位置 */
  youOn: 'earth' | 'woof' | 'kepler22b' = 'earth';
  /** 點了中山公園的銅像、停著的火箭（地球或汪星，拉近到畫出來時才點得到）：哪個世界的 */
  onStatue: ((world: 'earth' | 'woof') => void) | null = null;
  onRocket: ((world: 'earth' | 'woof') => void) | null = null;
  /** 點了九棚（或已經飛到 Kepler-22b）停著的火箭（第 4 號願望） */
  onLaunch: (() => void) | null = null;
  /** 點了汪星的狗（拉近到畫出整隻時才點得到）：哪一隻（data-dog） */
  onDog: ((id: string) => void) | null = null;
  /** 火箭飛行中畫在正中間的那一層（不跟著指北針轉） */
  private readonly tripLayer: SVGGElement;
  private bottles: RadarBottle[] = [];
  private readonly bottleLayer: SVGGElement;
  private readonly landmarkLayer: SVGGElement;
  private previews: RadarPreview[] = [];
  private pickRange: RadarPickRange | null = null;
  private previewsKey = '';
  private readonly previewLayer: SVGGElement;
  private readonly placeLabelLayer: SVGGElement;
  /** 拖回報的位置：放開時告訴外面拖到哪（第幾個、方位、距離） */
  onPreviewDrag: ((i: number, at: { bearing: number; distanceKm: number }) => void) | null = null;
  /** 點一下雷達的空白處（不是光點、星星、瓶子…）：哪個方位、多遠（補充資料標位置時用） */
  onEmptyTap: ((at: { bearing: number; distanceKm: number }) => void) | null = null;
  /** 點到規劃的路線（2026-12-25 使用者說直接在地圖點路線切換哪一天）：點的地方有哪幾天的路線，近的在前面；回傳 true 是處理了，不算點空白處 */
  onRouteTap: ((days: number[]) => boolean) | null = null;
  /** 剛點到路線：接著來的 click 不要再選到旁邊的站 */
  private routeTapped = false;
  /** 太空裡點空白的地方（點在正中間那顆星球上也算）：離雷達正中間的方位、距離（v1.819 在汪星上選瞬間移動的地方） */
  onSpaceTap: ((at: { bearing: number; distanceKm: number }) => void) | null = null;
  private pinDrag: { id: number; i: number; g: SVGGElement; at: { x: number; y: number } | null } | null = null;
  private scaleKm = 5;
  /** 太空（比全球再遠）的畫法；還沒載入是 null */
  private spaceDraw: SpaceDraw | null = null;
  private spaceBodyKm: ((key: string) => number) | null = null;
  private readonly spaceLayer: SVGGElement;
  /** 太陽系那幾層的 3D 看法：拖曳繞中心轉、點星球換中心 */
  private spaceView: SpaceView = { focus: null, yaw: 0, pitch: 0 };
  /** 看法變了、拉回地球時通知外面（「地圖」按鈕要不要顯示） */
  onSpaceMove: (() => void) | null = null;
  /** 點了車掃的中間點：打開那條車掃的時間表 */
  onRoute: ((id: string) => void) | null = null;
  /** 洋流號：路線在畫面上的折線（SVG 座標，cum 是每一點走了多遠）和船，每一格畫面照現在的時間擺；往哪邊開記在 boatLeft（重畫時接著用） */
  private boatTracks: Array<{ id: string; g: SVGGElement; flip: SVGGElement; xs: Float64Array; ys: Float64Array; cum: Float64Array; voyage?: number; bus?: { start: number; stopAt: number[]; driveMs: number; stopEls: Element[] }; ride?: { start: number; lap: number; loop?: boolean }; scale?: number }> = [];
  /** 河流：畫面上的折線（cum 是每一點走了多遠）、每一點往左的法線和半寬（SVG 單位）、畫到哪（at，沒變就不重畫） */
  private riverTracks: Array<{ xs: Float64Array; ys: Float64Array; nx: Float64Array; ny: Float64Array; hw: Float64Array; cum: Float64Array; voyage: number; at: number; g: SVGGElement; tip: SVGPathElement[]; chunkStart: number; chunkEnd: number; riverOut?: number }> = [];
  private readonly boatLeft = new Map<string, boolean>();
  private boatFrame = 0;
  /** 拉遠了：一直動的停下來（健身小巴停在第一站） */
  private motionFar = false;
  /** 洋流總部滑鼠介紹的感應圈：還沒到時間的（armHits 照時間打開） */
  private hitPending: Array<{ el: SVGElement; at: number }> = [];
  private hitTimer = 0;
  private readonly stack: HTMLDivElement;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  /** 單指拖曳移動位置：按下的位置、上一次的位置、是不是已經開始拖（移動超過幾像素才算，免得點光點時不小心移動） */
  private panStart: { x: number; y: number } | null = null;
  private panLast: { x: number; y: number } | null = null;
  private panning = false;
  /** 剛拖完：放開時瀏覽器還會送一個 click，不要當成點光點 */
  private justPanned = false;
  /** 最近 FLING_SAMPLE_MS 拖到哪（螢幕像素），放開時算速度；放開後繼續滑（requestAnimationFrame 的編號） */
  private panTrail: Array<{ t: number; x: number; y: number }> = [];
  private panFling = 0;
  /** 點兩下放大的動畫（requestAnimationFrame 的編號） */
  private tapZoom = 0;
  private you: RadarYou | null = null;
  private youKey = '';
  private readonly youLayer: SVGGElement;
  private found: RadarFound | null = null;
  private foundKey = '';
  private readonly foundLayer: SVGGElement;
  private mover: RadarMover | null = null;
  private readonly moverLayer: SVGGElement;
  private heading = 0;
  private items: RadarItem[] = [];
  private style: RadarStyle = { sweep: 'wedge', blip: 'dot', rose: false };
  private drawFrame = 0;
  /** 上次畫的內容，沒變就不重畫 */
  /** 上次畫的車掃路線（轉成文字）；null 是還沒畫過，第一次一定畫 */
  private itemsKey: string | null = null;
  private bottlesKey = '';
  private landmarksKey = '';
  /** 要在掃到時閃一下的節點，at 是一圈裡第幾毫秒被掃到；重畫後重新收集 */
  private flashTargets: Array<{ g: SVGGElement; at: number }> = [];
  private flashDirty = true;
  /** 上一格畫面時掃描線在一圈裡的第幾毫秒；-1 代表重新開始算 */
  private lastSweepMs = -1;
  private readonly calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  /**
   * onZoom(factor, done)：雙指捏合或滑鼠滾輪，factor > 1 代表拉遠（範圍變大）；
   * done = true 表示手勢結束。
   * onPan(bearing, km, done)：單指（或滑鼠）拖曳，中心要往 bearing 方向（0 = 北）移動 km 公里；done = true 表示放開
   */
  constructor(
    container: HTMLElement,
    onSelect: (id: number, group: number[]) => void,
    onZoom?: (factor: number, done: boolean) => void,
    onLandmark?: (id: string) => void,
    onBottle?: (id: number) => void,
    private readonly onPan?: (bearing: number, km: number, done: boolean) => void,
  ) {
    const layer = (cls: string): SVGSVGElement => el('svg', { viewBox: `0 0 ${SIZE} ${SIZE}`, class: cls, 'aria-hidden': 'true' }) as SVGSVGElement;
    this.base = layer('radar radar-layer radar-base');
    this.base.innerHTML = `
      <defs>
        <radialGradient id="rg-face" cx="50%" cy="50%" r="50%">
          <stop offset="0" class="face-stop-1" />
          <stop offset="1" class="face-stop-2" />
        </radialGradient>
        <radialGradient id="rg-face-fill" gradientUnits="userSpaceOnUse" cx="${C}" cy="${C}" r="${R}">
          <stop offset="0" class="face-stop-1" />
          <stop offset="1" class="face-stop-2" />
        </radialGradient>
      </defs>
      <rect class="face-fill" fill="url(#rg-face-fill)" />
      <circle class="bezel" cx="${C}" cy="${C}" r="${R + 16}" />
      <circle class="face" cx="${C}" cy="${C}" r="${R}" fill="url(#rg-face)" />`;
    this.sweepSvg = layer('radar radar-sweep');
    this.sweepBox = document.createElement('div');
    this.sweepBox.className = 'radar-layer radar-sweep-box';
    this.sweepSquare = document.createElement('div');
    this.sweepSquare.className = 'radar-square';
    this.sweepBox.append(this.sweepSvg, this.sweepSquare);
    this.fx = layer('radar radar-layer radar-fx');
    this.flashBox = document.createElement('div');
    this.flashBox.className = 'radar radar-layer radar-flashes';
    this.flashSquare = document.createElement('div');
    this.flashSquare.className = 'radar-square radar-flash-square';
    this.flashBox.appendChild(this.flashSquare);
    this.glintBox = document.createElement('div');
    this.glintBox.className = 'radar radar-layer radar-flashes';
    this.glintSquare = document.createElement('div');
    this.glintSquare.className = 'radar-square radar-flash-square';
    this.glintBox.appendChild(this.glintSquare);
    this.bottleBox = document.createElement('div');
    this.bottleBox.className = 'radar radar-layer radar-flashes';
    this.bottleSquare = document.createElement('div');
    this.bottleSquare.className = 'radar-square radar-flash-square';
    this.bottleBox.appendChild(this.bottleSquare);
    this.youTop = layer('radar radar-layer radar-you');
    this.fxLayer = el('g', { class: 'fx' }) as SVGGElement;
    this.fx.appendChild(this.fxLayer);
    this.svg = el('svg', { viewBox: `0 0 ${SIZE} ${SIZE}`, class: 'radar radar-main', role: 'img', 'aria-label': '雷達畫面' });
    this.svg.innerHTML = `
      <defs>
        <clipPath id="rg-clip"><circle cx="${C}" cy="${C}" r="${R}" /></clipPath>
        <radialGradient id="rg-you-beam" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${YOU_BEAM_PX}">
          <stop offset="0" class="you-beam-stop-1" />
          <stop offset="1" class="you-beam-stop-2" />
        </radialGradient>
      </defs>
      <g class="grid">
        <g class="rings"></g>
        <circle cx="${C}" cy="${C}" r="${R}" class="outer" />
        <line x1="${C}" y1="${C - R}" x2="${C}" y2="${C + R}" />
        <line x1="${C - R}" y1="${C}" x2="${C + R}" y2="${C}" />
      </g>
      <!-- 全螢幕塗的海（v1.757）：在道路、河湖下面 -->
      <g class="sea" clip-path="url(#rg-clip)"></g>
      <!-- 政黨雷達（v1.862）：各鄉鎮市區塗得票最高的政黨的顏色，在道路下面 -->
      <g class="election" clip-path="url(#rg-clip)"></g>
      <g class="streets" clip-path="url(#rg-clip)"><g></g></g>
      <g class="metro" clip-path="url(#rg-clip)"><g></g></g>
      <g class="park" clip-path="url(#rg-clip)"></g>
      <g class="scale-labels"></g>
      <g class="outline" clip-path="url(#rg-clip)"></g>
      <g class="county-frame" clip-path="url(#rg-clip)"></g>
      <!-- 地名、路名、地標（全螢幕）：光點、車掃下面；每次重畫都重新排，避開光點和它下面的字（v1.700） -->
      <g class="place-labels"></g>
      <g class="space" clip-path="url(#rg-clip)"></g>
      <g class="routes" clip-path="url(#rg-clip)"></g>
      <g class="bottles"></g>
      <circle class="me" cx="${C}" cy="${C}" r="5" />
      <g class="you"></g>
      <g class="blips"></g>
      <!-- 地標（星星）放在光點上面，疊在一起時也點得到 -->
      <g class="landmarks"></g>
      <g class="rose"></g>
    `;
    this.top = layer('radar radar-layer radar-top');
    this.top.innerHTML = `
      <g class="probe" style="display:none"></g>
      <g class="sel-blip"></g>
      <!-- 回報的位置在光點上面（v1.699 可以拖：疊在星星、光點上也拖得到；不能拖的不擋點擊） -->
      <g class="previews"></g>
      <!-- 搜尋到的地點（v1.785）：插一根針，在最上面 -->
      <g class="found"></g>
      <!-- 播放規劃時在路上走的小車、小人（2026-12-23） -->
      <g class="mover"></g>
      <g class="trip"></g>
    `;
    this.selLayer = this.top.querySelector('.sel-blip') as SVGGElement;
    this.probe = this.top.querySelector('.probe') as SVGGElement;
    this.blipLayer = this.svg.querySelector('.blips') as SVGGElement;
    this.scaleLabels = this.svg.querySelector('.scale-labels') as SVGGElement;
    this.rings = this.svg.querySelector('.rings') as SVGGElement;
    this.roseLayer = this.svg.querySelector('.rose') as SVGGElement;
    this.routeLayer = this.svg.querySelector('.routes') as SVGGElement;
    this.routeLayer.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<SVGElement>('.route-marks')?.dataset.route;
      if (id) this.onRoute?.(id);
    });
    this.outlineLayer = this.svg.querySelector('.outline') as SVGGElement;
    this.seaLayer = this.svg.querySelector('.sea') as SVGGElement;
    this.electionLayer = this.svg.querySelector('.election') as SVGGElement;
    this.frameLayer = this.svg.querySelector('.county-frame') as SVGGElement;
    this.spaceLayer = this.svg.querySelector('.space') as SVGGElement;
    // 裡面再一層：拖曳時平移這一層，裁切的圓（外面那層）不跟著動
    this.streetLayer = this.svg.querySelector('.streets > g') as SVGGElement;
    this.parkLayer = this.svg.querySelector('.park') as SVGGElement;
    this.metroLayer = this.svg.querySelector('.metro > g') as SVGGElement;
    this.tripLayer = this.top.querySelector('.trip') as SVGGElement;
    this.landmarkLayer = this.svg.querySelector('.landmarks') as SVGGElement;
    this.previewLayer = this.top.querySelector('.previews') as SVGGElement;
    this.placeLabelLayer = this.svg.querySelector('.place-labels') as SVGGElement;
    // 拖回報的位置：按在可以拖的標記上就不拖雷達（不往上傳），放開時換算成方位、距離
    this.previewLayer.addEventListener('pointerdown', (e) => {
      let g = (e.target as Element).closest<SVGGElement>('.preview-pin.drag');
      if (!g || (e.pointerType === 'mouse' && e.button !== 0)) return;
      // 抓離手指最近的那個：兩個標記靠得近時，後畫的那個的按鈕範圍、名稱會蓋住先畫的（2026-12-02 使用者說第二筆移不動）
      const at = this.svgPoint(e.clientX, e.clientY);
      if (at) {
        let best = Infinity;
        for (const c of this.previewLayer.querySelectorAll<SVGGElement>('.preview-pin.drag')) {
          const d = Math.hypot(Number(c.dataset.x) - at.x, Number(c.dataset.y) - at.y);
          if (d < best) {
            best = d;
            g = c;
          }
        }
      }
      e.stopPropagation();
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      g.classList.add('dragging');
      this.pinDrag = { id: e.pointerId, i: Number(g.dataset.i), g, at: null };
    });
    this.previewLayer.addEventListener('pointermove', (e) => {
      const d = this.pinDrag;
      if (!d || e.pointerId !== d.id) return;
      const p = this.svgPoint(e.clientX, e.clientY);
      if (!p) return;
      d.at = p;
      d.g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${d.g.dataset.s ?? 1})`);
    });
    // 放開：換算成方位、距離交給 main.ts；pointercancel（瀏覽器收走了手勢）、捕捉不見了也照最後拖到的地方放（v1.844：以前放回原處，看起來像跳走）
    const endPinDrag = (e: PointerEvent): void => {
      const d = this.pinDrag;
      if (!d || e.pointerId !== d.id) return;
      this.pinDrag = null;
      d.g.classList.remove('dragging');
      const at = d.at ? this.geoOf(d.at) : null;
      if (at) this.onPreviewDrag?.(d.i, at);
      else this.draw();
    };
    this.previewLayer.addEventListener('pointerup', endPinDrag);
    this.previewLayer.addEventListener('pointercancel', endPinDrag);
    this.previewLayer.addEventListener('lostpointercapture', endPinDrag);
    this.youLayer = this.svg.querySelector('.you') as SVGGElement;
    this.foundLayer = this.top.querySelector('.found') as SVGGElement;
    this.moverLayer = this.top.querySelector('.mover') as SVGGElement;
    this.bottleLayer = this.svg.querySelector('.bottles') as SVGGElement;
    this.bottleLayer.addEventListener('click', (e) => {
      const g = (e.target as Element).closest('.bottle') as SVGGElement | null;
      if (g?.dataset.id) onBottle?.(Number(g.dataset.id));
    });
    this.landmarkLayer.addEventListener('click', (e) => {
      const g = (e.target as Element).closest('.landmark') as SVGGElement | null;
      if (g?.dataset.id) onLandmark?.(g.dataset.id);
    });
    /** 點到中山公園的銅像、停著的火箭、汪星的小狗了沒（點到就交給 main.ts） */
    const parkTap = (e: Event, world: 'earth' | 'woof'): boolean => {
      const t = e.target as Element;
      const dog = t.closest('.dog-hit') ? (t.closest('.woof-dog') as SVGGElement | null)?.dataset.dog : undefined;
      if (dog) this.onDog?.(dog);
      else if (t.closest('.launch-hit')) this.onLaunch?.();
      else if (t.closest('.rocket-hit')) this.onRocket?.(world);
      else if (t.closest('.park-statue')) this.onStatue?.(world);
      else return false;
      return true;
    };
    // 太空：點星球飛過去（剛拖完放開的那一下不算）；汪星上的中山公園銅像、火箭
    this.spaceLayer.addEventListener('click', (e) => {
      if (parkTap(e, 'woof')) return;
      // 漂到汪星海上的漂流瓶
      const bottle = (e.target as Element).closest<SVGGElement>('.woof-bottle')?.dataset.id;
      if (bottle && !this.justPanned) {
        onBottle?.(Number(bottle));
        return;
      }
      const g = (e.target as Element).closest('.space-hit') as SVGGElement | null;
      if (g?.dataset.body && !this.justPanned) this.focusOn(g.dataset.body);
    });
    this.parkLayer.addEventListener('click', (e) => parkTap(e, 'earth'));
    for (const [letter, deg] of ROSE) {
      const t = el('text', { class: `rose-letter rose-${letter.toLowerCase()}`, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'data-deg': deg });
      t.textContent = letter;
      this.roseLayer.appendChild(t);
    }
    this.blipLayer.addEventListener('click', (e) => {
      const g = (e.target as Element).closest('.blip') as SVGGElement | null;
      if (g?.dataset.id) onSelect(Number(g.dataset.id), (g.dataset.group ?? '').split(',').map(Number).filter(Boolean));
    });
    const stack = document.createElement('div');
    stack.className = 'radar-stack';
    this.stack = stack;
    if (onZoom) this.wireZoom(onZoom);
    // 店家畫在畫布上時沒有元素可以點：照點的位置自己找是哪一家（店家在主圖所有東西的上面，所以先看店家）
    this.svg.addEventListener(
      'click',
      (e) => {
        if (this.justPanned || this.routeTapped) return;
        const h = this.storeAt(e.clientX, e.clientY);
        if (!h) return;
        e.stopPropagation();
        onSelect(h.id, h.ids);
      },
      true,
    );
    // 滑鼠移到店家上：手指的游標、名稱（跟以前一樣）
    this.svg.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.blipCanvas.on) return;
      const h = e.buttons ? null : this.storeAt(e.clientX, e.clientY);
      this.svg.style.cursor = h ? 'pointer' : '';
      if (stack.title !== (h?.tip ?? '')) stack.title = h?.tip ?? '';
    });
    stack.append(this.base, this.sweepBox, this.fx, this.flashBox, this.svg, this.blipCanvas.el, this.top, this.bottleBox, this.glintBox, this.youTop);
    container.appendChild(stack);
    // 字型晚一點才載好：名稱的小圖重做
    void document.fonts?.ready.then(() => {
      this.blipCanvas.reset();
      this.draw();
    });
    new ResizeObserver(([e]) => {
      const { width: w, height: h } = e.contentRect;
      this.shown = w > 0;
      // SVG 照比例縮放、置中（viewBox 是正方形；鋪滿時 viewBox 往長邊延伸，中間的正方形還是在一樣的地方）：閃光層的正方形跟著對齊
      const size = Math.min(w, h);
      for (const sq of [this.flashSquare, this.bottleSquare, this.glintSquare, this.sweepSquare]) {
        Object.assign(sq.style, { width: `${size}px`, height: `${size}px`, left: `${(w - size) / 2}px`, top: `${(h - size) / 2}px` });
        sq.style.setProperty('--u', `${size / SIZE}px`);
      }
      this.boxPx = { w, h };
      const was = this.squarePx;
      this.squarePx = size;
      this.ctm = null;
      const [hx, hy] = [RADAR_VIEW.hx, RADAR_VIEW.hy];
      this.measureView();
      const moved = Math.abs(hx - RADAR_VIEW.hx) > 1 || Math.abs(hy - RADAR_VIEW.hy) > 1;
      // 鋪滿時長方形變了：viewBox、掃描、光點擺到哪都要重算
      if (this.fill && moved) {
        this.applyView();
        this.onView?.();
      } else if (size > 0 && was > 0 && Math.abs(size - was) > 1) {
        // 圖示、字是照螢幕像素畫的：下面的卡片變高變矮、雷達跟著變大小，停下來就照新的大小重畫（2026-12-23，以前要等內容變了才重畫）
        window.clearTimeout(this.resized);
        this.resized = window.setTimeout(() => this.draw(), 80);
      }
    }).observe(stack);
    this.setStyle(this.style);
    this.setScale(this.scaleKm);
    this.placeRose();
    // 每 40 毫秒看一次掃到哪（閃光最多晚 0.04 秒，看不出來）：用 requestAnimationFrame 的話，
    // 就算畫面沒變也逼瀏覽器每一格準備一次畫面；背景分頁時瀏覽器會自己放慢
    window.setInterval(this.tickFlash, FLASH_TICK_MS);
  }

  /** 3D 打開、關掉：蓋住的時候掃描、閃光都停（一直動的話手機每一格都要重畫看不到的雷達，3D 就一頓一頓的） */
  setCovered(on: boolean): void {
    this.covered = on;
    for (const a of this.sweepAnims) on ? a.pause() : a.play();
  }

  setStyle(s: RadarStyle): void {
    this.style = s;
    const cls = `radar sweep-${s.sweep} blip-${s.blip}${s.rose ? ' has-rose' : ''}`;
    const live = this.svg.classList.contains('heading-live');
    this.svg.setAttribute('class', `${cls} radar-main${live ? ' heading-live' : ''}`);
    this.top.setAttribute('class', `${cls} radar-layer radar-top`);
    // 主題換了：店家的小圖照新的顏色重做
    this.blipCanvas.reset();
    this.base.setAttribute('class', `${cls} radar-layer radar-base`);
    this.sweepSvg.setAttribute('class', `${cls} radar-sweep`);
    this.fx.setAttribute('class', `${cls} radar-layer radar-fx`);
    this.flashBox.setAttribute('class', `${cls} radar-layer radar-flashes`);
    this.glintBox.setAttribute('class', `${cls} radar-layer radar-flashes`);
    this.bottleBox.setAttribute('class', `${cls} radar-layer radar-flashes`);
    this.buildSweep();
    this.lastSweepMs = -1;
    this.blinkStep = -1;
    this.draw();
  }

  /**
   * 全螢幕：雷達的地圖鋪滿整個長方形（不裁成圓、沒有外框），只留地圖和光點（距離圈、掃描線不畫，styles.css；看比例尺）；
   * 範圍外、還在畫面裡的光點畫在真的位置，畫面外的不畫
   */
  setFill(on: boolean): void {
    if (on === this.fill) return;
    this.fill = on;
    RADAR_VIEW.fill = on;
    this.stack.classList.toggle('fill', on);
    this.placeCompass();
    this.measureView();
    this.applyView();
    // 光點換成（或換回）有小圖示的
    this.draw();
  }

  /** 鋪滿了沒（main.ts：範圍外的光點照真的位置畫） */
  get filling(): boolean {
    return this.fill;
  }

  /** 看得到的最遠是範圍的幾倍（main.ts 抓道路用）：平常是 1 */
  get reach(): number {
    return viewReach() / (R - 8);
  }

  /** 照雷達這一塊的長寬比算看得到的範圍：短邊的一半是 C（跟平常的正方形一樣大） */
  private measureView(): void {
    const { w, h } = this.boxPx;
    if (w <= 0 || h <= 0) return;
    [RADAR_VIEW.hx, RADAR_VIEW.hy] = w >= h ? [(C * w) / h, C] : [C, (C * h) / w];
  }

  /** 換 viewBox（每一層一樣）、圓形裁切、底色、掃描，重畫 */
  private applyView(): void {
    const [x0, y0, x1, y1] = viewRect();
    const vb = `${x0.toFixed(1)} ${y0.toFixed(1)} ${(x1 - x0).toFixed(1)} ${(y1 - y0).toFixed(1)}`;
    for (const s of [this.base, this.sweepSvg, this.fx, this.svg, this.top, this.youTop]) s.setAttribute('viewBox', vb);
    this.svg.querySelector('#rg-clip circle')?.setAttribute('r', String(this.fill ? 100000 : R));
    const face = this.base.querySelector('.face-fill');
    if (face) for (const [k, v] of Object.entries({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 })) face.setAttribute(k, v.toFixed(1));
    this.base.querySelector('#rg-face-fill')?.setAttribute('r', viewReach().toFixed(1));
    this.buildSweep();
    this.lastSweepMs = -1;
    this.draw();
  }

  /**
   * 這個方向的光點最遠擺到哪（SVG 單位，離圓心）：平常是光點範圍（圓），鋪滿時是長方形的邊往內 inset
   * （inset 是負的就是畫到邊外面一點，給線條用）
   */
  private edgeR(angleDeg: number, inset = FILL_INSET): number {
    // 太空裡光點都在地球上（另一面的 ratio 是 2）：照圓
    if (!this.fill || this.inSpace) return R - 8;
    const a = (angleDeg * Math.PI) / 180;
    const [sx, sy] = [Math.abs(Math.sin(a)), Math.abs(Math.cos(a))];
    const [hx, hy] = [RADAR_VIEW.hx - inset, RADAR_VIEW.hy - inset];
    return Math.min(sx > 1e-9 ? hx / sx : Infinity, sy > 1e-9 ? hy / sy : Infinity);
  }

  /** 右上角的小指北針（main.ts 的 #mini-compass，裡面的 .mini-needle 跟著轉） */
  setCompass(el: HTMLElement): void {
    this.compassEl = el;
    this.placeCompass();
  }

  /** 小指北針：全螢幕鋪滿、指北針轉的時候才出現，針轉到北邊（手機朝東時北在左邊） */
  private placeCompass(): void {
    const el = this.compassEl;
    if (!el) return;
    el.hidden = !this.fill || !this.svg.classList.contains('heading-live');
    if (!el.hidden) el.querySelector<SVGGElement>('.mini-needle')?.setAttribute('transform', `rotate(${(-this.heading).toFixed(1)})`);
  }

  /** 全螢幕鋪滿時的比例尺放在哪（main.ts 的 #scale-bar，裡面的 span 寫距離） */
  setScaleBar(el: HTMLElement): void {
    this.scaleBarEl = el;
    this.drawScaleBar();
  }

  /**
   * 全螢幕鋪滿時的比例尺（距離圈、掃描線拿掉了，看這個知道多遠）：最長約 70 像素，取 1、2、5 開頭的整數距離。
   * 看整顆地球、太陽系時不畫（球面上各處比例不一樣）；中心換到汪星照比例畫
   */
  private drawScaleBar(): void {
    const bar = this.scaleBarEl;
    if (!bar) return;
    bar.hidden = !this.fill || !this.squarePx || (this.inSpace && this.spaceView.focus === null);
    if (bar.hidden) return;
    const pxPerKm = this.pxPerKm();
    const km = this.scaleBarKm();
    bar.style.width = `${(km * pxPerKm).toFixed(1)}px`;
    const label = bar.firstElementChild ?? bar.appendChild(document.createElement('span'));
    label.textContent = fmtKm(km);
  }

  /** 掃描線、波紋畫多長：平常到外圈，鋪滿時到畫面的角 */
  private get sweepR(): number {
    return this.fill ? viewReach() + 4 : R;
  }

  /**
   * 只建目前主題的那一種掃描。扇形、指針整層一起轉（CSS transform 交給顯示晶片，不用重畫）；
   * 波紋是兩個圈（div）放大、變淡，一個晚半圈：線跟著圈放大變粗（同時越來越淡），像水波擴散
   */
  private buildSweep(): void {
    for (const a of this.sweepAnims) a.cancel();
    this.sweepAnims = [];
    this.sweepClock = null;
    const svg = this.sweepSvg;
    const sweep = this.style.sweep;
    const period = SWEEP_SEC[sweep] * 1000;
    this.sweepSquare.replaceChildren();
    // 鋪滿時畫到畫面的角（比外圈長）
    const sr = this.sweepR;
    if (sweep === 'ripple') {
      svg.replaceChildren();
      for (let i = 0; i < 2; i++) {
        const ring = document.createElement('span');
        ring.className = 'ripple';
        Object.assign(ring.style, { left: `calc(${C - sr} * var(--u))`, top: `calc(${C - sr} * var(--u))`, width: `calc(${2 * sr} * var(--u))`, height: `calc(${2 * sr} * var(--u))` });
        this.sweepSquare.appendChild(ring);
      }
    } else if (sweep === 'needle') {
      svg.innerHTML = `<g class="sweep-needle"><line x1="${C}" y1="${C}" x2="${C}" y2="${(C - sr + 6).toFixed(1)}" /><circle cx="${C}" cy="${(C - R + 14).toFixed(1)}" r="4" /></g>`;
    } else {
      const end = polar(45, sr);
      svg.innerHTML = `
        <defs>
          <linearGradient id="rg-sweep" gradientUnits="userSpaceOnUse" x1="${C}" y1="${C}" x2="${(C + sr).toFixed(1)}" y2="${(C - sr).toFixed(1)}">
            <stop offset="0" class="sweep-stop-1" />
            <stop offset="1" class="sweep-stop-2" />
          </linearGradient>
        </defs>
        <path class="sweep-wedge" fill="url(#rg-sweep)" d="M ${C} ${C} L ${C} ${(C - sr).toFixed(2)} A ${sr.toFixed(2)} ${sr.toFixed(2)} 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)} Z" />`;
    }
    if (typeof this.sweepBox.animate !== 'function') return;
    if (sweep === 'ripple') {
      // 波紋一個圈擴散到外圈要兩倍的 SWEEP_SEC，兩個圈差半圈，所以每 SWEEP_SEC 秒掃過一次
      const grow = [
        { transform: 'scale(0)', opacity: 0.7 },
        { transform: 'scale(1)', opacity: 0 },
      ];
      this.sweepAnims = [...this.sweepSquare.children].map((c, i) => c.animate(grow, { duration: period * 2, iterations: Infinity, iterationStart: i * 0.5 }));
    } else {
      this.sweepAnims = [this.sweepBox.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: period, iterations: Infinity })];
    }
    this.sweepClock = this.sweepAnims[0] ?? null;
    if (this.covered) for (const a of this.sweepAnims) a.pause();
  }

  private wireZoom(onZoom: (factor: number, done: boolean) => void): void {
    const svg = this.svg;
    const dist = (): number => {
      const [a, b] = [...this.pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    // 網頁版用滑鼠拖曳時不要選到雷達上的字（公里數），選到之後瀏覽器會改成拖那段字，雷達就拖不動
    svg.addEventListener('dragstart', (e) => e.preventDefault());
    // 點兩下放大（像 Google 地圖；手機、滑鼠都可以）：這次按下的時間、有沒有用到兩根手指，上一次短短點一下在哪
    let downAt = 0;
    let multi = false;
    // 兩根手指放開一根、剩下那根接著拖（v1.733 使用者說放掉一根就不能移動了）：放開時可以繼續滑
    let resumed = false;
    // 放開第一根手指時還在快速縮放：等第二根也很快放開（PINCH_BOTH_MS 內、沒怎麼動）才接著縮放滑行，不然剩下那根是要拖
    let pinchFling: { v: number; t: number; x: number; y: number } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;
    // 雙指縮放到現在縮了多少（ln），最近 FLING_SAMPLE_MS 的紀錄拿來算放開時的速度
    let pinchLog = 0;
    // 兩根手指中間上一次在哪（螢幕像素）：兩根手指一起移動時地圖跟著走（v1.732 使用者說兩根手指縮放時也能移動）
    let pinchMid: { x: number; y: number } | null = null;
    const midOf = (): { x: number; y: number } => {
      const [a, b] = [...this.pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    let pinchSamples: Array<{ t: number; z: number }> = [];
    const pinchSpeed = (t: number): number => {
      const first = pinchSamples[0];
      const last = pinchSamples[pinchSamples.length - 1];
      if (!first || last === first || t - last.t > FLING_IDLE_MS) return 0;
      return t - first.t >= 16 ? (last.z - first.z) / (t - first.t) : 0;
    };
    // 放開後繼續滑（requestAnimationFrame 的編號）：手指一碰到畫面（任何地方）或滾滾輪就停在那裡
    let fling = 0;
    const stopFling = (): void => {
      if (!fling) return;
      cancelAnimationFrame(fling);
      fling = 0;
      onZoom(1, true);
    };
    const startFling = (speed: number): void => {
      // 太空裡外面會把倍數平方：上限減半，一甩最多也是多滑 3 倍
      const max = (this.scaleKm >= SPACE_FROM_KM ? FLING_MAX / 2 : FLING_MAX) / FLING_TAU_MS;
      let v = Math.max(-max, Math.min(max, speed));
      let last = performance.now();
      const step = (now: number): void => {
        const dt = Math.min(50, Math.max(0, now - last));
        last = now;
        const decay = Math.exp(-dt / FLING_TAU_MS);
        const before = this.scaleKm;
        onZoom(Math.exp(v * FLING_TAU_MS * (1 - decay)), false);
        v *= decay;
        // 慢到看不出來，或已經到最近、最遠的限制
        if (Math.abs(v) < FLING_STOP_SPEED || (dt > 0 && this.scaleKm === before)) {
          fling = 0;
          onZoom(1, true);
          return;
        }
        fling = requestAnimationFrame(step);
      };
      fling = requestAnimationFrame(step);
    };
    const tap = (e: PointerEvent): void => {
      const hit = (e.target as Element).closest(TAP_TARGETS) as SVGElement | null;
      if (this.storeAt(e.clientX, e.clientY)) {
        lastTap = null;
        return;
      }
      const at = this.svgPoint(e.clientX, e.clientY);
      if (at && this.onRouteTap && (!hit || this.besideBlip(e.target as Element, at)) && this.onRouteTap(this.routeDaysAt(at, hit ? ROUTE_BESIDE_PX : ROUTE_TAP_PX))) {
        lastTap = null;
        this.routeTapped = true;
        return;
      }
      // 點在正中間那顆星球上（例如在汪星上）：點了也不會飛到哪，算點在空白的地方
      if (hit && !(hit.matches('.space-hit') && this.isFocus(hit.dataset.body ?? ''))) {
        lastTap = null;
        return;
      }
      // 點空白處：告訴外面點在哪（補充資料在雷達上標位置）
      const geo = at ? this.geoOf(at) : null;
      if (geo) this.onEmptyTap?.(geo);
      else if (at && this.inSpace) this.onSpaceTap?.(this.offsetOf(at));
      const prev = lastTap;
      lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      if (prev && e.timeStamp - prev.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < DOUBLE_TAP_PX) {
        lastTap = null;
        // 滑鼠點兩下：以點的地方為準放大（跟滾輪一樣）；手指點兩下照舊以正中間為準
        this.zoomInStep(onZoom, e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : undefined);
      }
    };
    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'mouse') e.preventDefault();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.panStart = { x: e.clientX, y: e.clientY };
        this.panLast = this.panStart;
        downAt = e.timeStamp;
        this.routeTapped = false;
        multi = false;
        resumed = false;
        pinchFling = null;
      }
      if (this.pointers.size === 2) {
        // 拖到一半放第二根手指：改成縮放（同時可以移動）
        this.endPan();
        this.pinchDist = dist();
        pinchMid = midOf();
        multi = true;
        pinchLog = 0;
        pinchSamples = [{ t: e.timeStamp, z: 0 }];
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.panMove(e);
        return;
      }
      if (this.pointers.size !== 2) return;
      const d = dist();
      const mid = midOf();
      // 像 Google 地圖：兩根手指一起移動，地圖跟著走（跟一根手指拖曳一樣移動你的位置，放開才算拖完）
      if (this.onPan && !this.panning) {
        this.panning = true;
        this.panTrail = [];
        this.svg.classList.add('panning');
      }
      if (pinchMid) this.panBy(mid.x - pinchMid.x, mid.y - pinchMid.y);
      pinchMid = mid;
      if (this.pinchDist > 0 && d > 0) {
        const before = this.scaleKm;
        onZoom(this.pinchDist / d, false);
        // 縮放時兩根手指中間那一點不動
        this.keepPoint(mid.x, mid.y, this.scaleKm / before);
        pinchLog += Math.log(this.pinchDist / d);
        pinchSamples.push({ t: e.timeStamp, z: pinchLog });
        // 留一筆比 FLING_SAMPLE_MS 早的，速度才算得到整段
        while (pinchSamples.length > 2 && e.timeStamp - pinchSamples[1].t >= FLING_SAMPLE_MS) pinchSamples.shift();
      }
      this.pinchDist = d;
    });
    const end = (e: PointerEvent): void => {
      if (!this.pointers.delete(e.pointerId)) return;
      // 短短點一下（沒拖、沒捏合）
      const tapped = e.type === 'pointerup' && this.pointers.size === 0 && !this.panning && !multi && e.timeStamp - downAt < DOUBLE_TAP_MS;
      // 放開時手指（滑鼠）還在快速移動：繼續滑（用過兩根手指的，剩一根接著拖的才滑）。
      // 減少動態效果時也滑（v1.794 使用者說電腦版 Chrome 放開後沒有繼續滑：Windows 關掉動畫效果，瀏覽器就回報減少動態；
      // 這是自己拖出來的，跟定位飛過去、丟瓶子的動畫一樣照樣做）
      if (this.pointers.size === 0) this.endPan(e.type === 'pointerup' && (!multi || resumed) ? this.panSpeed(e.timeStamp) : null);
      // 第二根也很快放開、沒怎麼動：接著縮放滑行
      if (this.pointers.size === 0 && pinchFling) {
        const pf = pinchFling;
        pinchFling = null;
        if (e.type === 'pointerup' && e.timeStamp - pf.t < PINCH_BOTH_MS && Math.hypot(e.clientX - pf.x, e.clientY - pf.y) < 12) startFling(pf.v);
      }
      if (this.pointers.size === 1 && this.pinchDist > 0) {
        // 放開第一根手指時還在快速捏合、張開：先記著
        const v = e.type === 'pointerup' ? pinchSpeed(e.timeStamp) : 0;
        onZoom(1, true);
        // 剩下那根手指接著拖（像 Google 地圖）：從它現在的位置開始，拖曳沒有中斷，全部放開才算拖完
        const [rest] = [...this.pointers.values()];
        // 減少動態效果時也滑（跟拖曳放開一樣，v1.794）
        pinchFling = Math.abs(v) >= FLING_MIN_SPEED ? { v, t: e.timeStamp, x: rest.x, y: rest.y } : null;
        this.panStart = { ...rest };
        this.panLast = { ...rest };
        this.panTrail = [];
        resumed = true;
      } else if (this.pointers.size !== 1 || !resumed) {
        this.panStart = null;
        this.panLast = null;
      }
      if (this.pointers.size < 2) {
        this.pinchDist = 0;
        pinchMid = null;
      }
      if (tapped) tap(e);
    };
    // 剛拖完放開時的 click 不要選到光點、瓶子
    svg.addEventListener(
      'click',
      (e) => {
        if (!this.justPanned && !this.routeTapped) return;
        e.stopPropagation();
        e.preventDefault();
      },
      true,
    );
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('pointerleave', end);
    // iOS Safari 的整頁縮放
    svg.addEventListener('gesturestart', (e) => e.preventDefault());
    // 滾輪滑順：每次滾的量先疊到 wheelLeft（ln），每一格畫面走剩下的一部分；走完、停了 WHEEL_DONE_MS 算縮放結束。
    // 以滑鼠的位置為準縮放（像 Google 地圖；使用者說桌面版要跟著滑鼠的位置放大縮小）：滑鼠底下那一點不動，中心跟著移動
    let wheelTimer = 0;
    let wheelLeft = 0;
    let wheelFrame = 0;
    let wheelLast = 0;
    let wheelAt: { x: number; y: number } | null = null;
    let wheelMoved = false;
    const wheelEnd = (): void => {
      onZoom(1, true);
      if (wheelMoved) this.panDone();
      wheelMoved = false;
    };
    const wheelDone = (): void => {
      window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(wheelEnd, WHEEL_DONE_MS);
    };
    const wheelStep = (now: number): void => {
      const dt = Math.min(50, Math.max(0, now - wheelLast));
      wheelLast = now;
      let move = wheelLeft * (1 - Math.exp(-dt / WHEEL_TAU_MS));
      if (Math.abs(wheelLeft - move) < 0.002) move = wheelLeft;
      wheelLeft -= move;
      const before = this.scaleKm;
      onZoom(Math.exp(move), false);
      if (wheelAt && this.keepPoint(wheelAt.x, wheelAt.y, this.scaleKm / before)) wheelMoved = true;
      if (wheelLeft) {
        wheelFrame = requestAnimationFrame(wheelStep);
        return;
      }
      wheelFrame = 0;
      wheelDone();
    };
    const stopWheel = (): void => {
      if (!wheelFrame) return;
      cancelAnimationFrame(wheelFrame);
      wheelFrame = 0;
      wheelLeft = 0;
      window.clearTimeout(wheelTimer);
      wheelEnd();
    };
    document.addEventListener(
      'pointerdown',
      () => {
        this.ctm = null;
        stopFling();
        stopWheel();
        this.stopPanFling();
      },
      true,
    );
    // 捲動、視窗大小變了：雷達在螢幕上的位置可能變了
    const moved = (): void => {
      this.ctm = null;
    };
    window.addEventListener('scroll', moved, { capture: true, passive: true });
    window.addEventListener('resize', moved, { passive: true });
    // 聽整個雷達的：滑鼠在圖釘上（主圖上面那一層）也能縮放
    this.stack.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        stopFling();
        this.stopPanFling();
        // 一格滾輪約 100 像素；有的瀏覽器用「行」「頁」當單位
        const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1);
        const step = Math.max(-100, Math.min(100, px)) * 0.003;
        wheelAt = { x: e.clientX, y: e.clientY };
        window.clearTimeout(wheelTimer);
        // 減少動態效果的電腦也照樣慢慢縮放（使用者要看得到縮放）
        wheelLeft = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, wheelLeft + step));
        if (!wheelFrame) {
          this.ctm = null;
          wheelLast = performance.now();
          wheelFrame = requestAnimationFrame(wheelStep);
        }
      },
      { passive: false },
    );
  }

  /** 點兩下放大：範圍縮成一半，0.5 秒慢慢拉近（減少動態效果的也一樣）；at 是滑鼠點的地方（那一點不動），沒有是以正中間為準 */
  private zoomInStep(onZoom: (factor: number, done: boolean) => void, at?: { x: number; y: number }): void {
    if (this.tapZoom) return;
    const total = Math.log(0.5);
    const t0 = performance.now();
    let done = 0;
    let moved = false;
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / TAP_ZOOM_MS);
      const eased = 1 - (1 - k) ** 3;
      const before = this.scaleKm;
      onZoom(Math.exp(total * (eased - done)), false);
      if (at && this.keepPoint(at.x, at.y, this.scaleKm / before)) moved = true;
      done = eased;
      if (k < 1) {
        this.tapZoom = requestAnimationFrame(step);
        return;
      }
      this.tapZoom = 0;
      onZoom(1, true);
      if (moved) this.panDone();
    };
    this.tapZoom = requestAnimationFrame(step);
  }

  /**
   * 以正中間縮放了 f 倍（範圍變成 f 倍）之後，讓螢幕上 (x, y) 那一點不動（捏合的兩指中間、滑鼠的位置）：
   * 那一點離正中間的距離變成 1/f 倍，地圖往回拉（移動中心）；太空裡不用。有移動回傳 true（縮放完要算拖完）
   */
  private keepPoint(x: number, y: number, f: number): boolean {
    const c = this.screenCTM();
    if (f === 1 || !Number.isFinite(f) || !c || this.inSpace || this.earthHidden) return false;
    const center = new DOMPoint(C, C).matrixTransform(c);
    const [vx, vy] = [x - center.x, y - center.y];
    if (Math.hypot(vx, vy) < 1) return false;
    this.panBy((-vx * (1 - f)) / f, (-vy * (1 - f)) / f);
    return true;
  }

  /** 單指拖曳：移動超過 8 像素才開始；畫面上往哪拖，內容就往哪移，中心（你的位置）往反方向 */
  private panMove(e: PointerEvent): void {
    if (!this.onPan || !this.panStart || !this.panLast) return;
    if (!this.panning) {
      if (Math.hypot(e.clientX - this.panStart.x, e.clientY - this.panStart.y) < 8) return;
      this.panning = true;
      this.panTrail = [];
      this.svg.classList.add('panning');
      try {
        this.svg.setPointerCapture(e.pointerId);
      } catch {
        /* 有些瀏覽器拿不到 capture，照樣拖 */
      }
    }
    const [px, py] = [e.clientX - this.panLast.x, e.clientY - this.panLast.y];
    this.panLast = { x: e.clientX, y: e.clientY };
    // 留一筆比 FLING_SAMPLE_MS 早的，速度才算得到整段
    this.panTrail.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    while (this.panTrail.length > 2 && e.timeStamp - this.panTrail[1].t >= FLING_SAMPLE_MS) this.panTrail.shift();
    this.panBy(px, py);
  }

  /** 拖了（或放開後滑了）螢幕上 (px, py) 像素：移動你的位置，太空裡轉地球、轉視角 */
  private panBy(px: number, py: number): void {
    if (!this.onPan) return;
    // 螢幕像素換成 SVG 座標（viewBox 是正方形，照短邊縮放）：短邊用 ResizeObserver 記住的（v1.702：以前每拖一下都量一次，
    // 逼瀏覽器馬上重排版，佔了拖曳時間的一成五）；還沒量到才當場量
    let short = this.squarePx;
    if (!(short > 0)) {
      const rect = this.svg.getBoundingClientRect();
      short = Math.min(rect.width, rect.height);
    }
    const unit = SIZE / Math.max(1, short);
    const dx = px * unit;
    const dy = py * unit;
    const r = Math.hypot(dx, dy);
    if (r === 0) return;
    // 地球只剩一個點（太陽系那幾層）或中心換到別的星球：3D 轉視角（左右拖繞中心轉、上下拖傾斜），不動你的位置。
    // 太空那一層跟著指北針轉了 -heading，拖的方向要轉回來；拖過整個雷達的寬度轉半圈
    if (this.earthHidden) {
      const h = (this.heading * Math.PI) / 180;
      const lx = dx * Math.cos(h) - dy * Math.sin(h);
      const ly = dx * Math.sin(h) + dy * Math.cos(h);
      const v = this.spaceView;
      // 中心的星球大到比雷達還大（汪星可以放大到 1 km）：手指拖過表面多遠就轉多少
      const bodyR = v.focus && this.spaceBodyKm ? (this.spaceBodyKm(v.focus) * (R - 8)) / this.scaleKm : 0;
      const perUnit = Math.min(Math.PI / (2 * R), bodyR > 0 ? 1 / bodyR : Infinity);
      this.spaceView = { ...v, yaw: v.yaw + lx * perUnit, pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, v.pitch + ly * perUnit)) };
      this.drawSpace();
      this.onSpaceMove?.();
      return;
    }
    // 太空：轉動地球，手指拖過地球表面多遠就轉多少（照地球在雷達上的半徑換算）
    const km = this.inSpace ? (r / (globeFrac(this.scaleKm) * (R - 8))) * EARTH_KM : (r / (R - 8)) * this.scaleKm;
    // 中山公園那層先跟著手指平移，停了才重畫（drawPark）
    if (this.parkPan) {
      this.parkPan.dx += dx;
      this.parkPan.dy += dy;
    }
    if (this.blipPan) {
      this.blipPan.dx += dx;
      this.blipPan.dy += dy;
    }
    // 內容往畫面上的 screen 方向移動；指北針模式要加回手機朝向；中心往反方向
    const screen = (Math.atan2(dx, -dy) * 180) / Math.PI;
    this.onPan(((screen + this.heading + 180) % 360 + 360) % 360, km, false);
  }

  /** 放開時的速度（螢幕像素／毫秒，太快的照最快算）；慢慢拖、停住再放開是 null */
  private panSpeed(t: number): { vx: number; vy: number } | null {
    const first = this.panTrail[0];
    const last = this.panTrail[this.panTrail.length - 1];
    if (!first || last === first || t - last.t > FLING_IDLE_MS || t - first.t < 16) return null;
    const [vx, vy] = [(last.x - first.x) / (t - first.t), (last.y - first.y) / (t - first.t)];
    const speed = Math.hypot(vx, vy);
    if (speed < PAN_FLING_MIN) return null;
    const k = Math.min(1, PAN_FLING_MAX / speed);
    return { vx: vx * k, vy: vy * k };
  }

  /** 放開：fling 是放開時的速度，有就繼續滑、停了才算拖完（放開兩根手指之一、慢慢放開都是 null） */
  private endPan(fling: { vx: number; vy: number } | null = null): void {
    if (!this.panning) return;
    this.panning = false;
    this.svg.classList.remove('panning');
    this.justPanned = true;
    window.setTimeout(() => {
      this.justPanned = false;
    }, 80);
    if (!fling) {
      this.panDone();
      return;
    }
    let { vx, vy } = fling;
    let last = performance.now();
    const step = (now: number): void => {
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;
      const decay = Math.exp(-dt / PAN_TAU_MS);
      const k = PAN_TAU_MS * (1 - decay);
      this.panBy(vx * k, vy * k);
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) < PAN_STOP_SPEED) {
        this.panFling = 0;
        this.panDone();
        return;
      }
      this.panFling = requestAnimationFrame(step);
    };
    this.panFling = requestAnimationFrame(step);
  }

  /** 放開後還在滑：停在這裡（手指碰到畫面、滾滾輪） */
  private stopPanFling(): void {
    if (!this.panFling) return;
    cancelAnimationFrame(this.panFling);
    this.panFling = 0;
    this.panDone();
  }

  /** 拖完（滑完）：外面重抓資料 */
  private panDone(): void {
    this.onPan?.(0, 0, true);
  }

  /** 照比例畫：外圈是範圍，裡面三圈是 1/4、1/2、3/4 */
  setScale(km: number): void {
    this.scaleKm = km;
    // 中心是你、拉近到看得出地球的形狀（或回到全球以內）：從正上方看你，轉過的視角轉回來；中心換到別的星球就一直維持（可以飛到月球再放大）
    if (!this.spaceView.focus && (this.spaceView.yaw || this.spaceView.pitch) && !this.tinyEarth) {
      this.spaceView = { focus: null, yaw: 0, pitch: 0 };
      this.onSpaceMove?.();
    }
    this.rings.replaceChildren();
    this.scaleLabels.replaceChildren();
    const marks = [0.25, 0.5, 0.75].map((f) => ({ km: f * km, label: f === 0.5 }));
    for (const m of marks) {
      const ratio = this.ringRatio(m.km);
      // 太空裡超過地球另一面的（ratio 是 2）在雷達外面：電腦版雷達兩旁還有空間，會露出一圈
      if (ratio > 1) continue;
      this.rings.appendChild(el('circle', { cx: C, cy: C, r: (ratio * R).toFixed(1) }));
      if (m.label) this.addScaleLabel(m.km);
    }
    if (this.ringRatio(km) <= 1) this.addScaleLabel(km);
    this.draw();
  }

  /** 刻度圈的半徑比例：中心換到別的星球時、太陽系外面（寫幾光年）照比例（跟星球的畫法一樣），其他跟光點一樣 */
  private ringRatio(km: number): number {
    return this.spaceView.focus !== null || this.scaleKm > DEEP_FROM_KM ? km / this.scaleKm : this.ratio(km);
  }

  private addScaleLabel(km: number): void {
    const t = el('text', { x: C + 5, y: C - this.ringRatio(km) * R + 13, class: 'scale-label' });
    t.textContent = fmtKm(km);
    this.scaleLabels.appendChild(t);
  }

  /** 比例尺寫的距離（公里）：最長約 70 像素，取 1、2、5 開頭的整數距離；雷達還沒量到大小是 Infinity */
  scaleBarKm(): number {
    const ppk = this.pxPerKm();
    if (!(ppk > 0)) return Infinity;
    const want = 70 / ppk;
    const p = 10 ** Math.floor(Math.log10(want));
    return [5, 2, 1].map((m) => m * p).find((v) => v <= want) ?? p;
  }

  /** 光點整組要縮放幾倍，圓點在螢幕上才是 BLIP_PX（雷達座標一個單位在螢幕上的大小跟著畫面變） */
  private blipScale(): number {
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    return (BLIP_PX * unit) / BLIP_UNITS;
  }

  /** 一公里在螢幕上幾個像素（雷達還沒量到大小是 0） */
  pxPerKm(): number {
    return this.squarePx > 0 ? ((R - 8) / this.scaleKm) * (this.squarePx / SIZE) : 0;
  }

  /** 離正中間這個方位、距離的一點在螢幕上的哪裡（像素）；太空裡、雷達沒顯示時是 null（丟漂流瓶拋到落點用） */
  screenOf(bearing: number, distanceKm: number): { x: number; y: number } | null {
    const m = this.screenCTM();
    if (this.inSpace || !m) return null;
    const p = polar(bearing - this.heading, this.ratio(distanceKm) * (R - 8));
    const q = new DOMPoint(p.x, p.y).matrixTransform(m);
    return { x: q.x, y: q.y };
  }

  /** 外圈（範圍）在螢幕上的半徑像素；雷達沒顯示時回傳 0 */
  /** 雷達正中間在畫面上的哪裡（像素） */
  screenCenter(): { x: number; y: number } {
    const r = this.svg.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  rangePx(): number {
    const w = this.svg.getBoundingClientRect().width;
    return w > 0 ? (R * Math.min(w, this.svg.getBoundingClientRect().height)) / SIZE : 0;
  }

  /** 太空：光點照地球的球面擺（正射投影，離圓心的角度取 sin），另一面的回傳 2（範圍外） */
  private ratio(km: number): number {
    if (this.inSpace) return km <= HORIZON_KM ? globeFrac(this.scaleKm) * Math.sin(km / EARTH_KM) : 2;
    return radiusRatio(km, this.scaleKm);
  }

  /** 比全球再遠：太空；中心換到別的星球時（例如月球）拉近到全球以內也還是太空 */
  private get inSpace(): boolean {
    return this.scaleKm > SPACE_FROM_KM || this.spaceView.focus !== null;
  }

  /** 太空裡地球小到看不出光點在哪 */
  private get tinyEarth(): boolean {
    return this.inSpace && globeFrac(this.scaleKm) * (R - 8) < TINY_EARTH;
  }

  /** 光點、路線、地標不畫：地球只剩一個點，或看法變了（中心不是你、轉過視角） */
  private get earthHidden(): boolean {
    return this.tinyEarth || (this.inSpace && this.spaceMoved);
  }

  /** 太陽系那幾層的看法變了：中心換到別的星球，或轉過視角 */
  get spaceMoved(): boolean {
    const v = this.spaceView;
    return v.focus !== null || v.yaw !== 0 || v.pitch !== 0;
  }

  /** 中心換到別的星球了（月球、行星）：外面照太空處理，拉近到全球以內也是 */
  get spaceFocused(): boolean {
    return this.spaceView.focus !== null;
  }

  /** 中心是哪一顆（null 是地球、你） */
  get spaceFocusKey(): string | null {
    return this.spaceView.focus;
  }

  /** 太陽系那幾層現在的看法（中心、轉的角度） */
  get spaceViewNow(): SpaceView {
    return { ...this.spaceView };
  }

  /** 回到地球、從正上方看 */
  resetSpace(): void {
    if (!this.spaceMoved) return;
    this.spaceView = { focus: null, yaw: 0, pitch: 0 };
    this.setScale(this.scaleKm);
    this.onSpaceMove?.();
  }

  /** 直接換到這個看法（火箭飛到汪星：鏡頭從地球移到汪星、中心換成汪星、轉到中山公園）；quiet 是動畫中間的每一格（不通知 main.ts） */
  /**
   * 鏡頭跟著東西走（汪星的狗鎖定時每一格），不算使用者移動：每一格只移動很少，先把太空那一層平移過去（便宜），
   * 跟上次整層重畫差超過 16 個 SVG 單位或過了 1 秒才整層重畫（慢手機每一格重畫整顆汪星會掉到 20 fps）。
   * 平移照中心那顆的半徑換算：往東轉 Δyaw 是 r·cos(緯度)·Δyaw，往北轉 Δpitch 是 r·Δpitch（正中間附近）
   */
  followSpace(view: SpaceView): void {
    this.spaceView = { ...view };
    const d = this.drawnView;
    const km = view.focus && this.spaceBodyKm ? this.spaceBodyKm(view.focus) : 0;
    if (!d || d.focus !== view.focus || !km || performance.now() - this.drawnAt > 1000) {
      this.drawSpace();
      return;
    }
    const r = (km * (R - 8)) / this.scaleKm;
    const [dx, dy] = [r * Math.cos(view.pitch) * (view.yaw - d.yaw), r * (view.pitch - d.pitch)];
    if (Math.hypot(dx, dy) > 16) {
      this.drawSpace();
      return;
    }
    // 平移裡面那一層（外面那一層有圓形的裁切、跟著指北針轉，裁切不能跟著移）
    this.spaceLayer.querySelector('.space-shift')?.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
  }

  setSpaceView(view: SpaceView, quiet = false): void {
    this.spaceView = { ...view };
    this.setScale(this.scaleKm);
    if (!quiet) this.onSpaceMove?.();
  }

  /**
   * 火箭飛行中：畫一支小火箭（空字串是收掉）；on 是整趟（點火到降落）不接受拖曳、縮放、點擊。
   * from、to：從地圖上火箭的位置和大小接手，1 秒內移到 to（雷達正中間）
   */
  setTrip(svg: string, on = svg !== '', from?: TripAt | null, to?: TripAt): void {
    this.tripLayer.innerHTML = svg;
    this.stack.classList.toggle('trip', on);
    if (!from || !to) return;
    this.moveTrip(from, 0);
    requestAnimationFrame(() => requestAnimationFrame(() => this.moveTrip(to, 1000)));
  }

  /** 小火箭慢慢移到這裡（底在 x, y、每公尺 k 像素），ms 是花多久 */
  moveTrip(to: TripAt, ms: number): void {
    const g = this.tripLayer.firstElementChild as SVGGElement | null;
    if (!g) return;
    g.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.4, 0, 0.2, 1)` : 'none';
    g.style.transform = `translate(${to.x.toFixed(1)}px, ${to.y.toFixed(1)}px) scale(${to.k.toPrecision(4)})`;
  }

  /** 小火箭的頭轉向太空那一層的這個方向（順時針、0 是上，度；太空那一層跟著指北針轉了 -heading）；null 是轉回直立 */
  tiltTrip(deg: number | null, ms: number): void {
    const t = this.tripLayer.querySelector('.rocket-tilt') as SVGGElement | null;
    if (!t) return;
    const a = deg === null ? 0 : ((((deg - this.heading) % 360) + 540) % 360) - 180;
    t.style.transition = `transform ${ms}ms ease-in-out`;
    t.style.transform = `rotate(${a.toFixed(1)}deg)`;
  }

  /** 上次整層重畫太空時的看法、什麼時候（跟著狗走時中間只平移，followSpace） */
  private drawnView: SpaceView | null = null;
  private drawnAt = 0;

  /** 指北針轉了幾度（汪星的狗每一格自己轉回來、算面向哪） */
  get headingDeg(): number {
    return this.heading;
  }

  /** 起飛中的火箭在雷達上的位置和大小（底、每公尺幾像素，SVG 座標）：小火箭從這裡接手；沒畫出來是 null */
  rocketAt(): TripAt | null {
    // 中山公園的、九棚（或 Kepler-22b 上）的火箭：正在點火的那一個
    const el = this.svg.querySelector('.park-launch .rocket-fly, .launch-rocket.depart .rocket-fly') as SVGGraphicsElement | null;
    const a = el?.getScreenCTM();
    const b = this.screenCTM();
    if (!a || !b) return null;
    const m = b.inverse().multiply(a);
    return { x: m.e, y: m.f, k: Math.hypot(m.a, m.b) };
  }

  /** 這顆星球就是中心（點了 focusOn 不會變） */
  private isFocus(key: string): boolean {
    return (key === 'earth' && this.youOn === 'earth' ? null : key) === this.spaceView.focus;
  }

  /** 點了星球：飛過去當中心（你在地球時點地球就回到你），視角維持 */
  private focusOn(key: string): void {
    if (this.isFocus(key)) return;
    const focus = key === 'earth' && this.youOn === 'earth' ? null : key;
    this.spaceView = { ...this.spaceView, focus };
    this.setScale(this.scaleKm);
    this.onSpaceMove?.();
  }

  /** 太空（比全球再遠）的畫法：地球、月球、太陽、行星（space.ts，第一次用到才載入）；null 是還沒載入。bodyKm：星球的半徑（公里） */
  setSpace(draw: SpaceDraw | null, bodyKm?: (key: string) => number): void {
    this.spaceDraw = draw;
    this.spaceBodyKm = bodyKm ?? null;
    this.draw();
  }

  /** 中山公園要重畫（火箭的每一段開始、結束）：地球上重畫公園那一層，在太空裡重畫太空那一層（汪星） */
  redrawPark(): void {
    if (this.inSpace) this.drawSpace();
    else this.drawPark();
  }

  /** 太空裡的東西載入了（例如汪星的街道圖磚）：只重畫太空那一層 */
  redrawSpace(): void {
    if (this.inSpace) this.drawSpace();
  }

  /** 太空：畫在海岸線那一層，跟著指北針轉；平常清空 */
  private drawSpace(): void {
    this.stack.classList.toggle('space', this.inSpace);
    this.stack.classList.toggle('space-moved', this.inSpace && this.spaceView.focus !== null);
    if (!this.inSpace || !this.spaceDraw) {
      if (this.spaceLayer.firstChild) this.spaceLayer.replaceChildren();
      return;
    }
    this.spaceLayer.innerHTML = `<g class="space-shift">${this.spaceDraw(this.scaleKm, globeFrac(this.scaleKm) * (R - 8), this.spaceView)}</g>`;
    if (this.heading) this.spaceLayer.setAttribute('transform', `rotate(${(-this.heading).toFixed(1)} ${C} ${C})`);
    else this.spaceLayer.removeAttribute('transform');
    this.drawnView = { ...this.spaceView };
    this.drawnAt = performance.now();
    this.standUp(this.spaceLayer);
  }

  /**
   * 畫成立體、站著的東西（中山公園的銅像，data-at 是它站的地方，面向東邊）：整層跟著指北針轉了 -heading，它自己轉回來，在畫面上一直站著；
   * 東邊轉到畫面左邊時左右翻過來，還是面向東邊（data-flip="no" 的只轉不翻：小狗頭上的「汪！」）
   */
  private standUp(layer: SVGGElement): void {
    if (!this.heading) return;
    const flip = Math.cos((this.heading * Math.PI) / 180) < 0;
    for (const el of layer.querySelectorAll<SVGGElement>('[data-at]')) {
      const at = el.dataset.at ?? '0 0';
      const back = at.split(' ').map((v) => -Number(v)).join(' ');
      el.setAttribute('transform', `rotate(${this.heading.toFixed(1)} ${at})${flip && el.dataset.flip !== 'no' ? ` translate(${at}) scale(-1 1) translate(${back})` : ''}`);
    }
  }

  /** 手機朝向（0 = 北，順時針）。null 代表關閉指北針，恢復北在上 */
  setHeading(deg: number | null): void {
    this.heading = deg === null ? 0 : ((deg % 360) + 360) % 360;
    RADAR_VIEW.heading = this.heading;
    this.svg.classList.toggle('heading-live', deg !== null);
    this.placeRose();
    this.draw();
  }

  render(items: RadarItem[], routes: RadarRoute[] = []): void {
    // 內容沒變就不重畫；淡的程度差不到 0.05 看不出來，當作沒變。光點一個一個比、不一樣就停（v1.922：以前整包轉成文字比，
    // 拖曳、縮放每一格幾百家店都轉一次，佔了拖曳不少時間）；車掃路線少，照舊轉成文字比
    const key = routes.length > 0 ? JSON.stringify(routes) : '';
    if (key === this.itemsKey && sameItems(items, this.items)) return;
    this.itemsKey = key;
    this.items = items;
    // 有活動（會閃、有還有多久的小字）、據點、旗子、規劃的站的照舊一個一個畫
    this.onlyStores = items.length > 0 && items.every((it) => it.store && !it.flag && !it.spot && !it.badge && !it.gray && it.fade === undefined);
    this.routes = routes;
    this.draw();
  }

  /**
   * 海岸線、縣市交界（範圍比 16 km 大時），畫成淡淡的虛線；fills 是拉遠時塗淡淡底色的國家（有畫地圖的）；
   * sea 是全螢幕塗海的形狀（一大塊圓和陸地，evenodd 挖掉陸地）；空陣列就不畫
   */
  setOutline(
    rings: Array<Array<{ bearing: number; distanceKm: number }>>,
    lines: Array<Array<{ bearing: number; distanceKm: number }>> = [],
    fills: Array<Array<{ bearing: number; distanceKm: number }>> = [],
    sea: Array<Array<{ bearing: number; distanceKm: number; fixed?: boolean }>> = [],
  ): void {
    this.outline = rings;
    this.outlineLines = lines;
    this.outlineFills = fills;
    this.outlineSea = sea;
    this.outlineShift = [0, 0];
    this.draw();
  }

  /** 拖曳中：輪廓照算的那一點，正中間移了多少（公里，東、北），整層平移不重畫（main.ts 移太遠才重算） */
  setOutlineShift(shift: [number, number]): void {
    this.outlineShift = shift;
    this.draw();
  }
  private outlineShift: [number, number] = [0, 0];
  private outlineFills: Array<Array<{ bearing: number; distanceKm: number }>> = [];
  private outlineSea: Array<Array<{ bearing: number; distanceKm: number; fixed?: boolean }>> = [];
  /** 上次畫輪廓用的資料和比例：一樣的話只平移 */
  private outlineBuilt: { rings: unknown; lines: unknown; fills: unknown; k: number; heading: number; unit: number; space: boolean } | null = null;

  /**
   * 政黨雷達：每一區一個形狀，塗 color、透明度 alpha（得票率越高越深）；pick 是點開的那一區（外框加粗）。
   * 跟海岸線一樣：拖曳中只改 shift（換算那一點到正中間的位移，公里，東、北），整層平移不重畫
   */
  setElection(regions: RadarRegion[] | null, pick: string | null = null, frame: Array<Array<{ bearing: number; distanceKm: number }>> | null = null): void {
    this.election = regions;
    this.electionPick = pick;
    this.electionFrame = frame;
    this.electionShift = [0, 0];
    this.draw();
  }
  setElectionShift(shift: [number, number]): void {
    this.electionShift = shift;
    this.draw();
  }
  private election: RadarRegion[] | null = null;
  private electionPick: string | null = null;
  private electionFrame: Array<Array<{ bearing: number; distanceKm: number }>> | null = null;
  private electionShift: [number, number] = [0, 0];
  private electionBuilt: { regions: unknown; pick: string | null; frame: unknown; k: number; heading: number; unit: number } | null = null;

  /**
   * 這些點（離正中間的公里，東、北）都看得到的最小範圍（2026-12-05 政黨雷達點縣市拉到剛好整個看得到）：
   * 平常是圓；全螢幕鋪滿是長方形，上面有標題列、搜尋框，留多一點
   */
  fitKm(pts: Array<[number, number]>): number {
    const h = (this.heading * Math.PI) / 180;
    const [cos, sin] = [Math.cos(h), Math.sin(h)];
    let need = 0;
    for (const [x, y] of pts) {
      if (!this.fill) {
        need = Math.max(need, Math.hypot(x, y));
        continue;
      }
      const rx = x * cos - y * sin;
      const ry = x * sin + y * cos;
      need = Math.max(need, (Math.abs(rx) * (R - 8)) / RADAR_VIEW.hx, (Math.abs(ry) * (R - 8)) / RADAR_VIEW.hy);
    }
    return need / (this.fill ? 0.86 : 0.95);
  }
  private electionTimer = 0;

  private drawElection(): void {
    if (!this.election || this.inSpace) {
      this.electionBuilt = null;
      if (this.electionLayer.firstChild) this.electionLayer.replaceChildren();
      if (this.frameLayer.firstChild) this.frameLayer.replaceChildren();
      return;
    }
    const k = (R - 8) / this.scaleKm;
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const b = this.electionBuilt;
    const same = !!b && b.regions === this.election && b.pick === this.electionPick && b.frame === this.electionFrame && b.heading === this.heading && b.unit === unit;
    // 縮放中只有比例變：整層放大縮小，停下來 0.2 秒再照新的比例重畫（每一格重畫幾百區太慢，跟海一樣）
    if (same && b.k !== k) {
      window.clearTimeout(this.electionTimer);
      this.electionTimer = window.setTimeout(() => {
        this.electionBuilt = null;
        this.drawElection();
      }, 200);
    } else if (!same) {
      window.clearTimeout(this.electionTimer);
      this.electionBuilt = { regions: this.election, pick: this.electionPick, frame: this.electionFrame, k, heading: this.heading, unit };
      const g = el('g');
      let picked = '';
      for (const r of this.election) {
        const d = r.rings.map((ring) => this.fillPath(ring, 1)).join('');
        if (!d) continue;
        g.appendChild(el('path', { d, fill: r.color, 'fill-opacity': r.alpha.toFixed(2) }));
        if (r.id === this.electionPick) picked = d;
      }
      if (picked) g.appendChild(el('path', { class: 'pick', d: picked }));
      this.electionLayer.replaceChildren(g);
      // 縣市外框：白邊加深色線，畫在地圖上面
      const fd = (this.electionFrame ?? [])
        .map((line) => {
          const pts = simplifyPts(line.map((pt) => polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8))), unit);
          return pts.length < 2 ? '' : pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
        })
        .join('');
      if (fd) {
        const fg = el('g');
        fg.appendChild(el('path', { class: 'halo', d: fd }));
        fg.appendChild(el('path', { class: 'line', d: fd }));
        this.frameLayer.replaceChildren(fg);
      } else if (this.frameLayer.firstChild) this.frameLayer.replaceChildren();
    }
    const [sx, sy] = this.electionShift;
    const h = (this.heading * Math.PI) / 180;
    const [cos, sin] = [Math.cos(h), Math.sin(h)];
    const move = sx === 0 && sy === 0 ? '' : `translate(${(-k * (sx * cos - sy * sin)).toFixed(2)} ${(k * (sy * cos + sx * sin)).toFixed(2)})`;
    const builtK = this.electionBuilt?.k ?? k;
    const zoom = builtK !== k ? `translate(${C} ${C}) scale(${(k / builtK).toFixed(5)}) translate(${-C} ${-C})` : '';
    for (const inner of [this.electionLayer.firstElementChild, this.frameLayer.firstElementChild]) {
      if (move || zoom) inner?.setAttribute('transform', `${move} ${zoom}`.trim());
      else inner?.removeAttribute('transform');
    }
  }

  /** 放大時的街道；null 不畫。shift：道路的錨點到正中間的位移（公里，東、北），拖曳時只改這個 */
  setStreets(s: RadarStreets | null, shift: [number, number] = [0, 0]): void {
    this.streets = s;
    this.streetShift = shift;
    this.draw();
  }

  /** 地球上的中山公園（畫在街道上面）；null 不畫 */
  setPark(draw: ((scaleKm: number) => string) | null): void {
    if (draw === this.parkDraw) return;
    this.parkDraw = draw;
    this.draw();
  }

  /** 漂流瓶，畫在光點下面 */
  setBottles(list: RadarBottle[]): void {
    const key = JSON.stringify(list);
    if (key === this.bottlesKey) return;
    this.bottlesKey = key;
    this.bottles = list;
    this.draw();
  }

  private drawBottles(): void {
    this.bottleLayer.replaceChildren();
    this.bottleSquare.replaceChildren();
    // 跟著縮放變大小，超過 10 km 只畫淡藍色的小點（bottleSize）
    const k = bottleSize(this.scaleKm);
    const floats: Array<{ b: RadarBottle; p: { x: number; y: number } }> = [];
    for (const b of this.bottles) {
      const ratio = this.ratio(b.distanceKm);
      const angle = b.bearing - this.heading;
      // 範圍外（鋪滿時是畫面外）的瓶子不畫，免得外圈擠滿；只有方向提示的那一個貼在外圈（太空不畫）
      const lim = this.edgeR(angle);
      const beyond = ratio * (R - 8) > lim;
      if (this.earthHidden || (beyond && (!b.hint || this.inSpace || this.fill))) continue;
      const r = Math.min(ratio * (R - 8), lim);
      const p = polar(angle, r);
      if (beyond) {
        this.bottleLayer.appendChild(this.bottleHint(b, p, k));
        continue;
      }
      const g = el('g', {
        class: `bottle bottle-${b.state}${b.mine ? ' mine' : ''}${b.picked ? ' picked' : ''}${b.selected ? ' selected' : ''}`,
        transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`,
        tabindex: 0,
        role: 'button',
      });
      g.dataset.id = String(b.id);
      g.appendChild(el('circle', { class: 'hit', r: 14 }));
      // 外面不畫圈圈（走到附近的光圈、掃到時的亮環都拿掉，v1.605 使用者說的）
      if (k === 0) g.appendChild(el('circle', { class: 'dot', r: 3.4 }));
      else floats.push({ b, p });
      const title = el('title');
      title.textContent = b.mine ? '你丟的漂流瓶' : b.picked ? '漂流瓶（已經被收藏了）' : b.state === 'pick' ? '漂流瓶（走到附近了）' : '漂流瓶';
      g.appendChild(title);
      this.bottleLayer.appendChild(g);
    }
    this.floatBottles(floats, k);
  }

  /**
   * 瓶子本身畫在閃光層（HTML，跟主圖層同一個座標），用 CSS 動畫上下漂、左右晃（v1.605 使用者說做漂浮的感覺、要考慮效能）：
   * 只動 transform，瀏覽器在合成層做，不用每一格重畫整張雷達；主圖層只留點得到的範圍。
   * 每個瓶子晃的節拍錯開；畫面上超過 FLOAT_MAX 個就不動（太多動畫手機會卡）
   */
  private floatBottles(list: Array<{ b: RadarBottle; p: { x: number; y: number } }>, k: number): void {
    const still = list.length > FLOAT_MAX;
    for (const { b, p } of list) {
      const tw = document.createElement('div');
      tw.className = `bottle-float${b.mine ? ' mine' : ''}${b.picked ? ' picked' : ''}${b.selected ? ' selected' : ''}${still ? ' still' : ''}`;
      Object.assign(tw.style, { left: `calc(${p.x.toFixed(1)} * var(--u))`, top: `calc(${p.y.toFixed(1)} * var(--u))` });
      tw.style.setProperty('--k', k.toFixed(3));
      tw.style.setProperty('--d', `${-((b.id * 0.73) % 3.4).toFixed(2)}s`);
      // 瓶子泡在水裡：後面一道淡淡的水波、前面一道蓋住瓶底，兩道都慢慢往一邊流（v1.606 使用者說感覺不出漂流，旁邊畫一點水流）
      tw.innerHTML =
        `<svg class="flow back" viewBox="-16 -10 32 20" aria-hidden="true"><path d="${WAVE_BACK}" /></svg>` +
        `<svg class="bottle" viewBox="-10 -10 20 20" aria-hidden="true"><path d="${BOTTLE_PATH}" transform="rotate(-20)" />${b.read ? '' : LETTER_SCROLL + BOTTLE_CORK}${b.picked ? TAKEN_MARK : ''}</svg>` +
        `<svg class="flow front" viewBox="-16 -10 32 20" aria-hidden="true"><path d="${WAVE_FRONT}" /></svg>`;
      this.bottleSquare.appendChild(tw);
    }
  }

  /**
   * 圖示外面的光環（中間是空的，不蓋到圖示）：跟漂流瓶同一層、在主圖上面——放主圖下面會被公園綠地、海這些不透明的色塊蓋住，
   * 放主圖裡每一格都要重畫整張圖。只動 opacity；每次重畫都重做，節拍照時鐘接下去（不會重畫一次就從頭閃）
   */
  private drawGlow(kind: NonNullable<RadarItem['glow']>, p: { x: number; y: number }, r: number): void {
    const at = document.createElement('div');
    at.className = 'blip-glow';
    Object.assign(at.style, { left: `calc(${p.x.toFixed(1)} * var(--u))`, top: `calc(${p.y.toFixed(1)} * var(--u))` });
    const ring = this.fxSpan(kind, r);
    ring.style.animationDelay = `${(-(performance.now() % GLOW_MS)).toFixed(0)}ms`;
    at.appendChild(ring);
    this.bottleSquare.appendChild(at);
  }

  /** 外圈的方向提示：小瓶子加距離，點了一樣打開瓶子 */
  private bottleHint(b: RadarBottle, p: { x: number; y: number }, k: number): SVGGElement {
    const g = el('g', { class: `bottle bottle-hint${b.selected ? ' selected' : ''}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`, tabindex: 0, role: 'button' });
    g.dataset.id = String(b.id);
    g.appendChild(el('circle', { class: 'hit', r: 14 }));
    if (k === 0) g.appendChild(el('circle', { class: 'dot', r: 3.4 }));
    else {
      const body = el('g', { class: 'body' });
      body.appendChild(el('path', { class: 'glass', d: BOTTLE_PATH, transform: `rotate(-20) scale(${(0.8 * k).toFixed(3)})` }));
      const scroll = el('g', { transform: `scale(${(0.8 * k).toFixed(3)})` });
      scroll.innerHTML = b.read ? '' : LETTER_SCROLL + BOTTLE_CORK;
      body.appendChild(scroll);
      g.appendChild(body);
    }
    // 字寫在瓶子往圓心那一側，才不會跑出雷達
    const anchor = anchorAt(p.x);
    const inward = p.y > C ? -14 : 22;
    const t = el('text', { class: 'hint-label', 'text-anchor': anchor, x: anchor === 'end' ? -10 : anchor === 'start' ? 10 : 0, y: anchor === 'middle' ? inward : 4 });
    t.textContent = b.hint ?? '';
    g.appendChild(t);
    const title = el('title');
    title.textContent = `最近的漂流瓶在這個方向，${b.hint ?? ''}`;
    g.appendChild(title);
    return g;
  }

  /** 星星轉走（洋流總部點下去：快速旋轉、縮小不見，洋流號才出來）：哪一顆、什麼時候開始；null 是沒有（轉走過的彈回來） */
  private starSpin: { id: string; at: number } | null = null;
  private starBackAt = 0;
  setStarSpin(spin: { id: string; at: number } | null): void {
    if (!spin && this.starSpin) this.starBackAt = Date.now();
    this.starSpin = spin;
    this.drawLandmarks();
  }

  /**
   * 市民之夜的直播派對（2026-11-27 只限今晚，點洋流總部）：橘色小星星從總部（from）飛散到各個地點，at 是那顆起飛的時間（Date.now() 的毫秒）；
   * 滑鼠移過去、手機點一下顯示 title、intro（main.ts 的介紹框）；範圍外的不畫
   */
  private nightStars: RadarNightStars | null = null;
  setNightStars(v: RadarNightStars | null): void {
    this.nightStars = v;
    // 只有地點、起飛時間、店名變了才排重畫；只是位置變了（拖曳、移動中心）不畫：拖曳中這一層整層平移（跟光點一樣），停了照常重建時用最新的位置
    // （v1.859 使用者說移動地圖時水滴不順：以前每次都重建，跟整層平移疊在一起會跳，259 顆每格重建也慢）
    const key = v ? v.stars.map((st) => `${st.id}|${st.at}|${st.label}|${st.office ? 1 : 0}`).join(',') : '';
    if (key === this.nightKey) return;
    this.nightKey = key;
    this.draw();
  }
  private nightKey = '';
  /** 市民之夜的直播派對開著時地圖換成暗色（使用者說的；styles.css 的 .radar-stack.night 換雷達裡的顏色變數） */
  setNight(on: boolean): void {
    this.stack.classList.toggle('night', on);
  }

  /** 固定地標（星星），畫在光點上面，超出範圍時貼在外圈 */
  setLandmarks(list: RadarLandmark[]): void {
    const key = JSON.stringify(list);
    if (key === this.landmarksKey) return;
    this.landmarksKey = key;
    this.landmarks = list;
    this.draw();
  }

  private drawLandmarks(): void {
    this.landmarkLayer.replaceChildren();
    // 跟活動圖示一樣固定螢幕大小（v1.738 使用者說總部的星星也比照）：星星外徑 10 個單位 → 寬約 22 px
    const bs = this.blipScale();
    if (this.nightStars && !this.inSpace && !this.earthHidden) {
      const ns = this.nightStars;
      const now = Date.now();
      // 一個單位（水滴的座標）是幾個螢幕像素；SVG 座標換螢幕像素
      const upx = BLIP_PX / BLIP_UNITS;
      const px = this.squarePx > 0 ? this.squarePx / SIZE : 1;
      const from = polar(ns.from.bearing - this.heading, this.ratio(ns.from.distanceKm) * (R - 8));
      const margin = this.fill ? PAN_MARGIN * Math.min(RADAR_VIEW.hx, RADAR_VIEW.hy) : 0;
      const ng = el('g', { class: 'night-stars' });
      ng.innerHTML = NIGHT_DEFS;
      const shown: Array<{ st: RadarNightStars['stars'][number]; p: { x: number; y: number }; g: SVGGElement }> = [];
      for (const st of ns.stars) {
        const ratio = this.ratio(st.distanceKm);
        // 全螢幕時畫面外多畫一圈（拖曳時整層平移，拖進來的是滑進來的，不會突然冒出來）
        const lim = this.edgeR(st.bearing - this.heading);
        if (ratio * (R - 8) > lim + margin) continue;
        const p = polar(st.bearing - this.heading, ratio * (R - 8));
        const g = el('g', { class: `night-star${st.office ? ' office' : ''}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${bs.toFixed(4)})`, 'data-title': st.title, 'data-intro': st.intro }) as SVGGElement;
        // 起飛前在總部那裡（相對這顆的位置，照縮放換算）
        const fly = el('g', { class: 'fly', style: `--dx:${((from.x - p.x) / bs).toFixed(1)}px;--dy:${((from.y - p.y) / bs).toFixed(1)}px;animation-delay:${Math.round(st.at - now)}ms` });
        fly.appendChild(el('circle', { class: 'glow', cy: 1, r: 13 }));
        fly.appendChild(el('path', { class: 'drop', d: NIGHT_DROP }));
        fly.appendChild(el('ellipse', { class: 'shine', cx: -2.4, cy: 1.5, rx: 1.6, ry: 2.6 }));
        fly.appendChild(el('circle', { class: 'hit', cy: 1, r: 11 }));
        g.appendChild(fly);
        ng.appendChild(g);
        // 畫面外的不寫店名（寫了也看不到，還佔掉名額）
        if (ratio * (R - 8) <= lim) shown.push({ st, p, g });
      }
      // 店名寫在水滴旁邊（使用者說的）：照順序（人數多的先）放，不跟寫好的字、其他水滴重疊（不重疊、不要太亂），右邊放不下改左邊；拉近就寫得下比較多家
      const boxes: Array<[number, number, number, number]> = shown.map(({ p }) => {
        const x = p.x * px;
        const y = p.y * px;
        return [x - 6 * upx, y - 10 * upx, x + 6 * upx, y + 8 * upx];
      });
      const hitsAny = (b: [number, number, number, number], skip: number): boolean => boxes.some((o, i) => i !== skip && b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
      const order = shown.map((_, i) => i).sort((a, b) => shown[b].st.rank - shown[a].st.rank);
      let named = 0;
      for (const i of order) {
        if (named >= NIGHT_MAX_NAMES) break;
        const { st, p, g } = shown[i];
        const w = [...st.label].reduce((n, c) => n + (/[\u0000-\u024f]/.test(c) ? 0.58 : 1), 0) * NIGHT_NAME_PX;
        const x = p.x * px;
        const y = p.y * px + 1.5 * upx;
        const h = NIGHT_NAME_PX * 1.25;
        const right: [number, number, number, number] = [x + 8 * upx, y - h / 2, x + 8 * upx + w, y + h / 2];
        const left: [number, number, number, number] = [x - 8 * upx - w, y - h / 2, x - 8 * upx, y + h / 2];
        const side = !hitsAny(right, i) ? right : !hitsAny(left, i) ? left : null;
        if (!side) continue;
        boxes.push(side);
        named++;
        const t = el('text', { class: 'night-name', x: side === right ? 9 : -9, y: 2, 'text-anchor': side === right ? 'start' : 'end', style: `animation-delay:${Math.round(st.at + NIGHT_FLY_MS - now)}ms` });
        t.textContent = st.label;
        g.appendChild(t);
      }
      this.landmarkLayer.appendChild(ng);
    }
    for (const lm of this.landmarks) {
      const ratio = this.ratio(lm.distanceKm);
      const lim = this.edgeR(lm.bearing - this.heading);
      const out = ratio * (R - 8) > lim;
      // 太空裡範圍外的不畫；全螢幕鋪滿時畫面外的也不畫
      if ((this.inSpace || this.fill) && (out || this.earthHidden)) continue;
      const lr = Math.min(ratio * (R - 8), lim);
      const p = polar(lm.bearing - this.heading, lr);
      const g = el('g', { class: `landmark${out ? ' out' : ''}${lm.selected ? ' selected' : ''}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${bs.toFixed(4)})`, tabindex: 0, role: 'button' });
      g.dataset.id = lm.id;
      // 點擊範圍比光點小一點，旁邊的光點還點得到
      g.appendChild(el('circle', { class: 'hit', r: 13 }));
      const body = el('g', { class: 'body' });
      body.appendChild(el('path', { class: 'star', d: starPath(out ? 7 : 10) }));
      // 轉走中（或轉走後藏著）；剛彈回來的那半秒從小變大
      if (this.starSpin?.id === lm.id) body.setAttribute('style', `animation:star-spin-away ${STAR_SPIN_MS}ms ease-in both;animation-delay:${Math.round(this.starSpin.at - Date.now())}ms`);
      else if (Date.now() - this.starBackAt < 600) body.setAttribute('style', `animation:star-back 0.5s ease-out both;animation-delay:${Math.round(this.starBackAt - Date.now())}ms`);
      g.appendChild(body);
      this.addFlash(g, lm.bearing - this.heading, lr, (out ? 6 : 9) * bs);
      // 平常不寫名稱，點了（選取中）才在星星下面顯示
      if (lm.selected) {
        const anchor = anchorAt(p.x);
        const t = el('text', { class: 'label', 'text-anchor': anchor, x: anchor === 'end' ? 8 : anchor === 'start' ? -8 : 0, y: 24 });
        t.textContent = lm.label;
        g.appendChild(t);
      }
      const title = el('title');
      title.textContent = lm.label;
      g.appendChild(title);
      this.landmarkLayer.appendChild(g);
    }
  }

  /**
   * 雷達在螢幕上的位置（getScreenCTM）：量一次要瀏覽器先把排版算好，滾輪、捏合、點兩下放大每一格都量的話很慢（手機上明顯）。
   * 記住最多 CTM_KEEP_MS；每次開始操作（按下、新的一輪滾輪）、捲動、視窗或雷達大小變了重量
   */
  private ctm: { m: DOMMatrix; at: number } | null = null;
  private screenCTM(): DOMMatrix | null {
    const now = performance.now();
    if (this.ctm && now - this.ctm.at < CTM_KEEP_MS) return this.ctm.m;
    const m = this.svg.getScreenCTM();
    this.ctm = m ? { m, at: now } : null;
    return m;
  }

  /** 螢幕上的一點 → SVG 座標 */
  private svgPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    const m = this.screenCTM();
    if (!m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  /** 螢幕上這一點是畫布上的哪一家（沒用畫布、沒點到是 null） */
  storeAt(clientX: number, clientY: number): { id: number; ids: number[]; tip: string } | null {
    if (!this.blipCanvas.on) return null;
    const p = this.svgPoint(clientX, clientY);
    return p && pickDot(this.blipCanvas.hits, p, BLIP_HIT_R * this.blipScale());
  }

  /** SVG 座標 → 離正中間的方位、距離（太空裡不算） */
  private geoOf(p: { x: number; y: number }): { bearing: number; distanceKm: number } | null {
    if (this.inSpace) return null;
    return this.offsetOf(p);
  }

  /** 畫面上一點離雷達正中間的方位（照指北針轉回來）、距離（照現在的範圍） */
  private offsetOf(p: { x: number; y: number }): { bearing: number; distanceKm: number } {
    const dx = p.x - C;
    const dy = C - p.y;
    const bearing = (((Math.atan2(dx, dy) * 180) / Math.PI + this.heading) % 360 + 360) % 360;
    return { bearing, distanceKm: (Math.hypot(dx, dy) / (R - 8)) * this.scaleKm };
  }

  /** 回報判讀完的位置（空陣列就不畫）；range 是漂流瓶選落點時畫的虛線圈 */
  setPreviews(list: RadarPreview[], range: RadarPickRange | null = null): void {
    const key = JSON.stringify([list, range]);
    if (key === this.previewsKey) return;
    this.previewsKey = key;
    this.previews = list;
    this.pickRange = range;
    this.draw();
  }

  /** 虛線圈慢慢往外擴、裡面是主題的小圖示，名稱一直寫在下面；範圍外的貼在外圈（不寫名稱），全螢幕鋪滿、太空裡畫面外的不畫 */
  private drawPreviews(): void {
    // 拖曳中不重畫（v1.844 使用者說拖虛線圈不順、很容易跳走）：重畫會換掉手上正在拖的標記，捕捉跟著不見，標記跳回原處
    if (this.pinDrag) return;
    this.previewLayer.replaceChildren();
    if (this.earthHidden) return;
    // 漂流瓶選落點：丟的地方 1 km 的虛線圈（雷達的距離是等比例，圓還是圓）
    const pr = this.pickRange;
    if (pr && !this.inSpace) {
      const c = polar(pr.bearing - this.heading, this.ratio(pr.distanceKm) * (R - 8));
      this.previewLayer.appendChild(el('circle', { class: 'pick-range', cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: (this.ratio(pr.radiusKm) * (R - 8)).toFixed(1) }));
    }
    // 跟活動圖示一樣固定螢幕大小（BLIP_PX）
    const bs = this.blipScale();
    for (const pv of this.previews) {
      const angle = pv.bearing - this.heading;
      const ratio = this.ratio(pv.distanceKm);
      const lim = this.edgeR(angle);
      const out = ratio * (R - 8) > lim;
      if ((this.inSpace || this.fill) && out) continue;
      const p0 = polar(angle, Math.min(ratio * (R - 8), lim));
      // 同一點的錯開（畫面外貼在外圈的不錯開）
      const fa = pv.fan && !out ? (2 * Math.PI * pv.fan[0]) / pv.fan[1] - Math.PI / 2 : null;
      const p = fa === null ? p0 : { x: p0.x + Math.cos(fa) * PREVIEW_FAN_PX * bs, y: p0.y + Math.sin(fa) * PREVIEW_FAN_PX * bs };
      const drag = !!pv.drag && !out;
      const g = el('g', { class: `preview-pin${out ? ' out' : ''}${drag ? ' drag' : ''}${pv.bottle ? ' bottle-pin' : ''}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${bs.toFixed(4)})` });
      g.dataset.i = String(this.previews.indexOf(pv));
      g.dataset.s = bs.toFixed(4);
      g.dataset.x = p.x.toFixed(1);
      g.dataset.y = p.y.toFixed(1);
      // 手指比標記大：按得到的範圍大一點（v1.844 20 → 26）
      if (drag) g.appendChild(el('circle', { class: 'hit', r: 26 }));
      g.appendChild(el('circle', { class: 'pulse', r: 11 }));
      g.appendChild(el('circle', { class: 'ring', r: out ? 7 : 11 }));
      if (pv.bottle && !out) {
        const ink = el('g', { class: 'pin-bottle' });
        ink.innerHTML = `<path class="glass" d="${BOTTLE_PATH}" transform="rotate(-20)" />${LETTER_SCROLL}${BOTTLE_CORK}`;
        g.appendChild(ink);
      } else if (pv.glyph && !out) {
        const ink = el('g', { class: 'glyph', transform: 'scale(0.9)' });
        ink.innerHTML = glyphSvg(pv.glyph, 'currentColor');
        g.appendChild(ink);
      } else g.appendChild(el('circle', { class: 'core', r: out ? 2.5 : 3.5 }));
      if (!out) {
        const anchor = anchorAt(p.x);
        const t = el('text', { class: 'label', 'text-anchor': anchor, x: anchor === 'end' ? 10 : anchor === 'start' ? -10 : 0, y: 27 });
        t.textContent = pv.label;
        g.appendChild(t);
        if (drag) {
          const hint = el('text', { class: 'label drag-hint', 'text-anchor': anchor, x: anchor === 'end' ? 10 : anchor === 'start' ? -10 : 0, y: 40 });
          hint.textContent = pv.hint ?? '拖到正確的位置';
          g.appendChild(hint);
        }
      }
      const title = el('title');
      title.textContent = pv.bottle ? pv.label : `還沒放上雷達：${pv.label}`;
      g.appendChild(title);
      this.previewLayer.appendChild(g);
    }
  }

  /** 你的 GPS 位置（全螢幕鋪滿時才畫）；null 是不知道（還沒定位、定位被拒） */
  setYou(you: RadarYou | null): void {
    const key = JSON.stringify(you);
    if (key === this.youKey) return;
    this.youKey = key;
    this.you = you;
    this.drawYou();
  }

  /**
   * 全螢幕鋪滿時（正中間的點拿掉了）像 Google 地圖一樣畫你的位置：白邊的藍點、淡藍的誤差圈，
   * 開了指北針再加一道朝手機方向的光（雷達跟著轉，所以一直朝上）。拖曳移開了就跟著地圖走，畫面外不畫；太空裡不畫。
   * 藍點在最上面那一層（youTop），誤差圈、光束在光點下面（不把圖示染成藍的）
   */
  private drawYou(): void {
    this.youLayer.replaceChildren();
    this.youTop.replaceChildren();
    const you = this.you;
    if (!you || !this.fill || this.inSpace) return;
    const angle = you.bearing - this.heading;
    const r = this.ratio(you.distanceKm) * (R - 8);
    if (r > this.edgeR(angle, -10)) return;
    const p = r > 0 ? polar(angle, r) : { x: C, y: C };
    // 點、光束照螢幕像素畫（一個 SVG 單位是幾像素：短邊 = SIZE），裡面的形狀用 scale 縮回來
    const px = this.squarePx > 0 ? this.squarePx / SIZE : 1;
    const transform = `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${(1 / px).toFixed(4)})`;
    const g = el('g', { transform });
    // 誤差圈（像素）比白邊還小就不畫
    const acc = you.accuracyKm ? (you.accuracyKm / this.scaleKm) * (R - 8) * px : 0;
    if (acc > YOU_RING_PX + 1) g.appendChild(el('circle', { class: 'you-accuracy', r: acc.toFixed(1) }));
    if (this.svg.classList.contains('heading-live')) {
      const a = polar(-YOU_BEAM_DEG, YOU_BEAM_PX);
      const b = polar(YOU_BEAM_DEG, YOU_BEAM_PX);
      const [ax, ay, bx, by] = [a.x - C, a.y - C, b.x - C, b.y - C].map((v) => v.toFixed(1));
      // 光束從點往外越來越淡（漸層的圓心在點上，照這一層的像素座標）
      g.appendChild(el('path', { class: 'you-beam', fill: 'url(#rg-you-beam)', d: `M 0 0 L ${ax} ${ay} A ${YOU_BEAM_PX} ${YOU_BEAM_PX} 0 0 1 ${bx} ${by} Z` }));
    }
    this.youLayer.appendChild(g);
    const dot = el('g', { transform });
    dot.append(el('circle', { class: 'you-ring', r: YOU_RING_PX }), el('circle', { class: 'you-dot', r: YOU_DOT_PX }));
    this.youTop.appendChild(dot);
  }

  /** 搜尋到的地點（null 是拿掉針）：全螢幕鋪滿時才畫 */
  setFound(found: RadarFound | null): void {
    const key = JSON.stringify(found);
    if (key === this.foundKey) return;
    this.foundKey = key;
    this.found = found;
    this.drawFound();
  }

  /** 針的尖端在畫面上的位置；不畫（不是全螢幕、太空裡、畫面外）是 null */
  private foundXY(): { x: number; y: number } | null {
    const f = this.found;
    if (!f || !this.fill || this.inSpace) return null;
    const angle = f.bearing - this.heading;
    const r = this.ratio(f.distanceKm) * (R - 8);
    if (r > this.edgeR(angle, -10)) return null;
    return r > 0 ? polar(angle, r) : { x: C, y: C };
  }

  /**
   * 像 Google 地圖插一根紅色的針，名稱寫在下面；換了地點才重新插（針落下來、彈一下），拖曳、縮放只移位置。
   * 跟你的位置一樣照螢幕像素畫，不跟著縮放變大變小
   */
  private drawFound(): void {
    const f = this.found;
    const p = this.foundXY();
    let g = this.foundLayer.firstElementChild as SVGGElement | null;
    if (!f) {
      g?.remove();
      return;
    }
    if (!g || g.dataset.id !== f.id) {
      g?.remove();
      g = el('g', { class: 'found-pin' }) as SVGGElement;
      g.dataset.id = f.id;
      const drop = el('g', { class: 'found-drop' });
      drop.appendChild(el('ellipse', { class: 'found-shadow', cx: 0, cy: 0, rx: 5, ry: 2 }));
      drop.appendChild(el('path', { class: 'found-body', d: FOUND_PIN }));
      drop.appendChild(el('circle', { class: 'found-hole', cx: 0, cy: FOUND_HEAD_Y, r: 3.4 }));
      g.appendChild(drop);
      const t = el('text', { class: 'found-label', 'text-anchor': 'middle', y: 16 });
      t.textContent = f.label;
      g.appendChild(t);
      const title = el('title');
      title.textContent = `搜尋到的地點：${f.label}`;
      g.appendChild(title);
      this.foundLayer.appendChild(g);
    }
    if (!p) {
      g.style.display = 'none';
      return;
    }
    g.style.display = '';
    const px = this.squarePx > 0 ? this.squarePx / SIZE : 1;
    g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${(1 / px).toFixed(4)})`);
  }

  /** 播放規劃時的小車、小人（null 是收掉）：每一格只移這一個，雷達其他的不重畫 */
  setMover(m: RadarMover | null): void {
    this.mover = m;
    this.drawMover();
  }
  /** 照螢幕像素畫，不跟著縮放變大變小；走出畫面的不畫 */
  private drawMover(): void {
    const m = this.mover;
    let g = this.moverLayer.firstElementChild as SVGGElement | null;
    if (!m || this.inSpace) {
      g?.remove();
      return;
    }
    if (!g || g.dataset.look !== m.look) {
      g?.remove();
      g = el('g', { class: `mover-one ${m.look}` }) as SVGGElement;
      g.dataset.look = m.look;
      g.innerHTML = `<g class="mv-park"><g class="mv-turn">${MOVER_SVG[m.look]}</g></g>`;
      this.moverLayer.appendChild(g);
    }
    const angle = m.bearing - this.heading;
    const r = this.ratio(m.distanceKm) * (R - 8);
    const far = r > (this.fill ? this.edgeR(angle, 0) : R - 8);
    g.style.display = far ? 'none' : '';
    if (far) return;
    const p = r > 0 ? polar(angle, r) : { x: C, y: C };
    const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${k.toFixed(4)})`);
    g.classList.toggle('parked', m.parked);
    g.classList.toggle('going', m.going);
    // 飛機照方向轉；車、人、船只分左右，差不多直上直下的照原本的
    const turn = m.turn - this.heading;
    const side = Math.sin((turn * Math.PI) / 180);
    const body = g.querySelector('.mv-turn') as SVGGElement;
    if (m.look === 'plane') body.setAttribute('transform', `rotate(${turn.toFixed(1)})`);
    else if (Math.abs(side) > 0.15) body.setAttribute('transform', `scale(${side < 0 ? -1 : 1} 1)`);
  }

  private pathOf(points: Array<{ bearing: number; distanceKm: number }>, close = false): string {
    const d = points
      .map((pt, i) => {
        const p = polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8));
        return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join(' ');
    return close ? `${d} Z` : d;
  }

  /**
   * 街道：大路、其他街道各合成一條 path（線很多，一條一個元素太慢）。
   * 拖曳時（loose）多畫外面一圈（範圍的 1/4），之後只平移整層，移出那一圈才重建（16 km 內的街道很多，每一格重建手機會卡）
   */
  /**
   * 道路切成跟畫面差不多大的格子（v1.720：一張圖磚常常比畫面大很多，整張畫進去瀏覽器每一格要處理的線太多）：
   * 格子是錨點座標裡邊長 cellKm 的正方形（畫面寬的四分之一到一半），每一格只放跟它重疊的那一段（線切在格子邊上，
   * 綠地多重疊一點點才不會有縫），照比例 cellK 畫好留著；拖曳時整層平移，新進畫面的格子才畫、出了畫面的拿掉，已經畫好的完全不動。
   * 縮放中（v1.759）也用畫好的格子，整層放大縮小（以前每一格把畫面裡的線全部重畫，手機上拉近時很卡）：線的粗細用 --sw 抵銷縮放，
   * 縮小時新露出來的地方照 cellK 補畫格子；縮放超過 2 倍（CELL_ZOOM_MAX）照現在的比例重畫一次，停了（TILE_SETTLE_MS）也照新的比例重畫
   */
  private cells = new Map<string, { parts: Array<SVGPathElement | null>; src: string }>();
  private cellKm = 0;
  private cellK = 0;
  private tileFrame: { frame: number; fill: boolean; unit: number } | null = null;
  /** 綠地、河湖、河、溪、海岸線、小路、大路幾層（由下往上），每層一組格子 */
  private tileLayers: SVGGElement[] = [];
  private tileLastK = 0;
  private tileKAt = 0;
  private tileSettle = 0;
  /** 圖磚資料的編號（換了資料，用到它的格子要重畫） */
  private tileIds = new WeakMap<RadarStreetTile, number>();
  private tileIdNext = 1;
  /** 每張圖磚的線照位置分到 16×16 的小方格（只查附近的線） */
  private tileIndex = new WeakMap<RadarStreetTile, TileIndex>();
  private indexStamp = 0;

  /**
   * 捷運、輕軌路線：路徑是離錨點的公里，整層照比例、方向、位移放（線的粗細不跟著縮放，non-scaling-stroke）；
   * 路線換了（換錨點、載入）才重建，平常只改 transform
   */
  private drawMetro(): void {
    const list = this.inSpace ? null : (this.streets?.metro ?? null);
    if (list !== this.metroShown) {
      this.metroShown = list;
      this.metroLayer.replaceChildren();
      // 先畫每條線的白邊（跟地名一樣的外框色），再畫顏色：交會的地方顏色不會被別條線的白邊蓋住
      for (const m of list ?? []) this.metroLayer.appendChild(el('path', { class: 'metro-casing', d: m.d }));
      for (const m of list ?? []) this.metroLayer.appendChild(el('path', { class: 'metro-line', d: m.d, stroke: m.color }));
    }
    if (!list) {
      this.metroLayer.removeAttribute('transform');
      return;
    }
    const k = (R - 8) / this.scaleKm;
    const [sx, sy] = this.streetShift;
    this.metroLayer.setAttribute('transform', `translate(${C} ${C}) rotate(${(-this.heading).toFixed(2)}) scale(${k.toFixed(5)}) translate(${(-sx).toFixed(4)} ${sy.toFixed(4)})`);
  }

  private drawStreets(): void {
    const s = this.streets;
    if (!s || this.inSpace) {
      this.streetLayer.replaceChildren();
      this.streetLayer.removeAttribute('transform');
      this.cells.clear();
      this.tileFrame = null;
      this.tileLayers = [];
      return;
    }
    const k = (R - 8) / this.scaleKm;
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const now = performance.now();
    if (k !== this.tileLastK) {
      if (this.tileLastK !== 0) {
        this.tileKAt = now;
        window.clearTimeout(this.tileSettle);
        this.tileSettle = window.setTimeout(() => {
          this.tileSettle = 0;
          this.draw();
        }, TILE_SETTLE_MS + 20);
      }
      this.tileLastK = k;
    }
    const zooming = now - this.tileKAt < TILE_SETTLE_MS;
    const f = this.tileFrame;
    if (!f || f.frame !== s.frame || f.fill !== this.fill || f.unit !== unit || this.tileLayers.length === 0) {
      this.streetLayer.replaceChildren();
      this.tileLayers = TILE_CLASSES.map(([cls]) => this.streetLayer.appendChild(el('g', { class: `tl-${cls.split(' ').at(-1)}` })) as SVGGElement);
      this.cells.clear();
      this.cellK = 0;
      this.tileFrame = { frame: s.frame, fill: this.fill, unit };
    }
    const [sx, sy] = this.streetShift;
    const half = this.scaleKm * this.reach * 1.05;
    // 看得到的範圍（公里，往東、往北的一半）：全螢幕是畫面的長方形，平常是外圈；指北針轉了取轉過的外框
    const [vx0, vy0] = this.fill ? [RADAR_VIEW.hx / k, RADAR_VIEW.hy / k] : [this.scaleKm, this.scaleKm];
    const hr = (this.heading * Math.PI) / 180;
    const [vx, vy] = [Math.abs(vx0 * Math.cos(hr)) + Math.abs(vy0 * Math.sin(hr)), Math.abs(vx0 * Math.sin(hr)) + Math.abs(vy0 * Math.cos(hr))];
    // 格子照 cellK 畫：停著、拖曳時比例、格子大小變了全部重畫（縮放停了那一次）；縮放中比 cellK 大小超過 2 倍才重畫
    const ideal = 2 ** Math.floor(Math.log2(half));
    const zoom = this.cellK > 0 ? k / this.cellK : 0;
    if (zooming ? !(zoom >= 1 / CELL_ZOOM_MAX && zoom <= CELL_ZOOM_MAX) : this.cellK !== k || this.cellKm !== ideal) {
      for (const g of this.tileLayers) g.replaceChildren();
      this.cells.clear();
      this.cellK = k;
      this.cellKm = ideal;
    }
    const ck = this.cellK;
    const scale = ck === k ? '' : ` scale(${(k / ck).toFixed(5)})`;
    this.streetLayer.setAttribute('transform', `translate(${C} ${C}) rotate(${(-this.heading).toFixed(2)})${scale} translate(${(-ck * sx).toFixed(2)} ${(ck * sy).toFixed(2)})`);
    // 線的粗細不跟著縮放（styles.css 的 stroke-width 乘 --sw）
    if (scale) this.streetLayer.style.setProperty('--sw', (ck / k).toFixed(4));
    else this.streetLayer.style.removeProperty('--sw');
    const c = this.cellKm;
    // 畫面附近（多一成）的格子
    const [mx, my] = [vx * 1.1, vy * 1.1];
    const want = new Set<string>();
    for (let i = Math.floor((sx - mx) / c); i <= Math.floor((sx + mx) / c); i++) {
      for (let j = Math.floor((sy - my) / c); j <= Math.floor((sy + my) / c); j++) {
        const key = `${i},${j}`;
        want.add(key);
        const rect: [number, number, number, number] = [i * c, j * c, (i + 1) * c, (j + 1) * c];
        const tiles = s.tiles.filter((t) => !(t.box[2] < rect[0] || t.box[0] > rect[2] || t.box[3] < rect[1] || t.box[1] > rect[3]));
        const src = tiles.map((t) => this.tileId(t)).join(',');
        const cur = this.cells.get(key);
        if (cur && cur.src === src) continue;
        if (cur) for (const p of cur.parts) p?.remove();
        const ds = this.streetPaths(tiles, rect, ck);
        const parts = ds.map((d, n) => (d ? (el('path', { class: TILE_CLASSES[n][0], d, ...TILE_CLASSES[n][1] }) as SVGPathElement) : null));
        parts.forEach((p, n) => p && this.tileLayers[n].appendChild(p));
        this.cells.set(key, { parts, src });
      }
    }
    // 出了畫面的拿掉（縮放中拉近時留著：畫面外的格子不畫，等停了重畫一次就清掉）
    if (zooming) return;
    for (const [key, cur] of this.cells) {
      if (want.has(key)) continue;
      for (const p of cur.parts) p?.remove();
      this.cells.delete(key);
    }
  }

  private tileId(t: RadarStreetTile): number {
    let id = this.tileIds.get(t);
    if (id === undefined) {
      id = this.tileIdNext++;
      this.tileIds.set(t, id);
    }
    return id;
  }

  /** 圖磚的索引（第一次用到才建）：綠地、海岸線、小路、大路各自照範圍分到 TILE_GRID×TILE_GRID 的小方格 */
  private indexOf(t: RadarStreetTile): TileIndex {
    let ix = this.tileIndex.get(t);
    if (ix) return ix;
    const [x0, y0, x1, y1] = t.box;
    const cw = Math.max(1e-9, (x1 - x0) / TILE_GRID);
    const ch = Math.max(1e-9, (y1 - y0) / TILE_GRID);
    const kinds = tileKinds(t).map((list, n) => (n < TILE_AREAS ? (list as Float64Array[][]).map((p) => p[0]) : (list as Float64Array[]))).map((list) => {
      const boxes = new Float64Array(list.length * 4);
      const buckets: number[][] = Array.from({ length: TILE_GRID * TILE_GRID }, () => []);
      list.forEach((l, n) => {
        let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
        for (let q = 0; q < l.length; q += 2) {
          a = Math.min(a, l[q]);
          c = Math.max(c, l[q]);
          b = Math.min(b, l[q + 1]);
          d = Math.max(d, l[q + 1]);
        }
        boxes.set([a, b, c, d], n * 4);
        const clamp = (v: number): number => Math.max(0, Math.min(TILE_GRID - 1, v));
        for (let gi = clamp(Math.floor((a - x0) / cw)); gi <= clamp(Math.floor((c - x0) / cw)); gi++) {
          for (let gj = clamp(Math.floor((b - y0) / ch)); gj <= clamp(Math.floor((d - y0) / ch)); gj++) buckets[gi * TILE_GRID + gj].push(n);
        }
      });
      return { boxes, buckets, stamp: new Uint32Array(list.length) };
    });
    ix = { x0, y0, cw, ch, kinds };
    this.tileIndex.set(t, ix);
    return ix;
  }

  /** 圖磚裡範圍跟 rect 碰到的第 kind 種的編號 */
  private query(t: RadarStreetTile, kind: number, rect: [number, number, number, number]): number[] {
    const ix = this.indexOf(t);
    const kd = ix.kinds[kind];
    const stamp = ++this.indexStamp;
    const clamp = (v: number): number => Math.max(0, Math.min(TILE_GRID - 1, v));
    const out: number[] = [];
    for (let gi = clamp(Math.floor((rect[0] - ix.x0) / ix.cw)); gi <= clamp(Math.floor((rect[2] - ix.x0) / ix.cw)); gi++) {
      for (let gj = clamp(Math.floor((rect[1] - ix.y0) / ix.ch)); gj <= clamp(Math.floor((rect[3] - ix.y0) / ix.ch)); gj++) {
        for (const n of kd.buckets[gi * TILE_GRID + gj]) {
          if (kd.stamp[n] === stamp) continue;
          kd.stamp[n] = stamp;
          const b = n * 4;
          if (kd.boxes[b + 2] < rect[0] || kd.boxes[b] > rect[2] || kd.boxes[b + 3] < rect[1] || kd.boxes[b + 1] > rect[3]) continue;
          out.push(n);
        }
      }
    }
    return out;
  }

  /**
   * 長方形 rect（錨點的公里）裡的道路照比例 k 畫成四層的路徑字串（綠地、海岸線、小路、大路）：座標是 (k × 往東, −k × 往北)，北在上，
   * 位移、指北針轉向在整層的 transform。線切在 rect（格子）邊上，綠地往外多切 2 個單位（相鄰格子重疊，不透明，看不出接縫），
   * 整條在裡面的不用切。畫面上離上一點太近的點省略（線 1.5、綠地 3 個單位），太小的綠地不畫
   */
  private streetPaths(tiles: RadarStreetTile[], rect: [number, number, number, number], k: number): string[] {
    const inside = (b: Float64Array, n: number, r: [number, number, number, number]): boolean => b[n * 4] >= r[0] && b[n * 4 + 1] >= r[1] && b[n * 4 + 2] <= r[2] && b[n * 4 + 3] <= r[3];
    const pts = (xs: ArrayLike<number>, tol: number, close: boolean): string => {
      let d = '';
      let px = Infinity;
      let py = Infinity;
      const n = xs.length / 2;
      for (let q = 0; q < n; q++) {
        const x = k * xs[2 * q];
        const y = -k * xs[2 * q + 1];
        if (q > 0 && q < n - 1 && Math.abs(x - px) + Math.abs(y - py) < tol) continue;
        d += `${q === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
        px = x;
        py = y;
      }
      return d && close ? `${d}Z` : d;
    };
    const out = TILE_CLASSES.map(() => '');
    for (const t of tiles) {
      const all = tileKinds(t);
      for (let kind = TILE_AREAS; kind < all.length; kind++) {
        const list = all[kind] as Float64Array[];
        if (list.length === 0) continue;
        const boxes = this.indexOf(t).kinds[kind].boxes;
        for (const n of this.query(t, kind, rect)) {
          if (inside(boxes, n, rect)) out[kind] += pts(list[n], 1.5, false);
          else for (const piece of clipLine(list[n], rect)) out[kind] += pts(piece, 1.5, false);
        }
      }
      if (!this.fill) continue;
      const e = 2 / k;
      const gr: [number, number, number, number] = [rect[0] - e, rect[1] - e, rect[2] + e, rect[3] + e];
      for (let kind = 0; kind < TILE_AREAS; kind++) {
        const polys = all[kind] as Float64Array[][];
        if (polys.length === 0) continue;
        const gboxes = this.indexOf(t).kinds[kind].boxes;
        for (const n of this.query(t, kind, gr)) {
          const whole = inside(gboxes, n, gr);
          for (const r of polys[n]) {
            let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
            for (let q = 0; q < r.length; q += 2) {
              x0 = Math.min(x0, r[q]);
              x1 = Math.max(x1, r[q]);
              y0 = Math.min(y0, r[q + 1]);
              y1 = Math.max(y1, r[q + 1]);
            }
            if ((x1 - x0) * k < 4 && (y1 - y0) * k < 4) continue;
            const ring = whole ? r : clipRing(r, gr);
            if (ring.length >= 6) out[kind] += pts(ring, 3, true);
          }
        }
      }
    }
    return out;
  }

  /**
   * 地名照排好的順序一個一個放：整個字都在畫面裡、不跟已經放的字重疊、不壓在正中間（你的位置）、光點和它下面的字（還有多久）、
   * 選取的光點名稱、星星上才寫，滿了就停。每次重畫都重新排（v1.700 使用者說雷達上有東西時地標顯示不出來：
   * 以前跟道路一起排，活動還沒抓到時就排好了，光點後來蓋在字上）；指北針轉了一起重排，字一直是正的
   */
  /**
   * 地名要像 Google 地圖那樣移動（v1.710 使用者說移動時文字一直改變位置，盡量不要變更畫面）：每一格都排，但寫出來的名稱一直留在原本的位置
   * （跟著地圖走、挪過的照原本挪的），先排、只試原本的位置；被擋住或出了畫面就淡出，還在移動就記著，回得去就在原地淡入；
   * 空出來的地方再照重要的順序補上新的（淡入）。停下來（拖完、縮放或轉動後 LABEL_SETTLE_MS）被擋住的才試別的位置。
   * <text> 照「種類|名稱|位置」一直沿用，淡入淡出用 CSS（v1.709 拖曳時整層平移、停了才排，使用者說移動中就出現文字比較順）
   */
  private labelShown = new Map<string, [number, number]>();
  private labelHidden = new Map<string, [number, number]>();
  private labelEls = new Map<string, SVGTextElement | SVGGElement>();
  /** 門牌上次排的時候的位置、比例、方向（拖曳中門牌整層平移，不一個一個重排；2026-12-02 門牌 150 個，一格一格排拖起來會卡） */
  private houseAt: { sx: number; sy: number; k: number; heading: number; unit: number } | null = null;
  /** 淡出中的（什麼時候開始淡出），淡完才拿掉 */
  private labelOff = new Map<string, number>();
  /** 上一格的比例、指北針角度和最後一次變的時間：變了 LABEL_SETTLE_MS 內算還在縮放、轉動 */
  private labelLast = { k: 0, heading: 0, at: 0 };
  private labelSettle = 0;
  private labelArgs: [Array<{ x: number; y: number }>, Array<{ left: number; right: number; top: number; bottom: number }>] | null = null;
  private drawPlaceLabels(blips: Array<{ x: number; y: number }>, blipLabels: Array<{ left: number; right: number; top: number; bottom: number }>): void {
    this.labelArgs = [blips, blipLabels];
    const s = this.streets;
    const labels = s?.labels ?? [];
    if (!this.fill || this.inSpace || labels.length === 0) {
      this.placeLabelLayer.replaceChildren();
      this.labelEls.clear();
      this.labelOff.clear();
      this.labelShown.clear();
      this.labelHidden.clear();
      this.houseAt = null;
      return;
    }
    const k = (R - 8) / this.scaleKm;
    const now = performance.now();
    if (k !== this.labelLast.k || this.heading !== this.labelLast.heading) {
      this.labelLast = { k, heading: this.heading, at: now };
      // 縮放、轉動停了再排一次（被擋住的這時才試別的位置）
      window.clearTimeout(this.labelSettle);
      this.labelSettle = window.setTimeout(() => {
        this.labelSettle = 0;
        if (this.labelArgs) this.drawPlaceLabels(...this.labelArgs);
      }, LABEL_SETTLE_MS + 20);
    }
    const moving = this.panning || this.panFling !== 0 || now - this.labelLast.at < LABEL_SETTLE_MS;
    const noLabel = s?.noLabel ?? [];
    const h0 = (this.heading * Math.PI) / 180;
    const cos = Math.cos(h0);
    const sin = Math.sin(h0);
    const [sx, sy] = this.streetShift;
    /** you：你的位置（畫在名稱上面）：已經寫出來的名稱不用讓（移動時經過中間不消失，v1.714 使用者說臺灣科技大學移動時會消失），新的才讓 */
    type Box = { l: number; r: number; t: number; b: number; you?: boolean };
    const taken: Box[] = [];
    // 光點和下面「還有多久」的字、選取的光點名稱
    const bs = this.blipScale();
    for (const p of blips) taken.push({ l: p.x - 18 * bs, r: p.x + 18 * bs, t: p.y - 11 * bs, b: p.y + 24 * bs });
    for (const q of blipLabels) taken.push({ l: q.left, r: q.right, t: q.top, b: q.bottom });
    // 不能寫的範圍：四個角轉成畫面座標，取外框
    for (const [w, so, e, n] of noLabel) {
      const pts = [[w, so], [e, so], [e, n], [w, n]].map(([x, y]) => ({ x: C + k * ((x - sx) * cos - (y - sy) * sin), y: C - k * ((y - sy) * cos + (x - sx) * sin) }));
      taken.push({ l: Math.min(...pts.map((p) => p.x)), r: Math.max(...pts.map((p) => p.x)), t: Math.min(...pts.map((p) => p.y)), b: Math.max(...pts.map((p) => p.y)) });
    }
    const block = (x: number, y: number, r: number): void => {
      taken.push({ l: x - r, r: x + r, t: y - r, b: y + r });
    };
    taken.push({ l: C - 9, r: C + 9, t: C - 9, b: C + 9, you: true });
    // 刻度圈上寫的公里數不用讓：地名只有全螢幕寫，那時刻度圈藏起來了（v1.710：以前也讓，畫面上方中間有一塊看不到的地方寫不了，拖過去的名稱會閃一下）
    for (const it of this.landmarks) {
      const ratio = this.ratio(it.distanceKm);
      if (ratio > 1.1) continue;
      const p = polar(it.bearing - this.heading, ratio * (R - 8));
      block(p.x, p.y, 10 * bs);
    }
    const inView = (x: number, y: number): boolean => Math.hypot(x - C, y - C) <= this.edgeR((Math.atan2(x - C, C - y) * 180) / Math.PI) - 2;
    // 一個螢幕像素是幾個 SVG 單位
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    // 搜尋到的地點的針和下面的名稱
    const fp = this.foundXY();
    if (fp && this.found) {
      const half = Math.max(10, (this.found.label.length * FOUND_LABEL_PX) / 2 + 3) * unit;
      taken.push({ l: fp.x - half, r: fp.x + half, t: fp.y - 30 * unit, b: fp.y + 21 * unit });
    }
    let g = this.placeLabelLayer.firstElementChild as SVGGElement | null;
    if (!g) {
      g = el('g', { class: 'place-labels' }) as SVGGElement;
      this.placeLabelLayer.appendChild(g);
    }
    g.setAttribute('stroke-width', (2.5 * unit).toFixed(2));
    // 門牌一層（畫在其他名稱下面）：拖曳中（比例、方向沒變）整層平移，停了再一個一個排
    let hg = g.querySelector<SVGGElement>(':scope > g.house-labels');
    if (!hg) {
      hg = el('g', { class: 'house-labels' }) as SVGGElement;
      g.prepend(hg);
    }
    const ha = this.houseAt;
    const houseSlide = moving && !!ha && ha.k === k && ha.heading === this.heading && ha.unit === unit;
    if (houseSlide) {
      const [dx, dy] = [sx - ha.sx, sy - ha.sy];
      hg.setAttribute('transform', `translate(${(-k * (dx * cos - dy * sin)).toFixed(1)} ${(k * (dy * cos + dx * sin)).toFixed(1)})`);
    } else {
      hg.removeAttribute('transform');
      this.houseAt = { sx, sy, k, heading: this.heading, unit };
    }
    const keyOf = (lb: RadarLabel): string => lb.key ?? `${lb.kind}|${lb.text}`;
    const byKey = new Map<string, RadarLabel>();
    // 門牌整層平移中：門牌不排（連排序都不用，幾百個每一格排會卡）
    for (const lb of labels) if (!(houseSlide && lb.kind === 'house') && !byKey.has(keyOf(lb))) byKey.set(keyOf(lb), lb);
    // 照重要的順序排（明顯比較重要的可以擠掉已經寫出來的，像 Google 地圖；v1.713：以前已經寫出來的一律先排，
    // 先載入的地標把後來才到的路名、車站擋在外面）；已經寫出來的多算 PLACE_LABEL_KEEP，一樣重要的已經寫出來的先、移動中被擋住記著的再來，最後才是新的
    const rank = (key: string): number => (this.labelShown.has(key) ? 0 : this.labelHidden.has(key) ? 1 : 2);
    const queue: Array<[string, RadarLabel, [number, number] | null]> = [...byKey]
      .map(([key, lb], i) => ({ key, lb, i, r: rank(key), p: (lb.pri ?? 0) + (rank(key) < 2 ? PLACE_LABEL_KEEP : 0) }))
      .sort((a, b) => b.p - a.p || a.r - b.r || a.i - b.i)
      .map(({ key, lb }) => [key, lb, this.labelShown.get(key) ?? this.labelHidden.get(key) ?? null]);
    /** 名稱中間在畫面上的位置（挪過的照挪的） */
    const at = (lb: RadarLabel, [ox, oy]: [number, number]): [number, number] => {
      const dx = lb.x - sx;
      const dy = lb.y - sy;
      return [C + k * (dx * cos - dy * sin) + ox, C - k * (dy * cos + dx * sin) + oy];
    };
    /**
     * 路名沿著路寫（v1.722 使用者說路名沿著路寫）：每個字的中心，從路名那一點往兩邊沿著路排，字距一個字寬多一點，
     * 字保持正的；橫的從左往右、直的從上往下讀。路在畫面上太短、彎得太急（字擠在一起）就是 null，照舊橫著寫在那一點
     */
    const alongMemo = new Map<RadarLabel, Array<[number, number, number?]> | null>();
    const along = (lb: RadarLabel, fs: number): Array<[number, number, number?]> | null => {
      if (alongMemo.has(lb)) return alongMemo.get(lb)!;
      const pos = alongRoad(lb, fs);
      alongMemo.set(lb, pos);
      return pos;
    };
    const alongRoad = (lb: RadarLabel, fs: number): Array<[number, number, number?]> | null => {
      const path = lb.path;
      const abc = isAlphabetic(lb.text);
      const units = abc ? letterUnits(lb.text) : labelUnits(lb.text);
      const n = units.length;
      if (!path || path.length < 4 || n < 2) return null;
      const P: number[] = [];
      for (let q = 0; q < path.length; q += 2) {
        const dx = path[q] - sx;
        const dy = path[q + 1] - sy;
        P.push(C + k * (dx * cos - dy * sin), C - k * (dy * cos + dx * sin));
      }
      const L = [0];
      for (let q = 2; q < P.length; q += 2) L.push(L[L.length - 1] + Math.hypot(P[q] - P[q - 2], P[q + 1] - P[q - 1]));
      const total = L[L.length - 1];
      let i0 = lb.pathAt ?? 0;
      if (lb.pathAt === undefined) {
        const [ax, ay] = at(lb, [0, 0]);
        for (let q = 0; q < P.length; q += 2) if (Math.hypot(P[q] - ax, P[q + 1] - ay) < Math.hypot(P[2 * i0] - ax, P[2 * i0 + 1] - ay)) i0 = q / 2;
      }
      // 路在那一點橫的還是直的（數字那一格多長）
      const [qa, qb] = [Math.max(0, i0 - 1), Math.min(P.length / 2 - 1, i0 + 1)];
      const flat = Math.abs(P[2 * qb] - P[2 * qa]) >= Math.abs(P[2 * qb + 1] - P[2 * qa + 1]);
      const offs = (abc ? unitOffsets(units.map(letterEm), LETTER_GAP_EM) : unitOffsets(unitEms(units, flat))).map((o) => o * fs);
      const span = offs[n - 1];
      if (total < span + fs * 0.5) return null;
      const s0 = Math.max(fs * 0.25, Math.min(total - span - fs * 0.25, L[i0] - span / 2));
      const pointAt = (sv: number): [number, number] => {
        let seg = 0;
        while (seg < L.length - 2 && L[seg + 1] < sv) seg++;
        const t = (sv - L[seg]) / (L[seg + 1] - L[seg] || 1);
        return [P[2 * seg] + t * (P[2 * seg + 2] - P[2 * seg]), P[2 * seg + 1] + t * (P[2 * seg + 3] - P[2 * seg + 1])];
      };
      // 橫的從左往右、直的從上往下讀：反了的話第一格從另一頭開始
      const [a0, a1] = [pointAt(s0), pointAt(s0 + span)];
      const back = abc || Math.abs(a1[0] - a0[0]) >= Math.abs(a1[1] - a0[1]) ? a1[0] < a0[0] : a1[1] < a0[1];
      const centers = offs.map((o) => pointAt(back ? s0 + span - o : s0 + o));
      for (let j = 1; j < n; j++) if (Math.hypot(centers[j][0] - centers[j - 1][0], centers[j][1] - centers[j - 1][1]) < (offs[j] - offs[j - 1]) * 0.75) return null;
      // 一格展開成一個字一個：數字擠在那一格（橫的路順著路，直的路橫著）
      const pos: Array<[number, number, number?]> = [];
      // 字母：每個字母順著路轉（從左往右讀，不會倒過來）
      if (abc) {
        units.forEach((u, j) => {
          const [pa, pb] = [centers[Math.max(0, j - 1)], centers[Math.min(n - 1, j + 1)]];
          const a = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
          for (const _ of u) pos.push([...centers[j], a]);
        });
        return pos;
      }
      for (let j = 0; j < n; j++) {
        const chars = [...units[j]];
        const [cx, cy] = centers[j];
        // 疊在一起的字（泰文）都在同一個位置
        if (!/^[0-9]/.test(units[j])) {
          chars.forEach(() => pos.push([cx, cy]));
          continue;
        }
        let [ux, uy] = [1, 0];
        if (flat && chars.length > 1) {
          const [pa, pb] = [centers[Math.max(0, j - 1)], centers[Math.min(n - 1, j + 1)]];
          const l = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
          [ux, uy] = pb[0] >= pa[0] ? [(pb[0] - pa[0]) / l, (pb[1] - pa[1]) / l] : [(pa[0] - pb[0]) / l, (pa[1] - pb[1]) / l];
        }
        chars.forEach((_, i) => {
          const o = (i - (chars.length - 1) / 2) * DIGIT_EM * fs;
          pos.push([cx + o * ux, cy + o * uy]);
        });
      }
      return pos;
    };
    // 位置直接寫在 x、y（沿著路的一個字一個）：試過 transform（樣式要重算）、一個字一個 <text>（元素太多），都比較慢
    const place = (t: SVGTextElement | SVGGElement, lb: RadarLabel, off: [number, number], fs: number): void => {
      // 車站：小方塊畫在站的位置，名稱在右邊（off 往右）或左邊；一整組用 transform 移（車站不多）
      if (lb.kind === 'station') {
        const [ax, ay] = at(lb, [0, 0]);
        t.setAttribute('transform', `translate(${ax.toFixed(1)} ${ay.toFixed(1)})`);
        const txt = t.lastElementChild as SVGTextElement;
        const right = off[0] >= 0;
        txt.setAttribute('x', ((right ? 1 : -1) * fs * (STATION_ICON_EM / 2 + STATION_GAP_EM)).toFixed(1));
        txt.setAttribute('text-anchor', right ? 'start' : 'end');
        return;
      }
      const pos = along(lb, fs);
      const turn = pos?.[0]?.[2] !== undefined;
      t.classList.toggle('pl-turn', turn);
      if (pos && turn) {
        // 轉的時候繞著字母左下角（樣式 .pl-turn 從那裡開始寫）：從中心換算過去
        const chars = [...lb.text];
        const o = pos.map(([cx, cy, a = 0], i) => {
          const [dx, dy] = [(-letterEm(chars[i]) / 2) * fs, 0.35 * fs];
          return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
        });
        t.setAttribute('x', o.map((p) => p[0].toFixed(1)).join(' '));
        t.setAttribute('y', o.map((p) => p[1].toFixed(1)).join(' '));
        t.setAttribute('rotate', pos.map((p) => ((p[2]! * 180) / Math.PI).toFixed(1)).join(' '));
        return;
      }
      t.removeAttribute('rotate');
      if (pos) {
        t.setAttribute('x', pos.map((p) => p[0].toFixed(1)).join(' '));
        t.setAttribute('y', pos.map((p) => p[1].toFixed(1)).join(' '));
        return;
      }
      const [x, y] = at(lb, off);
      t.setAttribute('x', x.toFixed(1));
      t.setAttribute('y', y.toFixed(1));
    };
    const shown = new Map<string, [number, number]>();
    const hidden = new Map<string, [number, number]>();
    const areaPx = (4 * RADAR_VIEW.hx * RADAR_VIEW.hy) / (unit * unit);
    const max = Math.max(PLACE_LABEL_MAX[0], Math.min(PLACE_LABEL_MAX[1], Math.round(areaPx / PLACE_LABEL_PER_PX2)));
    const houseMax = Math.max(HOUSE_LABEL_MIN, Math.min(HOUSE_LABEL_MAX, Math.round(areaPx / HOUSE_LABEL_PER_PX2)));
    let n = 0;
    let nh = 0;
    // 車站另外算數量（2026-12-10）：手機外圈 2 km 一個畫面只寫得下 19 個名稱，區名、公園先佔滿，市區的站常常寫不出來；
    // 車站跟其他名稱一樣多就好，一樣要讓開別的名稱
    let ns = 0;
    // 整層平移中的門牌：寫出來的照舊留著（位置不動，整層跟著移）
    if (houseSlide) for (const [key, pos] of this.labelShown) if (key.startsWith('house|') && this.labelEls.has(key)) shown.set(key, pos);
    for (const [key, lb, prev] of queue) {
      const house = lb.kind === 'house';
      if (house ? nh >= houseMax : lb.kind === 'station' ? ns >= max : n >= max) {
        if (prev && moving) hidden.set(key, prev);
        continue;
      }
      const fs = PLACE_LABEL_PX[lb.kind] * unit;
      // 門牌的數字比中文字窄（其他名稱照舊一個字一個字寬）
      const station = lb.kind === 'station';
      const tw = (house ? [...lb.text].reduce((a, ch) => a + (/[0-9]/.test(ch) ? DIGIT_EM : 1), 0) : isAlphabetic(lb.text) ? [...lb.text].reduce((a, ch) => a + letterEm(ch), 0) : [...lb.text].length) * fs + 4;
      // 車站：小方塊加旁邊的名稱算一整塊
      const w = station ? tw + fs * (STATION_ICON_EM + STATION_GAP_EM) : tw;
      const h = station ? fs * STATION_ICON_EM + 4 : fs + 4;
      // 縣市、鄉鎮市區、地標的點被蓋住（常常就是你所在的那一區、你旁邊的大巨蛋）：往上、往下挪一行，再往左右挪試試；路名、車站要寫在原地
      const area = lb.kind === 'county' || lb.kind === 'town' || lb.kind === 'poi';
      // 車站的小方塊固定在站的位置：名稱寫右邊，擋住了寫左邊（整塊的中心往右、往左挪）
      const side = (w - fs * STATION_ICON_EM) / 2;
      const base: Array<[number, number]> = area ? [[0, 0], [0, -(h + 4)], [0, h + 4], [-(w / 2 + 12), 0], [w / 2 + 12, 0]] : station ? [[side, 0], [-side, 0]] : [[0, 0]];
      // 寫過的：移動中只試原本的位置（不跳），停下來才試別的
      const tries = prev ? (moving ? [prev] : [prev, ...base]) : base;
      const [x, y] = at(lb, [0, 0]);
      let got: [number, number] | null = null;
      // 路名沿著路：一個字一個字看擋不擋（別的名稱離每個字遠一點就好）
      const pos = along(lb, fs);
      if (pos) {
        const r = fs / 2 + 1;
        const boxes = pos.map(([px, py]) => ({ l: px - r, r: px + r, t: py - r, b: py + r }));
        if (boxes.every((bx) => inView(bx.l, bx.t) && inView(bx.r, bx.t) && inView(bx.l, bx.b) && inView(bx.r, bx.b) && !taken.some((q) => !(prev && q.you) && q.l < bx.r && bx.l < q.r && q.t < bx.b && bx.t < q.b))) {
          const gap = fs * 0.6;
          for (const bx of boxes) taken.push({ l: bx.l - gap, r: bx.r + gap, t: bx.t - gap, b: bx.b + gap });
          got = [0, 0];
        }
        tries.length = 0;
      }
      for (const [ox, oy] of tries) {
        const bx = { l: x + ox - w / 2, r: x + ox + w / 2, t: y + oy - h / 2, b: y + oy + h / 2 };
        if (inView(bx.l, bx.t) && inView(bx.r, bx.t) && inView(bx.l, bx.b) && inView(bx.r, bx.b) && !taken.some((q) => !(prev && q.you) && q.l < bx.r && bx.l < q.r && q.t < bx.b && bx.t < q.b)) {
          // 別的名稱要離這個遠一點（光點、你的位置那些不用）；門牌之間只留一點
          // 車站有小方塊、藍色，跟別的名稱分得開：留的空少一點（2 km 內市區的站常常只隔幾百公尺）
          const [gx, gy] = house ? [HOUSE_LABEL_GAP * fs, HOUSE_LABEL_GAP * fs] : station ? [STATION_LABEL_GAP[0] * fs, STATION_LABEL_GAP[1] * fs] : [PLACE_LABEL_GAP[0] * fs, PLACE_LABEL_GAP[1] * fs];
          taken.push({ l: bx.l - gx, r: bx.r + gx, t: bx.t - gy, b: bx.b + gy });
          got = [ox, oy];
          break;
        }
      }
      if (!got) {
        if (prev && moving) hidden.set(key, prev);
        continue;
      }
      shown.set(key, got);
      if (house) nh++;
      else if (station) ns++;
      else n++;
      let t = this.labelEls.get(key);
      if (!t) {
        if (station) t = stationLabel(lb.text);
        else {
          t = el('text', { class: `place-label pl-${lb.kind}` }) as SVGTextElement;
          t.textContent = lb.text;
        }
        (house ? hg : g).appendChild(t);
        this.labelEls.set(key, t);
      }
      t.setAttribute('font-size', fs.toFixed(2));
      if (station) {
        sizeStation(t as SVGGElement, fs);
        colorStation(t as SVGGElement, lb.color);
      }
      place(t, lb, got, fs);
      if (this.labelOff.delete(key)) t.classList.remove('off');
    }
    // 沒寫出來的淡出（淡出時還跟著地圖走），淡完拿掉
    for (const [key, t] of this.labelEls) {
      if (shown.has(key)) continue;
      const since = this.labelOff.get(key);
      if (since === undefined) {
        this.labelOff.set(key, now);
        t.classList.add('off');
      } else if (now - since > LABEL_FADE_MS) {
        t.remove();
        this.labelEls.delete(key);
        this.labelOff.delete(key);
        continue;
      }
      const lb = byKey.get(key);
      const off = this.labelShown.get(key) ?? this.labelHidden.get(key);
      // 門牌整層平移中：淡出的也跟著那一層走，不用一個一個移
      if (lb && off && !(houseSlide && lb.kind === 'house')) place(t, lb, off, PLACE_LABEL_PX[lb.kind] * unit);
    }
    this.labelShown = shown;
    this.labelHidden = moving ? hidden : new Map();
  }

  /** 離正中間（你的位置）東 x、北 y 公里的一點在不在畫面裡（全螢幕看長方形的邊，往內縮一成） */
  onScreenKm(x: number, y: number): boolean {
    return this.screenTest()(x, y);
  }

  /** 跟 onScreenKm 一樣，先算好，一次判斷很多點用（路名找位置） */
  screenTest(): (x: number, y: number) => boolean {
    const k = (R - 8) / this.scaleKm;
    const h = (this.heading * Math.PI) / 180;
    const [cos, sin] = [Math.cos(h), Math.sin(h)];
    // edgeR × 0.9：鋪滿時是長方形的邊往內縮，平常是圓
    const fill = this.fill && !this.inSpace;
    const [hx, hy] = [(RADAR_VIEW.hx - FILL_INSET) * 0.9, (RADAR_VIEW.hy - FILL_INSET) * 0.9];
    const r2 = ((R - 8) * 0.9) ** 2;
    return (x, y) => {
      const px = k * (x * cos - y * sin);
      const py = -k * (y * cos + x * sin);
      return fill ? Math.abs(px) <= hx && Math.abs(py) <= hy : px * px + py * py <= r2;
    };
  }


  /** 中山公園：北在上畫好，整層跟著指北針轉（跟太空一樣）；太空裡不畫 */
  /**
   * 拖曳、放開後還在滑的時候，中山公園那層整層平移，停了才重畫（v1.703 效能評估：畫一次樹冠、屋頂要好幾毫秒，
   * 以前拖曳時每一格都重畫，佔了拖曳時間的四分之一）。平移的是裡面那一層，裁切的圓不跟著動（跟道路一樣）
   */
  private parkPan: { dx: number; dy: number } | null = null;
  private parkBuilt: { draw: (scaleKm: number) => string; km: number; heading: number } | null = null;
  private drawPark(): void {
    const moving = this.panning || this.panFling !== 0;
    const b = this.parkBuilt;
    const inner = this.parkLayer.firstElementChild;
    const rot = this.heading ? ` rotate(${(-this.heading).toFixed(1)} ${C} ${C})` : '';
    if (moving && b && inner && this.parkPan && !this.inSpace && b.draw === this.parkDraw && b.km === this.scaleKm && b.heading === this.heading) {
      inner.setAttribute('transform', `translate(${this.parkPan.dx.toFixed(1)} ${this.parkPan.dy.toFixed(1)})${rot}`);
      return;
    }
    const svg = this.parkDraw && !this.inSpace ? this.parkDraw(this.scaleKm) : '';
    this.parkPan = { dx: 0, dy: 0 };
    if (!svg || !this.parkDraw) {
      this.parkBuilt = null;
      if (this.parkLayer.firstChild) this.parkLayer.replaceChildren();
      return;
    }
    this.parkBuilt = { draw: this.parkDraw, km: this.scaleKm, heading: this.heading };
    this.parkLayer.innerHTML = `<g${rot ? ` transform="${rot.trim()}"` : ''}>${svg}</g>`;
    this.standUp(this.parkLayer);
  }

  private drawOutline(): void {
    const k = (R - 8) / this.scaleKm;
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const seaK = this.drawSea(k, unit);
    const b = this.outlineBuilt;
    // 資料、比例、方向都沒變（拖曳中只有位移）：不重畫，裡面那層平移（裁切的圓不動）
    if (!(b && b.rings === this.outline && b.lines === this.outlineLines && b.fills === this.outlineFills && b.k === k && b.heading === this.heading && b.unit === unit && b.space === this.inSpace)) {
      this.outlineBuilt = { rings: this.outline, lines: this.outlineLines, fills: this.outlineFills, k, heading: this.heading, unit, space: this.inSpace };
      this.outlineLayer.replaceChildren();
      // 太空：陸地畫在地球上（space.ts）
      if (this.inSpace) return;
      const inner = el('g');
      // 有畫地圖的國家塗淡淡的底色（整個形狀一起畫，畫面外的被裁掉；湖照 evenodd 挖成洞）
      const fill = this.outlineFills.map((r) => this.fillPath(r)).join(' ');
      if (fill) inner.appendChild(el('path', { class: 'country-fill', d: fill }));
      for (const ring of this.outline) {
        if (ring.length < 3) continue;
        const p = this.outlinePath(ring);
        // 海岸線只畫線、不塗色（v1.756 以前整圈都畫到的島、大陸都塗，拉遠時每個國家都變淺綠）
        if (p) inner.appendChild(el('path', { class: 'region-outline open', d: p.d }));
      }
      // 縣市交界合成一條 path
      const d = this.outlineLines.map((l) => this.outlinePath(l, true)?.d ?? '').join(' ');
      if (d.trim()) inner.appendChild(el('path', { class: 'region-outline open county-line', d }));
      this.outlineLayer.appendChild(inner);
    }
    if (this.inSpace) return;
    const [sx, sy] = this.outlineShift;
    const h = (this.heading * Math.PI) / 180;
    const [cos, sin] = [Math.cos(h), Math.sin(h)];
    const move = sx === 0 && sy === 0 ? '' : `translate(${(-k * (sx * cos - sy * sin)).toFixed(2)} ${(k * (sy * cos + sx * sin)).toFixed(2)})`;
    const inner = this.outlineLayer.firstElementChild;
    if (inner && move) inner.setAttribute('transform', move);
    else inner?.removeAttribute('transform');
    // 海是照 seaK 的比例畫的：縮放中整層放大縮小（以正中間為準），再平移
    const seaInner = this.seaLayer.firstElementChild;
    const zoom = seaK && seaK !== k ? `translate(${C} ${C}) scale(${(k / seaK).toFixed(5)}) translate(${-C} ${-C})` : '';
    if (seaInner && (move || zoom)) seaInner.setAttribute('transform', `${move} ${zoom}`.trim());
    else seaInner?.removeAttribute('transform');
  }

  /** 上次畫海用的資料、方向、像素大小、比例 */
  private seaBuilt: { sea: unknown; heading: number; unit: number; k: number } | null = null;
  private seaTimer = 0;
  /**
   * 海（全螢幕拉遠，v1.757）：整個合成一條 path（evenodd 挖掉陸地），簡化得跟海岸線一樣（4 像素），邊才對得上虛線。
   * 縮放中每一格重算幾千點太慢：只有比例變的時候不重畫、整層縮放（drawOutline），停下來 0.2 秒再照新的比例重畫。回傳畫的時候的比例
   */
  private drawSea(k: number, unit: number): number {
    const b = this.seaBuilt;
    if (this.inSpace || this.outlineSea.length === 0) {
      window.clearTimeout(this.seaTimer);
      this.seaBuilt = null;
      if (this.seaLayer.firstChild) this.seaLayer.replaceChildren();
      return 0;
    }
    if (b && b.sea === this.outlineSea && b.heading === this.heading && b.unit === unit) {
      if (b.k !== k) {
        window.clearTimeout(this.seaTimer);
        this.seaTimer = window.setTimeout(() => {
          this.seaBuilt = null;
          this.drawOutline();
        }, 200);
      }
      return b.k;
    }
    window.clearTimeout(this.seaTimer);
    this.seaBuilt = { sea: this.outlineSea, heading: this.heading, unit, k };
    this.seaLayer.replaceChildren();
    const d = this.outlineSea.map((r) => this.fillPath(r, 4)).join('');
    if (d) this.seaLayer.appendChild(el('g')).appendChild(el('path', { d }));
    return k;
  }

  /**
   * 輪廓：超出外圈的點不畫（縮放到比全台小時，台灣、對岸的海岸線大多在外面），
   * 相鄰兩點在畫面上離太遠也斷開（「全球」時地球另一面的海岸線會被拉得很長）；整圈都畫到的才封閉。
   */
  private outlinePath(ring: Array<{ bearing: number; distanceKm: number }>, open = false): { d: string; closed: boolean } | null {
    const maxJump = (R - 8) * 0.3;
    // 畫面上太細的彎折拉直、太小的島不畫（v1.643 使用者說拉遠時日韓、中國的虛線擠在一起，畫得有點奇怪）：
    // 每一段連續的線用 Douglas-Peucker 簡化（偏差不到 4 像素的拉直），整圈不到 16 像素寬、高的不畫
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const tol = 4 * unit;
    const tiny = 16 * unit;
    let prev: { x: number; y: number } | null = null;
    let broken = false;
    const runs: Array<Array<{ x: number; y: number }>> = [];
    let run: Array<{ x: number; y: number }> = [];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const endRun = (): void => {
      if (run.length > 0) runs.push(run);
      run = [];
    };
    for (const pt of ring) {
      const ratio = this.ratio(pt.distanceKm);
      // 鋪滿時畫到畫面外面一點（線才會接到邊上）
      if (ratio * (R - 8) > (this.fill ? this.edgeR(pt.bearing - this.heading, -40) : R - 8)) {
        prev = null;
        broken = true;
        endRun();
        continue;
      }
      const p = polar(pt.bearing - this.heading, ratio * (R - 8));
      [x0, y0, x1, y1] = [Math.min(x0, p.x), Math.min(y0, p.y), Math.max(x1, p.x), Math.max(y1, p.y)];
      if (prev !== null && Math.hypot(p.x - prev.x, p.y - prev.y) > maxJump) {
        broken = true;
        endRun();
      }
      run.push(p);
      prev = p;
    }
    endRun();
    if (!open && x1 - x0 < tiny && y1 - y0 < tiny) return null;
    const parts: string[] = [];
    for (const r of runs) {
      const pts = r.length > 2 ? simplifyPts(r, tol) : r;
      pts.forEach((p, i) => parts.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`));
    }
    if (parts.length < 2) return null;
    return broken || open ? { d: parts.join(' '), closed: false } : { d: `${parts.join(' ')} Z`, closed: true };
  }

  /** 塗底色的一個形狀：每一點都換算（不斷開，畫面外的被裁掉），畫面上偏差不到 tolPx 像素的彎折拉直（fixed 的點留著） */
  private fillPath(ring: Array<{ bearing: number; distanceKm: number; fixed?: boolean }>, tolPx = 2): string {
    if (ring.length < 3) return '';
    const unit = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const pts = simplifyPts(
      ring.map((pt) => polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8))),
      tolPx * unit,
      ring.some((pt) => pt.fixed) ? Uint8Array.from(ring, (pt) => (pt.fixed ? 1 : 0)) : undefined,
    );
    if (pts.length < 3) return '';
    return `${pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')}Z`;
  }

  /** 點在站的圖示旁邊（點得到的範圍比看得到的大），沒有真的點到哪個圖示：下面有路線就算點路線 */
  private besideBlip(target: Element, at: { x: number; y: number }): boolean {
    if (!target.matches('.blip .hit')) return false;
    const r = BLIP_SEEN_PX * this.blipScale();
    return ![...(this.blipBuilt?.at.values() ?? [])].some((p) => Math.hypot(p.x - at.x, p.y - at.y) < r);
  }

  /** 這一點附近有哪幾天的路線（SVG 座標）：最近的在前面；疊在一起的（差不到 ROUTE_SAME_PX）都算，離最近的遠一截的不算 */
  private routeDaysAt(at: { x: number; y: number }, max: number): number[] {
    if (this.inSpace || this.earthHidden) return [];
    const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const best = new Map<number, number>();
    for (const r of this.routes) {
      if (r.day === undefined) continue;
      const pts = r.points.map((pt) => polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8)));
      const d = distToLine(at, pts) / k;
      if (d <= max && d < (best.get(r.day) ?? Infinity)) best.set(r.day, d);
    }
    const near = [...best].sort((a, b) => a[1] - b[1]);
    return near.filter(([, d]) => d <= near[0][1] + ROUTE_SAME_PX).map(([day]) => day);
  }

  /** 路線畫在光點下面；超出範圍的部分被外圈裁掉 */
  private drawRoutes(): void {
    this.routeLayer.replaceChildren();
    this.boatTracks = [];
    this.riverTracks = [];
    for (const r of this.routes) {
      if (r.state === 'done' || r.points.length < 2 || this.earthHidden) continue;
      // 太空：有一段在地球另一面就不畫（直線會穿過地球）
      if (this.inSpace && r.points.some((pt) => pt.distanceKm > HORIZON_KM)) continue;
      const d = this.pathOf(r.points);
      const start = this.routeLayer.childElementCount;
      // 終點的外框（虛線），畫在水下面
      if (r.outline && r.outline.length > 2) this.routeLayer.appendChild(el('path', { class: 'voyage-outline', d: this.pathOf(r.outline, true) }));
      // 彩虹：六條由粗到細疊起來（紅在最外、紫在中間）；遊行剛出發時從出發的地方流到終點（每一段同時流，重畫時接著流）
      if (r.rainbow) {
        const ago = r.flowAt !== undefined ? Date.now() - r.flowAt : Infinity;
        for (const part of r.parts ?? [r.points]) {
          const g = el('g', { class: `route-rainbow route-${r.state}` });
          const pd = r.parts ? this.pathOf(part) : d;
          for (let i = 0; i < 6; i++) g.appendChild(el('path', { class: `rainbow-${i}`, d: pd }));
          this.routeLayer.appendChild(g);
          if (ago < RAINBOW_FLOW_TOTAL) [...g.children].forEach((p, i) => flowOut(p as SVGPathElement, ago - i * RAINBOW_STAGGER_MS));
        }
        continue;
      }
      // 洋流車掃：整條路線是一道水流（路線下面淡藍的水，上面深藍的水紋、白色的浪花用不同的速度往前流）；
      // 進行中剛出發、之後每隔一段時間，深藍、淺藍的浪從出發的地方湧到終點再淡掉
      // 河流（洋流總部的特效）：不畫路線的線，畫一條跟著船長出來的河（addRiver）、老水路和公園的樹（drawVoyageExtras）
      // 河先畫、政策的東西畫在河上面（v1.549 使用者說「洋流號的路線有辦法不要擋到政策的顯示嗎」；原本河最後畫，航行中整條蓋在圖示、字、步道上）。
      // 綠覆率、真的河照樣插在最下面
      if (r.river) {
        this.addRiver(r);
        this.drawVoyageExtras(r);
      }
      else if (r.ocean) this.routeLayer.appendChild(el('path', { class: 'route-water', d }));
      if (r.road) this.routeLayer.appendChild(el('path', { class: `route-road-edge${r.road === 'walk' ? ' walk' : ''}${r.faint ? ' faint' : ''}${r.day !== undefined ? ' pick' : ''}`, d }));
      if (!r.river) {
        const line = el('path', { class: `route route-${r.state}${r.ocean ? ' route-ocean-line' : ''}${r.road ? ` route-road ${r.road}` : ''}${r.faint ? ' faint' : ''}`, d });
        if (r.color) line.style.stroke = r.color;
        this.routeLayer.appendChild(line);
      }
      if (r.ocean && !r.river) {
        const g = el('g', { class: 'route-ocean' });
        const waves = r.state === 'live' ? [el('path', { class: 'ocean-surge ocean-deep', d }), el('path', { class: 'ocean-surge ocean-light', d })] : [];
        g.append(...waves, el('path', { class: 'water-flow', d }), el('path', { class: 'water-glint', d }));
        this.routeLayer.appendChild(g);
        const ago = r.flowAt !== undefined ? Date.now() - r.flowAt : Infinity;
        if (ago < SURGE_TOTAL) waves.forEach((w, i) => surge(w as SVGPathElement, ago - i * RAINBOW_STAGGER_MS));
      }
      // 中間點：路線上的小圓點（點的範圍大一點，手指點得到）
      if (r.marks?.length) {
        const g = el('g', { class: 'route-marks', 'data-route': r.id });
        for (const m of r.marks) {
          const p = polar(m.bearing - this.heading, this.ratio(m.distanceKm) * (R - 8));
          const [cx, cy] = [p.x.toFixed(1), p.y.toFixed(1)];
          const hit = el('circle', { class: 'route-mark-hit', cx, cy, r: 9 });
          const t = el('title');
          t.textContent = m.title;
          hit.appendChild(t);
          g.append(el('circle', { class: 'route-mark', cx, cy, r: 2.6 }), hit);
        }
        this.routeLayer.appendChild(g);
      }
      // 經過的地方：船經過時寫一下名字（螢幕像素的大小，寫在點的上面）
      if (r.stops?.length) {
        const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
        for (const st of r.stops) {
          // 拉遠就不寫（把樹種回來：看整個文化網時）
          if (st.hideKm !== undefined && this.scaleKm >= st.hideKm - 0.05) continue;
          const p = polar(st.bearing - this.heading, this.ratio(st.distanceKm) * (R - 8));
          // 區名、政策標題（把水找回來、文化徑…）最重要：手機上字疊在一起時先留這些（declutter）
          const g = el('g', { class: `voyage-stop${st.keep ? ' keep' : st.stay ? ' stay' : ''}`, 'data-pri': '3', transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${k.toFixed(4)})` });
          const t = el('text', { y: st.keep ? 18 : (st.dy ?? -10), 'text-anchor': 'middle', style: st.keep ? '' : `animation-delay:${st.at - Date.now()}ms` });
          t.textContent = st.label;
          g.appendChild(t);
          this.routeLayer.appendChild(g);
        }
      }
      // 只開一趟的（洋流總部的特效）：這條路線的水跟著淡入、放完煙火淡掉
      if (r.voyage !== undefined) {
        const wrap = el('g', { class: 'route-voyage', style: `animation-duration:${HQ_VOYAGE_MS}ms;animation-delay:${r.voyage - Date.now()}ms` });
        wrap.append(...Array.from(this.routeLayer.children).slice(start));
        this.routeLayer.appendChild(wrap);
        // 健身小巴放在河的上面（經過河的時候才不會被蓋住）
        for (const t of this.boatTracks) if (t.bus || t.ride) this.routeLayer.appendChild(t.g);
      }
      if (r.boat || r.voyage !== undefined) this.addBoat(r);
      // 終點放煙火（螢幕像素的大小，跟船一樣）
      const fw = r.fireworks !== undefined ? Date.now() - r.fireworks : Infinity;
      if (fw < FIREWORKS_MS) {
        const end = r.points[r.points.length - 1];
        const p = polar(end.bearing - this.heading, this.ratio(end.distanceKm) * (R - 8));
        const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
        const g = el('g', { class: 'route-fireworks', transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${k.toFixed(4)})` });
        g.innerHTML = fireworksSvg(fw);
        this.routeLayer.appendChild(g);
      }
    }
    // 手機（窄螢幕）上字疊在一起的拿掉，畫面清爽一點（v1.537 使用者說手機縮小後特別擠）
    if (window.matchMedia('(max-width: 600px)').matches) this.declutter();
    this.moveBoats();
  }

  /**
   * 字不疊在一起：照重要程度（data-pri：區名、政策標題 3，地名 2，文化徑點名這類小字 1）由高到低放，跟已經放的疊到就不寫
   * （點到、滑鼠移過去照樣有介紹）。只在手機上做，電腦的雷達大、不用
   */
  private declutter(): void {
    const labels = Array.from(this.routeLayer.querySelectorAll<SVGGElement>('.voyage-stop'));
    const pri = (g: SVGGElement): number => (g.dataset.pri ? Number(g.dataset.pri) : g.classList.contains('small') ? 1 : 2);
    const items = labels.map((g, i) => ({ g, i, p: pri(g), r: g.getBoundingClientRect() })).filter((x) => x.r.width > 0);
    items.sort((a, b) => b.p - a.p || a.i - b.i);
    const placed: DOMRect[] = [];
    const pad = 2;
    for (const it of items) {
      const r = it.r;
      const hit = placed.some((q) => r.left < q.right + pad && r.right > q.left - pad && r.top < q.bottom + pad && r.bottom > q.top - pad);
      it.g.classList.toggle('lbl-off', hit);
      if (!hit) placed.push(r);
    }
  }

  /** 洋流號：照畫面上的路線（跟 pathOf 一樣的座標）記下折線，船畫成螢幕像素的大小（moveBoats 擺位置） */
  private addBoat(r: RadarRoute): void {
    const n = r.points.length;
    const [xs, ys, cum] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    r.points.forEach((pt, i) => {
      const p = polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8));
      [xs[i], ys[i]] = [p.x, p.y];
      cum[i] = i > 0 ? cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) : 0;
    });
    if (!(cum[n - 1] > 0)) return;
    const g = el('g', { class: 'route-boat' }) as SVGGElement;
    g.innerHTML = `<title>${BOAT_TITLE}</title>${BOAT_SVG}`;
    this.routeLayer.appendChild(g);
    this.boatTracks.push({ id: r.id, g, flip: g.querySelector('.boat-flip') as SVGGElement, xs, ys, cum, voyage: r.voyage });
  }

  /**
   * 河流（洋流總部的特效）：照畫面上的路線記下折線，每一點的法線、半寬（riverHalfWidth，螢幕像素換成 SVG 單位）；
   * 河岸（淺色、寬一點）、河面、中間一道亮的、兩道往下游流的波光，每一格照船開到哪畫到哪（drawRiver）
   */
  /** 路線在畫面上的折線：每一點的座標、往左的法線、走了多遠（SVG 單位） */
  private screenPath(points: Array<{ bearing: number; distanceKm: number }>): { xs: Float64Array; ys: Float64Array; nx: Float64Array; ny: Float64Array; cum: Float64Array } {
    const n = points.length;
    const [xs, ys, cum, nx, ny] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    points.forEach((pt, i) => {
      const p = polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8));
      [xs[i], ys[i]] = [p.x, p.y];
      cum[i] = i > 0 ? cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) : 0;
    });
    for (let i = 0; i < n; i++) {
      const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const [dx, dy] = [xs[b] - xs[a], ys[b] - ys[a]];
      const len = Math.hypot(dx, dy) || 1;
      [nx[i], ny[i]] = [-dy / len, dx / len];
    }
    return { xs, ys, nx, ny, cum };
  }

  private addRiver(r: RadarRoute): void {
    // 到終點後河淡完了就不畫（看不見的波光一直在動很吃 CPU）
    if (r.riverOut !== undefined && Date.now() > r.riverOut + 1600) return;
    const { xs, ys, nx, ny, cum } = this.screenPath(r.points);
    const n = cum.length;
    const total = cum[n - 1];
    if (!(total > 0) || r.voyage === undefined) return;
    const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    const hw = new Float64Array(n);
    for (let i = 0; i < n; i++) hw[i] = riverHalfWidth(cum[i] / total) * k;
    const g = el('g', { class: `route-river${r.riverOut ? ' fade-out' : ''}` }) as SVGGElement;
    if (r.riverOut) g.style.animationDelay = `${Math.round(r.riverOut - Date.now())}ms`;
    // 河分段畫：流過的部分一段一段固定下來（riverChunk），每一格只重畫最前面正在長的那一小段（tip）；不然 2,000 個點的緞帶每一格重畫會卡
    const tip = ['river-bank', 'river-body', 'river-shine', 'river-flow', 'river-flow b'].map((c) => el('path', { class: c }) as SVGPathElement);
    g.append(...tip);
    this.routeLayer.appendChild(g);
    const t = { xs, ys, nx, ny, hw, cum, voyage: r.voyage, at: -1, g, tip, chunkStart: 0, chunkEnd: Math.min(n - 1, RIVER_CHUNK), riverOut: r.riverOut };
    this.riverTracks.push(t);
    this.drawRiver(t, voyagePhase(Date.now() - r.voyage).at);
  }

  /** 河的一段（點 a～b，最後一點可以是內插的）：河岸、河面、中間亮的、兩道波光的 path 字串 */
  private riverPaths(t: (typeof this.riverTracks)[number], idx: Array<[number, number, number]>, k: number): [string, string, string, string, string] {
    const { nx, ny, hw } = t;
    const f1 = (v: number): string => v.toFixed(1);
    const side = (off: (i: number) => number): string[] => idx.map(([x, y, i]) => `${f1(x + nx[i] * off(i))} ${f1(y + ny[i] * off(i))}`);
    const ribbon = (extra: number): string => {
      const left = side((i) => hw[i] + extra);
      const right = side((i) => -(hw[i] + extra)).reverse();
      return `M${left.join('L')}L${right.join('L')}Z`;
    };
    const line = (frac: number): string => `M${side((i) => hw[i] * frac).join('L')}`;
    return [ribbon(2.2 * k), ribbon(0), line(0), line(0.45), line(-0.4)];
  }

  /** 流過的一段固定下來（自己的 5 條 path；波光的相位照走了多遠接上，兩段之間才不會斷） */
  private riverChunk(t: (typeof this.riverTracks)[number], a: number, b: number, k: number): void {
    const idx: Array<[number, number, number]> = [];
    for (let i = a; i <= b; i++) idx.push([t.xs[i], t.ys[i], i]);
    const d = this.riverPaths(t, idx, k);
    const g = el('g', { class: 'river-chunk' });
    const phase = (period: number, ms: number): string => `animation-delay:${Math.round(-((t.cum[a] % period) / period) * ms)}ms`;
    g.append(
      el('path', { class: 'river-bank', d: d[0] }),
      el('path', { class: 'river-body', d: d[1] }),
      el('path', { class: 'river-shine', d: d[2] }),
      el('path', { class: 'river-flow', d: d[3], style: phase(38, 1800) }),
      el('path', { class: 'river-flow b', d: d[4], style: phase(45, 2600) }),
    );
    t.g.insertBefore(g, t.tip[0]);
  }

  /** 出現後留著的字（螢幕像素；x、y 是 SVG 座標，k 是螢幕像素換成 SVG 單位，dy 是字離那一點多高） */
  private stayLabel(x: number, y: number, k: number, text: string, delayMs: number, dy: number): SVGGElement {
    const lg = el('g', { class: 'voyage-stop stay', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(4)})` }) as SVGGElement;
    const tx = el('text', { y: dy, 'text-anchor': 'middle', style: `animation-delay:${Math.round(delayMs)}ms` });
    tx.textContent = text;
    lg.appendChild(tx);
    return lg;
  }

  /** 一棵樹（螢幕像素；scale 是大小）：一個圓就好（幾千棵，影子、亮點在這個大小看不出來，畫了會卡），長出來時從小彈大（delay 是什麼時候長） */
  private tree(x: number, y: number, scale: number, delayMs: number): SVGCircleElement {
    return el('circle', { class: 'tree-dot', cx: x.toFixed(1), cy: y.toFixed(1), r: (3.4 * scale).toFixed(2), style: `animation-delay:${Math.round(delayMs)}ms` }) as SVGCircleElement;
  }

  /** 河流畫到 at（0～1）：流過整段的固定下來，最前面正在長的那一段每一格重畫（兩岸照法線、半寬往外推圍成一塊，波光是河面中間偏左、偏右的兩條線） */
  private drawRiver(t: (typeof this.riverTracks)[number], at: number): void {
    if (Math.abs(at - t.at) < 1e-4) return;
    t.at = at;
    const { xs, ys, cum } = t;
    const n = cum.length;
    const want = at * cum[n - 1];
    const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    // 流過的整段固定下來
    while (t.chunkStart < n - 1 && cum[t.chunkEnd] <= want) {
      this.riverChunk(t, t.chunkStart, t.chunkEnd, k);
      t.chunkStart = t.chunkEnd;
      t.chunkEnd = Math.min(n - 1, t.chunkEnd + RIVER_CHUNK);
      if (t.chunkStart >= n - 1) break;
    }
    // 最前面那一段：從固定好的地方到現在的位置（整點，再加最前面那一點內插）
    const idx: Array<[number, number, number]> = [];
    for (let i = t.chunkStart; i < n && cum[i] <= want; i++) idx.push([xs[i], ys[i], i]);
    const next = t.chunkStart + idx.length;
    if (idx.length && next < n) {
      const w = (want - cum[next - 1]) / (cum[next] - cum[next - 1] || 1);
      idx.push([xs[next - 1] + (xs[next] - xs[next - 1]) * w, ys[next - 1] + (ys[next] - ys[next - 1]) * w, next - 1]);
    }
    if (idx.length < 2) {
      for (const p of t.tip) p.removeAttribute('d');
      return;
    }
    const d = this.riverPaths(t, idx, k);
    t.tip.forEach((p, i) => p.setAttribute('d', d[i]));
  }

  /**
   * 老水路（水域政策「把水找回來」）、種樹的地方（都市微森林「把樹種回來」）：照時間用 CSS 的 delay 排好（重畫時已經過的用負的 delay 接著播）。
   * 老水路先浮出虛線的鬼影（CANAL_GHOST_MS 前），到了從源頭注水：路線的 pathLength 設成 1，dashoffset 從 1 走到 0
   */
  private drawVoyageExtras(r: RadarRoute): void {
    this.routeLayer.classList.toggle('hq-focus', !!r.focus);
    // 拉遠了，一直動的停下來或收起來（hq-far）
    this.motionFar = this.scaleKm > hqMotionKm();
    this.routeLayer.classList.toggle('hq-far', this.motionFar);
    // 更貼近政策的小動畫（hq-scenes.ts）拉近就動，不用等到站（v1.546）
    this.routeLayer.classList.toggle('hq-near', !this.motionFar);
    // 待機的小動作等洋流號到了、河淡掉才開始（航行中每一格都在重畫，再加會掉格，v1.527）
    this.routeLayer.classList.toggle('hq-idle', r.riverOut !== undefined && Date.now() > r.riverOut + 1000);
    const now = Date.now();
    const k = this.squarePx > 0 ? SIZE / this.squarePx : 1;
    // 看整個文化網的距離：縫合的字不寫（文化網當主角；把水找回來跟文化徑有關，老水路、湧泉、水塘的字留著）
    const netFar = this.scaleKm >= HQ_NET_LABEL_KM - 0.05;
    for (const c of r.canals ?? []) {
      if (c.points.length < 2) continue;
      const d = this.pathOf(c.points);
      const g = el('g', { class: 'voyage-canal' });
      // 筆畫的粗細照縮放算（螢幕像素換成 SVG 單位）：不能用 vector-effect non-scaling-stroke，Chrome 那樣會忽略 pathLength，虛線、注水都會壞
      g.append(
        el('path', { class: 'voyage-canal-ghost', d, pathLength: '1', style: `stroke-width:${(1.2 * k).toFixed(2)};animation-delay:${Math.round(c.at - CANAL_GHOST_MS - now)}ms` }),
        el('path', { class: 'voyage-canal-fill bank', d, pathLength: '1', style: `stroke-width:${(7 * k).toFixed(2)};animation-delay:${Math.round(c.at - now)}ms` }),
        el('path', { class: 'voyage-canal-fill body', d, pathLength: '1', style: `stroke-width:${(4 * k).toFixed(2)};animation-delay:${Math.round(c.at - now)}ms` }),
        // 注水完（3 秒）淡淡的波紋一直往下游流（v1.534）
        el('path', { class: 'voyage-canal-flow', d, style: `stroke-width:${(1.3 * k).toFixed(2)};stroke-dasharray:${(2 * k).toFixed(2)} ${(12 * k).toFixed(2)};--p:${(14 * k).toFixed(2)}px;animation-delay:${Math.round(c.at + 3000 - now)}ms,${Math.round(c.at + 3000 - now)}ms` }),
      );
      // 小錦鯉：水路三成、七成的地方各一條，錯開時間跳出水面（頭朝下游）
      [0.3, 0.7].forEach((f, fi) => {
        const n = c.points.length;
        const i = Math.min(n - 2, Math.floor((n - 1) * f));
        const [a, b] = [c.points[i], c.points[i + 1]].map((q) => polar(q.bearing - this.heading, this.ratio(q.distanceKm) * (R - 8)));
        const fg = el('g', { class: 'canal-fish', transform: `translate(${a.x.toFixed(1)} ${a.y.toFixed(1)}) scale(${(b.x < a.x ? -k : k).toFixed(4)} ${k.toFixed(4)})` });
        fg.innerHTML = FISH_SVG.replace('class="cf-jump"', `class="cf-jump" style="animation-delay:${Math.round(c.at + 4000 + fi * 2600 - now)}ms"`).replace('class="cf-splash"', `class="cf-splash" style="animation-delay:${Math.round(c.at + 4000 + fi * 2600 - now)}ms"`);
        g.appendChild(fg);
      });
      // 名字寫在中間那一點
      const mid = c.points[Math.floor(c.points.length / 2)];
      const p = polar(mid.bearing - this.heading, this.ratio(mid.distanceKm) * (R - 8));
      // 名字出現後留著
      g.appendChild(this.stayLabel(p.x, p.y, k, c.label, c.at + 1200 - now, -10));
      this.routeLayer.appendChild(g);
    }
    // 湧泉：藍色的小點、三圈漣漪一直往外冒
    for (const sp of r.springs ?? []) {
      const p = polar(sp.bearing - this.heading, this.ratio(sp.distanceKm) * (R - 8));
      const g = el('g', { class: 'voyage-spring', transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${k.toFixed(4)})` });
      g.innerHTML = `<g class="spring-pop" style="animation-delay:${Math.round(sp.at - now)}ms"><circle class="spring-ring" r="4" style="animation-delay:${Math.round(sp.at - now)}ms"/><circle class="spring-ring" r="4" style="animation-delay:${Math.round(sp.at + 900 - now)}ms"/><circle class="spring-ring" r="4" style="animation-delay:${Math.round(sp.at + 1800 - now)}ms"/><circle class="spring-dot" r="3.2"/></g>`;
      g.appendChild(this.stayLabel(0, 0, 1, sp.label, sp.at + 600 - now, -12));
      this.routeLayer.appendChild(g);
    }
    // 老水塘：先虛線的鬼影，到了填成水
    for (const pd of r.ponds ?? []) {
      if (pd.ring.length < 3) continue;
      const d = this.pathOf(pd.ring, true);
      const g = el('g', { class: 'voyage-pond' });
      g.append(
        el('path', { class: 'voyage-canal-ghost', d, pathLength: '1', style: `stroke-width:${(1.2 * k).toFixed(2)};animation-delay:${Math.round(pd.at - CANAL_GHOST_MS - now)}ms` }),
        el('path', { class: 'voyage-pond-fill', d, style: `animation-delay:${Math.round(pd.at - now)}ms` }),
      );
      const pts = pd.ring.map((pt) => polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8)));
      g.appendChild(this.stayLabel(pts.reduce((a, q) => a + q.x, 0) / pts.length, pts.reduce((a, q) => a + q.y, 0) / pts.length, k, pd.label, pd.at + 800 - now, -10));
      this.routeLayer.appendChild(g);
    }
    // 街道的路樹：船經過市區時，離路線稍遠的中心（在街道上）往四周的街道長出樹（每隔 ROAD_TREE_STEP 螢幕像素一棵、左右輪流），離中心越遠越晚長（像從那裡長出去）
    if (r.blooms?.length) {
      const g = el('g', { class: 'voyage-planting road' });
      // 一個 SVG 單位幾公尺（延伸的速度照公尺算，放大縮小一樣）
      const mpu = (this.scaleKm * 1000) / (R - 8);
      r.blooms.forEach((bl, bi) => {
        const c = polar(bl.center.bearing - this.heading, this.ratio(bl.center.distanceKm) * (R - 8));
        bl.streets.forEach((st, si) => {
          const { xs, ys, nx, ny, cum } = this.screenPath(st.pts);
          const n = cum.length;
          if (n < 2) return;
          const mi = Math.max(0, Math.min(n - 1, st.mid));
          // 這條街離中心最近的那一點離中心多遠（先長到那裡，再沿街往兩頭）
          const base = Math.hypot(xs[mi] - c.x, ys[mi] - c.y);
          // 像行道樹：路的兩邊各一排、整齊地排過去（使用者說的）
          let i = 1;
          for (let d = (ROAD_TREE_STEP * k) / 2, j = 0; d < cum[n - 1]; d += ROAD_TREE_STEP * k, j++) {
            while (i < n - 1 && cum[i] < d) i++;
            const w = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
            const [x, y] = [xs[i - 1] + (xs[i] - xs[i - 1]) * w, ys[i - 1] + (ys[i] - ys[i - 1]) * w];
            const [tx, ty] = [nx[i - 1] + (nx[i] - nx[i - 1]) * w, ny[i - 1] + (ny[i] - ny[i - 1]) * w];
            const off = ROAD_TREE_SIDE * k;
            const delay = bl.at + (base + Math.abs(d - cum[mi])) * mpu * STREET_GROW_MS_PER_M - now;
            // 行道樹很多（幾千棵），一棵只畫一個圓（不畫影子、亮點），畫面才不會重
            for (const side of [1, -1]) {
              const r = (2.1 + hash(bi * 59 + si * 17 + j * 13 + side) * 0.6) * k;
              g.appendChild(el('circle', { class: 'tree-dot', cx: (x + tx * off * side).toFixed(1), cy: (y + ty * off * side).toFixed(1), r: r.toFixed(2), style: `animation-delay:${Math.round(delay)}ms` }));
            }
          }
        });
      });
      this.routeLayer.appendChild(g);
    }
    // 真的河：船沿河走時亮起來（畫在最下面）
    for (const rv of r.rivers ?? []) {
      if (rv.ring.length < 3) continue;
      this.routeLayer.prepend(el('path', { class: 'voyage-river', d: this.pathOf(rv.ring, true), style: `animation-delay:${Math.round(rv.at - now)}ms` }));
    }
    // 水上活動：SUP、龍舟（螢幕像素的大小，船頭朝 heading；出現時從小彈大，之後在水上輕輕搖）
    // SUP、龍舟拉遠到 10 km 就不畫（v1.535 使用者說的）
    for (const b of this.scaleKm >= 9.95 ? [] : (r.boats ?? [])) {
      const c = polar(b.bearing - this.heading, this.ratio(b.distanceKm) * (R - 8));
      // 船縮小一點（龍舟 0.65、SUP 0.8）才放得進河裡；出現後慢慢往前滑（boat-glide）、輕輕搖（boat-bob）
      const g = el('g', { class: `voyage-boat ${b.kind}`, transform: `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) scale(${(k * (b.kind === 'dragon' ? 0.65 : 0.8)).toFixed(4)}) rotate(${(b.heading - this.heading - 90).toFixed(1)})` });
      g.innerHTML = `<g class="boat-pop" style="animation-delay:${Math.round(b.at - now)}ms"><g class="boat-glide" style="animation-delay:${Math.round(b.at - hash(b.at) * 3000 - now)}ms"><g class="boat-bob" style="animation-delay:${Math.round(-hash(b.at) * 1600)}ms">${b.kind === 'sup' ? SUP_SVG : DRAGON_SVG}</g></g></g>`;
      this.routeLayer.appendChild(g);
    }
    for (const pl of r.plantings ?? []) {
      const c = polar(pl.bearing - this.heading, this.ratio(pl.distanceKm) * (R - 8));
      const g = el('g', { class: `voyage-planting ${pl.kind}`, transform: `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})` });
      const cut = pl.kind === 'cut';
      // 一叢樹：砍樹的地方種多一點、散開一點（螢幕像素），一棵接一棵長；照編號固定的亂數，重畫一樣
      const [count, spread] = cut ? [PLANT_CUT_TREES, 22] : [PLANT_TREES, 15];
      // 離水近的散開不能超過 spreadM 公尺（換成畫面上的長度），樹才不會長到河上
      const maxD = Math.min(spread * k, pl.spreadM ? this.ratio(pl.spreadM / 1000) * (R - 8) : Infinity);
      const seed = Math.round(pl.bearing * 7 + pl.distanceKm * 131);
      for (let j = 0; j < count; j++) {
        const a = hash(seed + j * 3 + 1) * 2 * Math.PI;
        const d = Math.sqrt(hash(seed + j * 3 + 2)) * maxD;
        g.appendChild(this.tree(Math.cos(a) * d, Math.sin(a) * d, k * (cut ? 1.0 + hash(seed + j * 3 + 3) * 0.6 : 0.85 + hash(seed + j * 3 + 3) * 0.55), pl.at + j * PLANT_STAGGER_MS - now));
      }
      if (pl.label) {
        const lg = el('g', { class: 'voyage-stop', transform: `scale(${k.toFixed(4)})` });
        const tx = el('text', { y: -22, 'text-anchor': 'middle', style: `animation-delay:${Math.round(pl.at + 300 - now)}ms` });
        tx.textContent = pl.label;
        lg.appendChild(tx);
        g.appendChild(lg);
      }
      this.routeLayer.appendChild(g);
    }
    // 綠覆率：整個台北市一層一層變很淡的綠（插在路線那一層最下面，河、船都在上面）
    if (r.green && r.green.ring.length > 2) {
      const d = `${this.pathOf(r.green.ring)}Z`;
      const g = el('g', { class: 'voyage-green' });
      for (const at of r.green.steps) g.appendChild(el('path', { class: 'green-step', d, style: `animation-delay:${Math.round(at - now)}ms` }));
      this.routeLayer.insertBefore(g, this.routeLayer.firstChild);
    }
    // 一塊地方（社子島）：淡淡的土色、虛線外框
    for (const ar of r.areas ?? []) {
      if (ar.ring.length < 3) continue;
      const g = el('g', { class: 'voyage-area', style: `animation-delay:${Math.round(ar.at - now)}ms` });
      g.appendChild(el('path', { class: 'area-fill', d: `${this.pathOf(ar.ring)}Z`, style: `stroke-width:${(1.6 * k).toFixed(2)};stroke-dasharray:${(5 * k).toFixed(1)} ${(4 * k).toFixed(1)}` }));
      // 分區一區一區亮起來（亮一下就退回去，只留很淡的分區線）
      (ar.zones ?? []).forEach((z, i) => {
        if (z.length > 2) g.appendChild(el('path', { class: 'area-zone', d: `${this.pathOf(z)}Z`, style: `stroke-width:${(1.2 * k).toFixed(2)};animation-delay:${Math.round((ar.zonesAt ?? ar.at) + i * ZONE_STEP_MS - now)}ms` }));
      });
      this.routeLayer.appendChild(g);
      const c = polar(ar.center.bearing - this.heading, this.ratio(ar.center.distanceKm) * (R - 8));
      const lg = this.stayLabel(c.x, c.y, k, ar.label, ar.at + 300 - now, 4);
      lg.classList.add('area');
      this.routeLayer.appendChild(lg);
    }
    // 條通的夜色（v1.555）：一塊淡淡的深藍，慢慢暗下來；樹、車架、燈籠、夜市長畫在上面
    for (const nt of r.nights ?? []) {
      if (nt.ring.length < 3) continue;
      this.routeLayer.appendChild(el('path', { class: 'night-area', d: `${this.pathOf(nt.ring)}Z`, style: `animation-delay:${Math.round(nt.at - now)}ms` }));
    }
    // 都更：基地範圍（紅框）
    for (const st of r.sites ?? []) {
      const d = st.rings.filter((rg) => rg.length > 2).map((rg) => `${this.pathOf(rg)}Z`).join('');
      if (d) this.routeLayer.appendChild(el('path', { class: 'renewal-site focus', d, style: `stroke-width:${(1.6 * k).toFixed(2)};animation-delay:${Math.round(st.at - now)}ms` }));
    }
    // 通學區：國小四周 150 公尺
    for (const c of r.circles ?? []) {
      if (c.ring.length > 2) this.routeLayer.appendChild(el('path', { class: 'school-zone', d: `${this.pathOf(c.ring)}Z`, style: `stroke-width:${(1.3 * k).toFixed(2)};stroke-dasharray:${(4 * k).toFixed(1)} ${(3 * k).toFixed(1)};animation-delay:${Math.round(c.at - now)}ms` }));
    }
    // 文化網（點 —— 線 —— 面）：畫在線、冒出來的東西下面
    if (r.network) {
      const nw = r.network;
      const d0 = nw.at - now;
      const g = el('g', { class: 'voyage-net' });
      const paths = nw.lines.filter((ln) => ln.points.length > 1).map((ln) => ({ d: this.pathOf(ln.points), color: ln.color }));
      const dots = nw.dots.map((dt) => ({ ...polar(dt.bearing - this.heading, this.ratio(dt.distanceKm) * (R - 8)), color: dt.color }));
      // 面：很粗、很淡的光暈，最後才暈開，重疊的地方連成一片
      for (const pa of paths) g.appendChild(el('path', { class: 'net-face', d: pa.d, style: `stroke:${pa.color};stroke-width:${(34 * k).toFixed(1)};animation-delay:${Math.round(d0 + NET_FACE_MS)}ms` }));
      if (!nw.noFace) for (const dt of dots) g.appendChild(el('circle', { class: 'net-face-dot', cx: dt.x.toFixed(1), cy: dt.y.toFixed(1), r: ((nw.faceR ?? 24) * k).toFixed(1), style: `fill:${dt.color};animation-delay:${Math.round(d0 + NET_FACE_MS)}ms` }));
      // 線：亮一點的粗線沿路長出來
      for (const pa of paths) g.appendChild(el('path', { class: 'net-line', d: pa.d, pathLength: '1', style: `stroke:${pa.color};stroke-width:${(6 * k).toFixed(1)};animation-delay:${Math.round(d0 + NET_LINE_MS)}ms` }));
      // 點：一圈一圈亮起來
      for (const dt of dots) g.appendChild(el('circle', { class: 'net-dot', cx: dt.x.toFixed(1), cy: dt.y.toFixed(1), r: (9 * k).toFixed(1), style: `stroke:${dt.color};stroke-width:${(2.5 * k).toFixed(1)};animation-delay:${Math.round(d0)}ms` }));
      this.routeLayer.appendChild(g);
    }
    // 縫合市民大道：高架先變成一道把南北切開的深灰色裂縫，幾個地方一針一針縫起來（橘色的交叉針腳），縫完裂縫變淡；
    // SOGO 走到微風的人流：一排小點一直往北走（畫在橋下空間的線下面）
    for (const sm of r.seams ?? []) {
      if (sm.points.length < 2) continue;
      const xy = (q: { bearing: number; distanceKm: number }): { x: number; y: number } => polar(q.bearing - this.heading, this.ratio(q.distanceKm) * (R - 8));
      const g = el('g', { class: 'voyage-seam' });
      // 不畫整條深色的帶子（v1.523 使用者說「一開始不用整條弄成黑的，有點可怕，在裂痕那邊稍微畫一下就可以」），只在要縫的地方畫淡淡的裂縫
      for (const w of sm.walkers) {
        const [a, b] = [xy(w.from), xy(w.to)];
        const d = `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
        // 點大一點、隔開一點，5 km 也看得出在走（v1.531 使用者說「縫合的人流動畫看不出來」）
        const gap = (15 * k).toFixed(2);
        const delay = `animation-delay:${Math.round(w.at - now)}ms,${Math.round(w.at - now)}ms`;
        g.appendChild(el('path', { class: 'seam-walkers under', d, style: `stroke-width:${(8.4 * k).toFixed(2)};stroke-dasharray:0 ${gap};--p:${gap}px;${delay}` }));
        g.appendChild(el('path', { class: `seam-walkers${w.south ? ' south' : ''}`, d, style: `stroke-width:${(6 * k).toFixed(2)};stroke-dasharray:0 ${gap};--p:${gap}px;${delay}` }));
      }
      for (const st of sm.stitches) {
        const [c, a] = [xy(st.center), xy(st.along)];
        const ang = (Math.atan2(a.y - c.y, a.x - c.x) * 180) / Math.PI;
        // 縫線跟著地圖縮放：拉近變大、拉遠變小（v1.535 使用者說「縫線的放大縮小要反過來」），再小一點（v1.536）：外圈 5 km 是 0.7 倍，0.35～1.1 倍
        const ss = Math.min(1.1, Math.max(0.35, 0.7 * Math.sqrt(5 / this.scaleKm)));
        const sg = el('g', { class: 'seam-stitch', transform: `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${ang.toFixed(1)}) scale(${(k * ss).toFixed(4)})` });
        // 還沒縫的地方先是裂縫（一開始就有），洋流號經過時縫上、裂縫淡掉
        sg.innerHTML = crackSvg(sm.at + 600 - now, st.at + 900 - now) + stitchSvg(st.at - now);
        g.appendChild(sg);
        // 名字跟裂縫一起出來；兩個縫線離不到 1 公里，名字一上一下才不會連在一起
        if (!netFar) {
          const lg = this.stayLabel(c.x, c.y, k, st.label, sm.at + 1400 - now, st.below ? 22 : -14);
          lg.classList.add('small');
          g.appendChild(lg);
        }
      }
      const lp = xy(sm.points[Math.floor((sm.points.length - 1) * sm.labelAt)]);
      if (!netFar) g.appendChild(this.stayLabel(lp.x, lp.y, k, sm.label, sm.healAt - now, -12));
      this.routeLayer.appendChild(g);
    }
    // 線從頭長到尾（步道、自行車橋、星座）、冒出來的東西：畫在樹的上面才不會被樹蓋住
    for (const rv of r.reveals ?? []) {
      if (rv.points.length < 2) continue;
      const d = this.pathOf(rv.points);
      const g = el('g', { class: `voyage-reveal ${rv.kind}` });
      const widths: Record<string, number> = { trail: 3, bridge: 8, stars: 1, culture: 2.6, light: 18 };
      // 橋、步道下面墊一條淺色的邊，壓在樹、河上面才看得到（點亮市民大道的光不用）
      if (rv.kind !== 'stars' && rv.kind !== 'light') g.appendChild(el('path', { class: 'reveal-line under', d, pathLength: '1', style: `stroke-width:${(widths[rv.kind] * k + 2 * k).toFixed(2)};animation-delay:${Math.round(rv.at - now)}ms` }));
      g.appendChild(el('path', { class: 'reveal-line', d, pathLength: '1', style: `stroke-width:${(widths[rv.kind] * k).toFixed(2)};animation-delay:${Math.round(rv.at - now)}ms${rv.color ? `;stroke:${rv.color}` : ''}` }));
      // 自行車橋上的腳踏車改成騎自行車的人（bikes，v1.529），不畫小點
      this.routeLayer.appendChild(g);
      // 字拉遠就不寫（hideKm）
      if (rv.label && !(rv.hideKm !== undefined && this.scaleKm >= rv.hideKm - 0.05)) {
        const end = rv.points[rv.labelAt !== undefined ? Math.floor((rv.points.length - 1) * rv.labelAt) : rv.kind === 'culture' ? Math.floor(rv.points.length / 2) : rv.points.length - 1];
        const p = polar(end.bearing - this.heading, this.ratio(end.distanceKm) * (R - 8));
        g.appendChild(this.stayLabel(p.x, p.y, k, rv.label, rv.at + REVEAL_MS - now, -12));
      }
    }
    // 冒出來的東西：登山中心、足球場、運動中心、星星、樹樁長回大樹、文化徑的點（螢幕像素的大小）
    const placed: Array<[number, number, number]> = [];
    for (const ic of r.icons ?? []) {
      const p = polar(ic.bearing - this.heading, this.ratio(ic.distanceKm) * (R - 8));
      const g = el('g', { class: `voyage-icon ${ic.kind}${ic.focus ? ' focus' : ''}${ic.calm ? ' calm' : ''}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${(k * (ic.scale ?? 1)).toFixed(4)})` });
      // 方向（rot 是地理方位）轉成螢幕角度：0 往右；雷達跟著指北針轉
      const deg = (ic.rot ?? 90) - this.heading - 90;
      const body = isSceneKind(ic.kind)
        ? sceneSvg(ic.kind, deg)
        : ic.kind === 'regrow'
          ? regrowSvg((ic.grow ?? ic.at) - now)
          : ic.kind === 'culture'
            ? cultureSvg(ic.char ?? '', ic.color ?? '#555')
            : ic.kind === 'service'
              ? serviceSvg(ic.char ?? '', ic.color ?? '#555')
              : ICON_SVG[ic.kind] + (ic.kind === 'wetland' && ic.rot !== undefined ? windSvg(deg) : '');
      // 待機的小動作（v1.527 使用者說「其他地方也可以動起來，以不影響效能為主」）：包一層 idle，CSS 照種類動，相位照位置錯開
      g.innerHTML = `<g class="boat-pop" style="animation-delay:${Math.round(ic.at - now)}ms"><g class="idle idle-${ic.kind}" style="--d:-${idlePhase(now, hash(ic.at) * 4000)}ms">${body}</g></g>`;
      this.routeLayer.appendChild(g);
      // 字拉遠就不寫（hideKm：寶箱、橋下空間、大巨蛋、毛孩 5 km；公園、運動中心、大型建築 10 km）
      if (!ic.label || (ic.hideKm !== undefined && this.scaleKm >= ic.hideKm - 0.05)) continue;
      const shown = (ic.grow ?? ic.at) + 500 - now;
      if (ic.small) {
        // 文化徑的名字寫在圓的下面；跟已經寫的重疊就不寫（拉近就分得開，滑鼠移過去也有介紹）
        const w = ic.label.length * 9.5 * k;
        if (placed.some(([x, y, pw]) => Math.abs(x - p.x) < (w + pw) / 2 + 2 * k && Math.abs(y - p.y) < 13 * k)) continue;
        placed.push([p.x, p.y, w]);
        const lg = this.stayLabel(p.x, p.y, k, ic.label, shown, 19);
        lg.classList.add('small');
        this.routeLayer.appendChild(lg);
      } else {
        // 名字寫在上面（放在縮放過的 g 外面，字才是一般的大小、離圖案夠遠）
        this.routeLayer.appendChild(this.stayLabel(p.x, p.y, k, ic.label, shown, -26 * (ic.scale ?? 1)));
      }
    }
    // 健身小巴：綠色的巡迴路線（示意）、每一站停車時冒出運動的長輩、一台小巴沿著路線繞（moveBoats 擺位置）
    // 三台：萬華繞圈、河濱和山林徑來回（v1.531 使用者說「5km 內所有巴士都可以移動」）
    for (const [bi, fb] of (r.fitbuses ?? []).entries()) {
      if (fb.points.length < 2) continue;
      // 拉遠小台一點、看整個文化網時退到後面（v1.528 使用者說「健身小巴拉遠可以小台一點，主軸還是以文化網為主」）；太小就不畫各站運動的長輩
      const fs = fb.size ?? 1;
      const near = !this.motionFar && !fb.dim;
      const on = `${fb.focus ? ' focus' : ''}${fb.dim ? ' net-dim' : ''}`;
      const d = this.pathOf(fb.points);
      const lg = el('g', { class: `voyage-reveal culture fitbus-route${on}` });
      lg.append(
        el('path', { class: 'reveal-line under', d, pathLength: '1', style: `stroke-width:${(4.4 * k * Math.min(1, fs)).toFixed(2)};animation-delay:${Math.round(fb.lineAt - now)}ms` }),
        el('path', { class: 'reveal-line', d, pathLength: '1', style: `stroke-width:${(2.4 * k * Math.min(1, fs)).toFixed(2)};animation-delay:${Math.round(fb.lineAt - now)}ms;stroke:#2f9e6a` }),
      );
      this.routeLayer.appendChild(lg);
      // 停站的長輩：小巴停在這一站時（moveBoats 加 on）才冒出來
      const stopEls: Element[] = [];
      fb.stops.forEach((st) => {
        if (!near) return;
        const p = polar(st.point.bearing - this.heading, this.ratio(st.point.distanceKm) * (R - 8));
        const sg = el('g', { class: `fitbus-stop${on}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${k.toFixed(4)})` });
        sg.innerHTML = fitbusStopSvg();
        this.routeLayer.appendChild(sg);
        stopEls.push(sg);
        const lb = this.stayLabel(p.x, p.y, k, st.label, fb.lineAt + 1200 - now, 30);
        lb.classList.add('small');
        if (fb.focus) lb.classList.add('focus');
        this.routeLayer.appendChild(lb);
      });
      const n = fb.points.length;
      const [xs, ys, cum] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
      fb.points.forEach((pt, i) => {
        const q = polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8));
        [xs[i], ys[i]] = [q.x, q.y];
        cum[i] = i > 0 ? cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) : 0;
      });
      if (cum[n - 1] > 0) {
        // 拉遠（或看文化網）不寫「健身小巴」，畫面不要太亂（v1.528 使用者說「拉遠就不要顯示文字」）
        const g = el('g', { class: `route-boat fitbus${on}${near ? '' : ' far'}` }) as SVGGElement;
        // 裡面再包一層：moveBoats 會改外層的 opacity（淡入），政策按鈕（不是衛福）亮著時變淡用裡面這層
        g.innerHTML = `<g class="fb-dim">${FITBUS_SVG}</g>`;
        this.routeLayer.appendChild(g);
        this.boatTracks.push({ id: `hq-fitbus-${bi}`, g, flip: g.querySelector('.boat-flip') as SVGGElement, xs, ys, cum, bus: { start: fb.start, stopAt: fb.stopAt, driveMs: fb.driveMs, stopEls }, scale: fs });
      }
    }
    // 騎自行車的人（河濱自行車道、迎風—港墘橋）：沿著路騎（moveBoats 擺位置），拉遠收起來
    (r.bikes ?? []).forEach((bk, i) => {
      const n = bk.points.length;
      if (n < 2) return;
      const [xs, ys, cum] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
      bk.points.forEach((pt, j) => {
        const q = polar(pt.bearing - this.heading, this.ratio(pt.distanceKm) * (R - 8));
        [xs[j], ys[j]] = [q.x, q.y];
        cum[j] = j > 0 ? cum[j - 1] + Math.hypot(xs[j] - xs[j - 1], ys[j] - ys[j - 1]) : 0;
      });
      if (!(cum[n - 1] > 0)) return;
      // 騎自行車的人、登山客（山林徑）、牽狗散步的人（大安森林公園）
      const kind = bk.kind ?? 'bike';
      const g = el('g', { class: `route-boat hq-bike ${kind}`, ...(bk.color ? { style: `--c:${bk.color}` } : {}) }) as SVGGElement;
      g.innerHTML = kind === 'hiker' ? HIKER_SVG : kind === 'pet' ? PETWALK_SVG : kind === 'truck' ? TRUCK_SVG : kind === 'walker' ? WALKER_SVG : kind === 'patrol' ? PATROL_SVG : kind === 'scooter' ? SCOOTER_SVG : BIKE_SVG;
      this.routeLayer.appendChild(g);
      this.boatTracks.push({ id: `hq-bike-${i}`, g, flip: g.querySelector('.boat-flip') as SVGGElement, xs, ys, cum, ride: { start: bk.start, lap: bk.lap, loop: bk.loop }, scale: kind === 'bike' ? 1.1 : kind === 'pet' ? 1.4 : 1.2 });
    });
    // 滑鼠移過去的介紹：看不見的感應圈，放在最上面（main.ts 照 data-title、data-intro 顯示）
    // 到時間才感應：一個計時器照順序打開（v1.568：原本每個圈各掛一個等著開始的 CSS 動畫，一百多個）
    this.hitPending = [];
    if (r.hits?.length) {
      const hg = el('g', { class: 'intro-hits' });
      for (const h of r.hits) {
        const p = polar(h.bearing - this.heading, this.ratio(h.distanceKm) * (R - 8));
        const c = el('circle', { class: 'intro-hit', cx: p.x.toFixed(1), cy: (p.y - (h.dy ?? 0) * k).toFixed(1), r: ((h.r ?? 12) * k).toFixed(2), 'data-title': h.title, 'data-intro': h.intro, style: `visibility:${h.at <= now ? 'visible' : 'hidden'}` }) as SVGElement;
        if (h.at > now) this.hitPending.push({ el: c, at: h.at });
        hg.appendChild(c);
      }
      this.routeLayer.appendChild(hg);
    }
    this.armHits();
  }

  /** 時間到的感應圈打開，再排下一個（加速時 shiftClock 也叫） */
  private armHits = (): void => {
    window.clearTimeout(this.hitTimer);
    const now = Date.now();
    this.hitPending = this.hitPending.filter((h) => {
      if (h.at > now) return true;
      h.el.style.visibility = 'visible';
      return false;
    });
    if (this.hitPending.length) this.hitTimer = window.setTimeout(this.armHits, Math.max(16, Math.min(...this.hitPending.map((h) => h.at)) - now));
  };

  /** 每一格畫面把洋流號擺到現在的位置（雷達藏起來時不擺，回來接著開）；沒有船就停 */
  private moveBoats = (): void => {
    cancelAnimationFrame(this.boatFrame);
    this.boatFrame = 0;
    if (this.boatTracks.length === 0) return;
    if (this.squarePx > 0 && this.stack.offsetWidth > 0) {
      const now = Date.now();
      const lap = boatPhase(now);
      const k = (SIZE / this.squarePx).toFixed(4);
      // 河流跟著船長出來；到終點淡完就整條拿掉（v1.568：原本淡完還留著，透明的水流動畫一直跑、每一格還在重算河）
      this.riverTracks = this.riverTracks.filter((t) => {
        if (t.riverOut === undefined || now < t.riverOut + RIVER_GONE_MS) return true;
        t.g.remove();
        return false;
      });
      for (const t of this.riverTracks) this.drawRiver(t, voyagePhase(now - t.voyage).at);
      for (const t of this.boatTracks) {
        // 只開一趟的（洋流總部的特效）照出發的時間走，其他的一直重複開
        // 健身小巴照自己的時間表繞圈（停站、開車）
        // 騎自行車的人：拉遠收起來
        if (t.ride) {
          t.g.style.display = this.motionFar ? 'none' : '';
          if (this.motionFar) continue;
        }
        const ph = t.bus ? fitbusPhase(now - t.bus.start, t.bus.stopAt, t.bus.driveMs) : t.ride ? bikePhase(now - t.ride.start, t.ride.lap, t.ride.loop) : null;
        // 拉遠了，健身小巴停在第一站不開
        const { at, alpha } = t.bus && ph ? (this.motionFar ? { at: t.bus.stopAt[0], alpha: ph.alpha } : ph) : ph ?? (t.voyage !== undefined ? voyagePhase(now - t.voyage) : lap);
        // 停在哪一站，那一站的長輩才出來
        if (t.bus && ph && 'stop' in ph) t.bus.stopEls.forEach((e, i) => e.classList.toggle('on', !this.motionFar && ph.stop === i));
        const p = alongLine(t.xs, t.ys, t.cum, at);
        if (p.left !== null) this.boatLeft.set(t.id, p.left);
        t.g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${t.scale !== undefined ? (Number(k) * t.scale).toFixed(4) : k})`);
        t.g.style.opacity = alpha.toFixed(2);
        if (this.boatLeft.get(t.id)) t.flip.setAttribute('transform', 'scale(-1 1)');
        else t.flip.removeAttribute('transform');
      }
    }
    this.boatFrame = requestAnimationFrame(this.moveBoats);
  };

  /**
   * 洋流號加速（v1.565 使用者說「暫停旁邊多一個加速，兩倍／四倍」）：時間往前推 d 毫秒——船、河、小巴、騎士的出發時間往前挪（main.ts 每一格叫）
   */
  shiftClock(d: number): void {
    for (const t of this.boatTracks) {
      if (t.voyage !== undefined) t.voyage -= d;
      if (t.ride) t.ride.start -= d;
      if (t.bus) t.bus.start -= d;
    }
    for (const t of this.riverTracks) {
      t.voyage -= d;
      if (t.riverOut !== undefined) t.riverOut -= d;
    }
    for (const h of this.hitPending) h.at -= d;
    this.armHits();
  }

  /** 已經畫好的 CSS 動畫（冒出來、長出來、淡入…）往前推 d 毫秒（main.ts 每 0.2 秒推一次，每一格都推太吃效能） */
  shiftCss(d: number): void {
    for (const a of this.routeLayer.getAnimations({ subtree: true })) if (a.currentTime !== null) a.currentTime = Number(a.currentTime) + d;
  }

  private placeRose(): void {
    this.placeCompass();
    for (const t of Array.from(this.roseLayer.children) as SVGTextElement[]) {
      const deg = Number(t.dataset.deg ?? 0);
      const p = polar(deg - this.heading, R + 4);
      t.setAttribute('x', p.x.toFixed(1));
      t.setAttribute('y', p.y.toFixed(1));
    }
  }

  /**
   * 掃描線掃到這個位置的時間點（相對於掃描動畫開始，秒），用來讓光點在掃過時閃一下。
   * 扇形、指針看方位角；波紋看離圓心多遠。
   */
  private sweepHitSec(angleDeg: number, radiusPx: number): number {
    const period = SWEEP_SEC[this.style.sweep];
    const a = (((angleDeg % 360) + 360) % 360) / 360;
    if (this.style.sweep === 'ripple') return (radiusPx / this.sweepR) * period * 2;
    if (this.style.sweep === 'wedge') return ((((angleDeg - WEDGE_LEAD_DEG) % 360) + 360) % 360 / 360) * period;
    return a * period;
  }

  /** 主圖層的 g 在特效層的那一組（同位置、同 class），第一次用到才建 */
  private fxTwin(g: SVGGElement): SVGGElement {
    let fx = this.fxOf.get(g);
    if (!fx) {
      fx = el('g', { class: g.getAttribute('class') ?? '', transform: g.getAttribute('transform') ?? '' }) as SVGGElement;
      this.fxOf.set(g, fx);
      this.fxLayer.appendChild(fx);
    }
    return fx;
  }

  /** 閃光層的一個圓：半徑 r 個 SVG 單位，圓心在那一組的位置 */
  private fxSpan(cls: string, r: number): HTMLSpanElement {
    const sp = document.createElement('span');
    sp.className = cls;
    Object.assign(sp.style, { width: `calc(${2 * r} * var(--u))`, height: `calc(${2 * r} * var(--u))`, left: `calc(${-r} * var(--u))`, top: `calc(${-r} * var(--u))` });
    return sp;
  }

  /**
   * 掃到時閃一下：g 裡要有 .body（光點本身），光暈和亮環畫在閃光層（同位置、同 class，顏色照舊），記下一圈裡第幾毫秒會被掃到。
   * 閃光層那一組先不建，只記位置（flashTwin 用到才建）
   */
  private addFlash(g: SVGGElement, angleDeg: number, radiusPx: number, r: number): void {
    const p = polar(angleDeg, radiusPx);
    this.flashPos.set(g, { x: p.x, y: p.y, r });
    const periodMs = SWEEP_SEC[this.style.sweep] * 1000;
    g.dataset.hit = String((((this.sweepHitSec(angleDeg, radiusPx) * 1000) % periodMs) + periodMs) % periodMs);
  }

  /** 光點在閃光層的那一組（光暈、亮環）：第一次用到（掃到、進行中的擴散圈）才建 */
  private flashTwin(g: SVGGElement): HTMLDivElement | null {
    let twin = this.flashOf.get(g);
    if (twin) return twin;
    const at = this.flashPos.get(g);
    if (!at) return null;
    twin = document.createElement('div');
    twin.className = g.getAttribute('class') ?? '';
    Object.assign(twin.style, { left: `calc(${at.x.toFixed(1)} * var(--u))`, top: `calc(${at.y.toFixed(1)} * var(--u))` });
    twin.append(this.fxSpan('fx-glow', at.r), this.fxSpan('fx-ring', at.r * RING_GROW));
    this.flashSquare.appendChild(twin);
    this.flashOf.set(g, twin);
    return twin;
  }

  /**
   * 每 40 毫秒看掃描線走到哪，上一次到這一次之間掃過的才閃一下（只跑一次的短動畫）。
   * 以前每個光點掛三個一直重複的動畫，點一多每一格畫面都要算幾百個動畫，手機會卡。
   */
  private readonly tickFlash = (): void => {
    // 切到地圖、背景分頁時不用閃
    if (document.hidden || !this.shown || this.covered || !this.sweepClock) {
      this.lastSweepMs = -1;
      return;
    }
    const now = performance.now();
    this.stepLit(now);
    if (this.flashDirty) {
      this.flashDirty = false;
      this.flashTargets = Array.from(this.svg.querySelectorAll<SVGGElement>('[data-hit]'), (g) => ({ g, at: Number(g.dataset.hit) }));
      // 店家（台派、書店雷達）營業中不閃（v1.871），只剩活動雷達進行中的會閃
      this.hasBlink = !!this.blipLayer.querySelector('.blip.phase-active:not(.store)');
    }
    // 進行中的光點閃爍：每 0.6 秒換一段（主圖層一秒改不到兩次）；沒有會閃的就不切（切一次所有光點的樣式都要重算）
    if (!this.calm?.matches && this.hasBlink) {
      const step = Math.floor(now / 600) % 2;
      if (step !== this.blinkStep) {
        this.blinkStep = step;
        this.svg.classList.toggle('blink-dim', step === 1);
        this.svg.classList.toggle('blink-on', step === 0);
      }
    } else if (this.blinkStep !== -1) {
      this.blinkStep = -1;
      this.svg.classList.remove('blink-dim', 'blink-on');
    }
    // 全螢幕鋪滿時沒有掃描線：掃到時亮一下也不用（汪星的狗在樹下也不亮）
    if (this.fill) {
      this.lastSweepMs = -1;
      return;
    }
    const periodMs = SWEEP_SEC[this.style.sweep] * 1000;
    const t = Number(this.sweepClock.currentTime ?? 0) % periodMs;
    const prev = this.lastSweepMs;
    this.lastSweepMs = t;
    if (prev < 0) return;
    for (const f of this.flashTargets) {
      // 跨過一圈的起點時分成兩段看
      if (prev <= t ? f.at > prev && f.at <= t : f.at > prev || f.at <= t) this.flash(f.g);
    }
    this.sweepMovers(prev, t, periodMs);
  };

  /**
   * 會動的點（`.sweep-lit`，汪星的狗遠遠的白點）：每次看它現在在畫面哪裡（照著走的動畫、指北針、鎖定跟著走），
   * 掃描線從上一次到這一次之間掃過它就淡淡地亮一下（data-glint="strong"：樹下、拉遠看不到的狗，亮得明顯一點）
   */
  private sweepMovers(prev: number, t: number, periodMs: number): void {
    const dots = this.svg.querySelectorAll<SVGGraphicsElement>('.sweep-lit');
    if (!dots.length) return;
    const rect = this.svg.getBoundingClientRect();
    const unit = SIZE / Math.max(1, Math.min(rect.width, rect.height));
    for (const dot of dots) {
      const b = dot.getBoundingClientRect();
      const x = C + (b.x + b.width / 2 - rect.x - rect.width / 2) * unit;
      const y = C + (b.y + b.height / 2 - rect.y - rect.height / 2) * unit;
      const at = (((this.sweepHitSec((Math.atan2(x - C, C - y) * 180) / Math.PI, Math.hypot(x - C, y - C)) * 1000) % periodMs) + periodMs) % periodMs;
      if (!(prev <= t ? at > prev && at <= t : at > prev || at <= t)) continue;
      if (dot.dataset.glint === 'strong') this.glint(x, y, Math.max(GLINT_STRONG_R[0], Math.min(GLINT_STRONG_R[1], (b.width / 2) * unit)), true);
      else this.glint(x, y, Math.max(b.width / 2, GLINT_MIN_PX) * unit);
    }
  }

  /** 會動的點亮一下：主圖層上面那一層在它現在的位置放一團淡淡的光暈，慢慢放大變淡（比光點的閃光淡、不擴散亮環），閃完拿掉 */
  private glint(x: number, y: number, r: number, strong = false): void {
    const at = document.createElement('div');
    at.className = strong ? 'sweep-glint strong' : 'sweep-glint';
    Object.assign(at.style, { left: `calc(${x.toFixed(1)} * var(--u))`, top: `calc(${y.toFixed(1)} * var(--u))` });
    const glow = this.fxSpan('fx-glow', Math.max(1, r));
    const ring = strong ? this.fxSpan('fx-ring', Math.max(1, r)) : null;
    at.append(glow, ...(ring ? [ring] : []));
    this.glintSquare.appendChild(at);
    if (typeof glow.animate !== 'function') return void at.remove();
    const calm = this.calm?.matches;
    const frames = strong ? (calm ? GLINT_STRONG_CALM : GLINT_STRONG) : calm ? GLINT_CALM : GLINT;
    const duration = strong ? GLINT_STRONG_MS : GLINT_MS;
    ring?.animate(frames, { duration, easing: 'ease-out' });
    glow.animate(frames, { duration, easing: 'ease-out' }).onfinish = () => at.remove();
  }

  /**
   * 掃到時閃一下：光暈、亮環在閃光層用動畫放大變淡；光點本體在主圖層，只分兩段變亮再回原樣
   * （本體每一格變一次的話，整個主圖層每一格都要重畫）
   */
  private flash(g: SVGGElement): void {
    const calm = !!this.calm?.matches;
    const fx = this.flashTwin(g);
    for (const part of calm ? FLASH_PARTS_CALM : FLASH_PARTS) {
      const target = fx?.querySelector<SVGElement>(part.sel);
      if (target) target.animate([part.from, part.to], { duration: part.ms, easing: 'linear' });
    }
    const body = g.querySelector<SVGElement>('.body');
    if (!body || this.lit.some((l) => l.el === body)) return;
    // 變淡、模糊的光點閃的時候保留原本的模糊，閃完回到原樣
    this.lit.push({ el: body, at: performance.now(), ms: calm ? BODY_FLASH_MS_CALM : BODY_FLASH_MS, base: body.style.filter, blur: body.dataset.blur ? ` blur(${body.dataset.blur}px)` : '', level: -1 });
  }

  /** 亮一下的光點本體：前三分之一最亮，中間三分之一一半亮，之後回原樣 */
  private stepLit(now: number): void {
    if (this.lit.length === 0) return;
    this.lit = this.lit.filter((l) => {
      const k = (now - l.at) / l.ms;
      const level = k < 1 / 3 ? 2 : k < 2 / 3 ? 1 : 0;
      if (level !== l.level) {
        l.level = level;
        l.el.style.filter = level === 0 ? l.base : `${BODY_FLASH[level]}${l.blur}`;
      }
      return level > 0 && l.el.isConnected;
    });
  }

  /**
   * 全螢幕的合群、名稱（v1.928）：照縮放分段（每 2 倍 LABEL_LEVELS 段），用這一段最拉遠時全部光點彼此的相對位置排
   * （實際比較鬆，排得下的不會疊），跟拖到哪無關；光點、階段、名稱、相對位置一樣就用記住的結果
   */
  private levelLayout(all: RadarItem[], bs: number): BlipLayout {
    const lv = Math.ceil(Math.log2(this.scaleKm) * LABEL_LEVELS - 1e-6);
    const f = this.scaleKm / 2 ** (lv / LABEL_LEVELS);
    const entries: LayoutEntry[] = all.map((it) => {
      const p = polar(it.bearing - this.heading, this.ratio(it.distanceKm) * (R - 8));
      return { it, x: (p.x - C) * f, y: (p.y - C) * f, out: !!it.outside };
    });
    // 記住結果用的鑰匙：分段、大小，每個光點的編號、階段、選到、名稱、小字、相對位置（照編號排，雜湊成兩個數字，不每一格組一大串字）
    const byId = [...entries].sort((a, b) => a.it.id - b.it.id);
    const ref = byId[0];
    let h1 = 0x811c9dc5 ^ lv;
    let h2 = Math.round(bs * 1000);
    const mix = (v: number): void => {
      h1 = Math.imul(h1 ^ v, 16777619);
      h2 = Math.imul(h2 ^ v, 2246822519) + 1;
    };
    const mixText = (t: string | undefined): void => {
      if (!t) return mix(0);
      for (let i = 0; i < t.length; i++) mix(t.charCodeAt(i));
      mix(t.length);
    };
    for (const e of byId) {
      mix(e.it.id);
      mix(LABEL_PHASE_ORDER[e.it.phase] * 8 + (e.it.selected ? 4 : 0) + (e.it.showLabel ? 2 : 0) + (e.out ? 1 : 0));
      mixText(e.it.label);
      mixText(e.it.badge);
      mix(Math.round(e.x - ref.x));
      mix(Math.round(e.y - ref.y));
    }
    const key = `${lv}|${entries.length}|${h1 >>> 0}|${h2 >>> 0}`;
    const hit = this.layoutCache.get(key);
    if (hit) return hit;
    const lay = layoutBlips(entries, bs, null);
    this.layoutCache.set(key, lay);
    if (this.layoutCache.size > 8) this.layoutCache.delete(this.layoutCache.keys().next().value!);
    return lay;
  }

  /** 建一個光點（樣子的部分：點選範圍、選到的亮環、底圈、圓點和小圖示），位置、名稱、小字另外放；大小之後 sizeBlip 跟著範圍改 */
  private buildBlip(it: RadarItem, out: boolean, v: BlipLook): SVGGElement {
    const { glyph, tint, shrink, img } = v;
    const node = el('g', {
      class: `blip phase-${it.phase} kind-${it.kind}${it.store ? ' store' : ''}${it.spot ? ' spot' : ''}${it.approx ? ' approx' : ''}${it.gray ? ' gray' : ''}${out ? ' out' : ''}${it.selected ? ' selected' : ''}`,
      tabindex: 0,
      role: 'button',
    });
    node.appendChild(el('circle', { class: 'hit', r: BLIP_HIT_R }));
    // 選到的那一則：外面一圈亮環（慢慢一明一暗），一眼看得出是哪一個
    if (it.selected) node.appendChild(el('circle', { class: 'sel-ring', r: 13 }));
    const body = el('g', { class: 'body' });
    // 全螢幕：光點後面墊一圈底色（淺色主題白、深色主題底色），疊在綠地上也看得清楚（v1.705）
    const haloR = glyph ? 12.5 : it.gray ? 5.5 : 9;
    if (this.fill && !out && !it.flag) node.appendChild(el('circle', { class: 'halo', r: haloR }));
    // 即將開始（30 分鐘內）：外面一圈黃色實線環，不會動（2026-12-11 使用者選的；減少動態也看得到），跟著光點大小縮放
    if (it.phase === 'soon' && !out && !it.flag && !it.store) body.appendChild(el('circle', { class: 'soon-ring', r: glyph ? 12.4 : 8.6 }));
    if (it.flag) {
      const f = el('text', { class: 'flag' });
      f.textContent = it.flag;
      body.appendChild(f);
    } else if (glyph) {
      const dot = el('circle', { class: 'dot topic', r: 10 });
      // 稍後開始的：模糊只加在圓點上，小圖示照樣清楚、看得出類型（v1.673 使用者說模糊但要看得出類型）
      const blur = it.fade !== undefined && !it.selected ? `filter:blur(${((1 - it.fade) * 1.5).toFixed(2)}px)` : '';
      if (tint || blur) dot.setAttribute('style', [tint ? `fill:${tint}` : '', blur].filter(Boolean).join(';'));
      body.appendChild(dot);
      if (shrink >= STORE_GLYPH_MIN_SCALE) {
        // 畫好的圖片（v1.922）；還沒畫好照舊用線條
        if (img) body.appendChild(el('image', { class: 'glyph', href: img, x: -10, y: -10, width: 20, height: 20 }));
        else {
          const ink = el('g', { class: 'glyph', transform: 'scale(0.9)' });
          ink.innerHTML = glyphSvg(glyph, 'currentColor');
          body.appendChild(ink);
        }
      }
    } else if (it.gray) body.appendChild(el('circle', { class: 'dot', r: out ? 2.5 : 3.5 }));
    else this.appendMark(body, out, it.spot, it.office);
    // 離開始越久越淡、越模糊；選取時看清楚（有小圖示的只淡一點、不整個模糊，圓點自己模糊）；
    // 稍後開始的最清楚也比即將開始淡（2026-12-11 使用者說兩種分不出來）；越近越清楚、差距拉大（laterLook）
    if (glyph && it.fade !== undefined && !it.selected) body.setAttribute('style', `opacity:${laterLook(it.fade).opacity.toFixed(2)}`);
    else if (it.fade !== undefined && !it.selected) {
      const blur = ((1 - it.fade) * 1.5).toFixed(2);
      body.setAttribute('style', `opacity:${(0.35 + 0.65 * it.fade).toFixed(2)};filter:blur(${blur}px)`);
      body.dataset.blur = blur;
    }
    node.appendChild(body);
    this.blipMeta.set(node, { look: v.look, big: 1, body, halo: node.querySelector<SVGCircleElement>('.halo'), haloR, badgeEl: null, badgeText: '', labelEl: null, labelKey: '', labelText: '', titleEl: null, tip: '' });
    this.sizeBlip(node, v.big);
    return node;
  }

  /** 光點的樣子：小圖示、顏色、大小，和認得出一不一樣的字串（大小不算，sizeBlip 另外改） */
  private blipLook(it: RadarItem, out: boolean): BlipLook {
    // 分得出主題的活動畫大一點的圓點、裡面畫小圖示（v1.672 使用者說全螢幕也顯示地圖的新圖示，v1.674 說雷達裡面也一樣）；範圍外的小點、據點照舊。
    // 約略位置也畫（v1.795 使用者說宜蘭的 M.Y.J.S 圖示沒畫出來），淡一點、虛線框
    // 灰階的（結案的市政問題）只畫一個小灰點（2026-12-22 使用者說「已經結案的圖改成一個小點就好」）
    const glyph = !out && !it.flag && !it.spot && !it.gray ? topicGlyph(it.topic) : null;
    // 店家（光點的 kind 跟活動一樣，照小圖示是店家類型分）：照類型上色，範圍拉遠跟著縮小，太小只畫圓點
    // （v1.776 使用者說台派店家的圖縮小後要跟著縮小、多一點顏色）；活動也照類型上色（v1.849），大小照舊
    const tint = it.gray ? GRAY_TINT : it.phase === 'later' && !it.selected ? mutedTint(typeColor(glyph), it.fade === undefined ? 0.5 : laterLook(it.fade).gray) : typeColor(glyph);
    const shrink = storeColor(glyph) ? storeIconScale(this.scaleKm) : 1;
    // 進行中的大一點（BLIP_ACTIVE_PX，跟地圖頁一樣）
    const big = (it.phase === 'active' && !out ? BLIP_ACTIVE_PX / BLIP_PX : 1) * shrink;
    // 小圖示的顏色（跟 CSS 的 .glyph 一樣：快開始的據點深色，其他白色）
    const ink = it.phase === 'soon' && it.kind !== 'activity' ? '#4a3a00' : '#ffffff';
    // 店家的細類（2026-12-03）：圖示畫細類的，顏色、大小照上面類型的
    const icon = glyph && storeColor(glyph) ? (subGlyph(it.sub) ?? glyph) : glyph;
    const img = icon && shrink >= STORE_GLYPH_MIN_SCALE ? glyphImage(icon, ink, () => this.draw()) : null;
    const pic = img && icon ? (glyphPics.get(`${icon}|${ink}`) ?? null) : null;
    const look = [it.kind, it.phase, it.store, it.spot, it.office, it.approx, !!it.gray, out, it.selected, it.flag ?? '', icon ?? '', tint ?? '', shrink >= STORE_GLYPH_MIN_SCALE, !!img, it.fade === undefined ? '' : it.fade.toFixed(2), this.fill].join('|');
    return { glyph: icon, tint, shrink, big, img, pic, look };
  }

  /** 光點的大小（進行中大一點、店家拉遠跟著縮小）：變了才改，縮放中也跟著範圍慢慢變（v1.925） */
  private sizeBlip(node: SVGGElement, big: number): void {
    const m = this.blipMeta.get(node);
    if (!m || Math.abs(m.big - big) < 0.004) return;
    m.big = big;
    if (big === 1) m.body?.removeAttribute('transform');
    else m.body?.setAttribute('transform', `scale(${big.toFixed(3)})`);
    m.halo?.setAttribute('r', (m.haloR * big).toFixed(2));
  }

  private appendMark(g: SVGGElement, out: boolean, spot = false, office = false): void {
    const r = out ? 4 : 6;
    if (spot && office) {
      // 房子形狀：服務處、競選總部
      const s = out ? 7 : 10;
      const w = s * 0.55;
      g.appendChild(el('path', { class: 'dot', d: `M0 ${-s * 0.62} L${w} ${-s * 0.1} V${s * 0.55} H${-w} V${-s * 0.1} Z`, 'stroke-linejoin': 'round' }));
      return;
    }
    if (spot) {
      const s = out ? 7 : 10;
      g.appendChild(el('rect', { class: 'dot', x: -s / 2, y: -s / 2, width: s, height: s, transform: 'rotate(45)' }));
      return;
    }
    switch (this.style.blip) {
      case 'buoy':
        g.appendChild(el('circle', { class: 'dot', r: r + 1 }));
        g.appendChild(el('circle', { class: 'core', r: Math.max(1.5, r - 3.5) }));
        break;
      case 'x': {
        const s = out ? 4 : 6;
        g.appendChild(el('line', { class: 'mark', x1: -s, y1: -s, x2: s, y2: s }));
        g.appendChild(el('line', { class: 'mark', x1: -s, y1: s, x2: s, y2: -s }));
        break;
      }
      default:
        g.appendChild(el('circle', { class: 'dot', r }));
    }
  }

  /** 同一格畫面裡的多次更新（範圍、光點、瓶子、地標）合成一次重畫 */
  private draw(): void {
    if (this.drawFrame) return;
    this.drawFrame = requestAnimationFrame(() => {
      this.drawFrame = 0;
      this.drawNow();
    });
  }

  /**
   * 排好的重畫現在就畫（拖曳時 main.ts 在畫面更新前算好位置，馬上畫在這一格，不再排到下一格；
   * v1.718 使用者說拖動還是有一點延遲，跟 Google 地圖手指移到哪就到哪有差距）
   */
  flush(): void {
    if (!this.drawFrame) return;
    cancelAnimationFrame(this.drawFrame);
    this.drawFrame = 0;
    this.drawNow();
  }

  /**
   * 全螢幕拖曳、放開後還在滑的時候，光點、瓶子、地標和它們的閃光整層跟著手指平移、不重建（v1.716 使用者說滑動不順：
   * 以前每一格都整個重建，30 個光點每格幾百個元素，瀏覽器跟著重新排版）。移動超過畫面短邊一半的 PAN_REBUILD 才重建一次，
   * 重建時畫面外多畫 PAN_MARGIN 一圈，拖進來的是滑進來的，不會突然冒出來；停了照常重建
   */
  private blipPan: { dx: number; dy: number } | null = null;
  private blipBuilt: {
    k: number;
    heading: number;
    pos: Array<{ x: number; y: number }>;
    /** 建的時候每個光點的位置（id → 位置）：平移多少照現在的位置算 */
    at: Map<number, { x: number; y: number }>;
    placed: Array<{ left: number; right: number; top: number; bottom: number }>;
    /** 畫面外多畫了多寬 */
    margin: number;
  } | null = null;
  /** 建好的光點（每一則一個 <g>，id → 元素）：縮放中直接移它們 */
  private blipNodes = new Map<number, SVGGElement>();
  /** 每個光點建的時候的樣子（一樣就沿用）、名稱和小字（變了才換） */
  private blipMeta = new WeakMap<SVGGElement, BlipMeta>();
  /** 全螢幕合群、名稱排好的結果（照縮放分段、光點彼此的位置記，拖曳時不用重排；最多記幾段） */
  private layoutCache = new Map<string, BlipLayout>();
  /** 上一格的比例、最後一次變的時間、停了重建的計時器 */
  private blipLastK = 0;
  private blipZoomAt = 0;
  private blipSettle = 0;

  /**
   * 拖曳中光點那幾層要平移多少：照現在的光點位置（main.ts 照你的位置算好、跟道路同一格更新）比建的時候，
   * 不照手指的移動量（v1.717 使用者說拖曳時活動會抖：手指的移動比道路早一格，手指快慢一變光點就前後晃，重建時再跳回去）。
   * 沒有光點才照手指的
   */
  private slideShift(built: NonNullable<Radar['blipBuilt']>, fallback: { dx: number; dy: number }): [number, number] {
    for (const it of this.items) {
      const was = built.at.get(it.id);
      if (!was) continue;
      const p = polar(it.bearing - this.heading, this.ratio(it.distanceKm) * (R - 8));
      return [p.x - was.x, p.y - was.y];
    }
    return [fallback.dx, fallback.dy];
  }

  private drawNow(): void {
    const k = (R - 8) / this.scaleKm;
    const moving = this.panning || this.panFling !== 0;
    const built = this.blipBuilt;
    const shift = this.blipPan;
    const [dx, dy] = built && shift ? this.slideShift(built, shift) : [0, 0];
    const slide =
      this.fill &&
      !this.inSpace &&
      moving &&
      !!built &&
      !!shift &&
      built.k === k &&
      built.heading === this.heading &&
      Math.hypot(dx, dy) < Math.min(this.blipCanvas.on ? built.margin * 0.75 : PAN_REBUILD * Math.min(RADAR_VIEW.hx, RADAR_VIEW.hy), FLAT_PAN_KM * k);
    const sliding = [this.blipLayer, this.selLayer, this.fxLayer, this.bottleLayer, this.landmarkLayer];
    // 縮放中（zoomMove）：光點沿用（v1.921 起不再每一格重建），合群、名稱每一格照現在的位置排（v1.926 使用者說名稱也在縮放的時候就排出來；
    // 名稱照縮放分段排、跨段才換，v1.928），新進畫面的馬上畫（v1.925）；掃描線的閃光、進行中的擴散圈、光點的前後順序停了 BLIP_SETTLE_MS 才重做
    const nowMs = performance.now();
    if (k !== this.blipLastK) {
      if (this.blipLastK !== 0) {
        this.blipZoomAt = nowMs;
        window.clearTimeout(this.blipSettle);
        this.blipSettle = window.setTimeout(() => {
          this.blipSettle = 0;
          this.draw();
        }, BLIP_SETTLE_MS + 20);
      }
      this.blipLastK = k;
    }
    const zoomMove = !slide && nowMs - this.blipZoomAt < BLIP_SETTLE_MS && !this.inSpace && !this.earthHidden;
    if (slide && built && shift) {
      this.drawStreets();
      this.drawMetro();
      this.drawPark();
      this.drawOutline();
      this.drawElection();
      this.drawRoutes();
      this.drawScaleBar();
      this.drawPreviews();
      this.drawYou();
      this.drawFound();
      this.drawMover();
      const t = `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`;
      for (const g of sliding) g.setAttribute('transform', t);
      const px = this.squarePx / SIZE;
      this.flashSquare.style.transform = this.bottleSquare.style.transform = `translate(${(dx * px).toFixed(2)}px, ${(dy * px).toFixed(2)}px)`;
      if (this.blipCanvas.on) this.blipCanvas.slide(dx * px, dy * px);
      this.drawPlaceLabels(
        built.pos.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        built.placed.map((b) => ({ left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy })),
      );
      return;
    }
    for (const g of sliding) g.removeAttribute('transform');
    this.flashSquare.style.transform = this.bottleSquare.style.transform = '';
    this.blipPan = { dx: 0, dy: 0 };
    // 拖曳中重建：畫面外多畫一圈（滑進來用）
    // 縮放中畫面外多畫一點點（進來時不會突然冒出來）
    // 店家整批畫在畫布上（blip-canvas.ts）：一直多畫一圈，拖的時候整張平移；還有星星（總部、市民之夜）時照舊，星星要在光點上面
    const canvas = this.fill && this.onlyStores && !this.inSpace && !this.earthHidden && this.squarePx > 0 && this.landmarks.length === 0 && !this.nightStars;
    const short = Math.min(RADAR_VIEW.hx, RADAR_VIEW.hy);
    const margin = !this.fill ? 0 : (canvas ? !zoomMove : moving) ? PAN_MARGIN * short : zoomMove ? 0.1 * short : 0;
    this.flashDirty = true;
    // 特效層、閃光層跟著主圖層整個重建（光點、瓶子、地標各自建它們的那一組）
    this.fxLayer.replaceChildren();
    this.fxOf = new WeakMap();
    this.flashSquare.replaceChildren();
    this.flashOf = new WeakMap();
    this.flashPos = new WeakMap();
    // 正在亮的光點先回原樣（光點會沿用，不然會一直亮著）
    for (const l of this.lit) l.el.style.filter = l.base;
    this.lit = [];
    this.drawStreets();
    this.drawMetro();
    this.drawPark();
    this.drawOutline();
    this.drawElection();
    this.drawSpace();
    this.drawRoutes();
    this.drawScaleBar();
    this.drawBottles();
    this.drawLandmarks();
    this.drawPreviews();
    this.drawYou();
    this.drawFound();
    this.drawMover();
    const pos = new Map<number, { x: number; y: number; out: boolean; angle: number; r: number }>();
    // 太空：地球另一面的不畫；地球太小時都擠在一起，不畫
    const all = this.earthHidden ? [] : this.inSpace ? this.items.filter((it) => it.distanceKm <= HORIZON_KM) : this.items;
    for (const it of all) {
      const ratio = this.ratio(it.distanceKm);
      const angle = it.bearing - this.heading;
      // 範圍外的貼在外圈；全螢幕鋪滿時畫面外的不畫（選取的也不畫：詳細資料寫了多遠、哪個方向）
      const lim = this.edgeR(angle);
      const beyond = ratio * (R - 8) > lim;
      // 拖曳中畫面外一圈裡的照實際位置畫（在畫面外，滑進來）
      if (this.fill && ratio * (R - 8) > lim + margin) continue;
      const r = this.fill ? ratio * (R - 8) : Math.min(ratio * (R - 8), lim);
      pos.set(it.id, { ...polar(angle, r), out: (beyond && !this.fill) || !!it.outside, angle, r });
    }
    const items = all.filter((it) => pos.has(it.id));
    // 光點、名稱照固定的螢幕大小畫（BLIP_PX）：合成一群的距離、名稱的位置都照這個倍數
    const bs = this.blipScale();
    // 合群、名稱（layoutBlips）：全螢幕照縮放分段、用全部光點彼此的相對位置排（levelLayout，記住結果），拖曳時完全不變、
    // 回到同一個畫面一定一樣，縮放只有跨段時才換；一般雷達（外面的貼在邊上）照螢幕位置每次排
    const lay = this.fill && !this.inSpace && !this.earthHidden ? this.levelLayout(all, bs) : layoutBlips(items.map((it) => ({ it, ...pos.get(it.id)! })), bs, viewRect());
    const shownById = new Map(items.map((it) => [it.id, it]));
    const groups: RadarItem[][] = [];
    for (const ids of lay.groups) {
      const g = ids.map((id) => shownById.get(id)).filter((it): it is RadarItem => !!it);
      if (g.length > 0) groups.push(g);
    }
    // 一群的代表：排好的第一個（代表在畫面外的話是畫面裡的第一個，名稱不寫）
    const leaderOf = (g: RadarItem[]): RadarItem => g[0];
    // 名稱、小字畫在畫面上的方框（地名避開這些）
    const labelLines = new Map<number, { text: string; at: LabelAt; anchor: 'start' | 'middle' | 'end' }>();
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    for (const [id, l] of lay.labels) {
      const p = pos.get(id);
      if (!p) continue;
      labelLines.set(id, l);
      placed.push({ left: p.x + l.box[0], top: p.y + l.box[1], right: p.x + l.box[2], bottom: p.y + l.box[3] });
    }
    for (const [id, b] of lay.badges) {
      const p = pos.get(id);
      if (p) placed.push({ left: p.x + b[0], top: p.y + b[1], right: p.x + b[2], bottom: p.y + b[3] });
    }
    this.drawPlaceLabels([...pos.values()], placed);
    this.blipBuilt = { k, heading: this.heading, pos: [...pos.values()], at: new Map([...pos].map(([id, p]) => [id, { x: p.x, y: p.y }])), placed, margin };
    // 光點沿用上次建的（v1.922 使用者選「停下來沿用原本的圖示」：以前每次重建把幾百個光點全部丟掉重做，放開手指後頓一下）：
    // 樣子（種類、階段、圖示、顏色、大小、選到…）一樣就只改位置、名稱、小字，不一樣才重做；順序有變才重排
    // 換成（或換回）用畫布畫：原本的元素全部拿掉
    if (canvas !== this.blipCanvas.on) {
      this.blipLayer.replaceChildren();
      this.selLayer.replaceChildren();
      this.blipNodes.clear();
      this.svg.style.cursor = this.stack.title = '';
      if (!canvas) this.blipCanvas.off();
    }
    const host = canvas ? this.selLayer : this.blipLayer;
    const dots: DotItem[] = [];
    const samples = new Map<string, [RadarItem, BlipLook]>();
    const prevNodes = this.blipNodes;
    this.blipNodes = new Map();
    const order: SVGGElement[] = [];
    for (const g of groups) {
      const lead = leaderOf(g);
      const ids = g.map((it) => it.id).join(',');
      // 代表最後畫，疊在最上面
      for (const it of [...g.filter((x) => x !== lead), lead]) {
        const p = pos.get(it.id)!;
        const v = this.blipLook(it, p.out);
        const big = v.big;
        if (canvas && !it.selected) {
          const l = it === lead ? labelLines.get(it.id) : undefined;
          dots.push({ look: v.look, x: p.x, y: p.y, big, glyph: v.pic, label: l ? { text: l.text, ...labelSpot(l.at, l.anchor) } : null });
          samples.set(v.look, [it, v]);
          if (it.glow && !p.out) this.drawGlow(it.glow, p, GLOW_R * bs * big);
          continue;
        }
        let node = prevNodes.get(it.id);
        let meta = node ? this.blipMeta.get(node) : undefined;
        if (!node || !meta || meta.look !== v.look) {
          // 樣子變了（例如拉遠到圖示換成圓點）：舊的馬上拿掉（v1.927 使用者說縮放中圓點跟圖示切換時，不放開兩指移動會同時出現圓點跟圖示：
          // 縮放中不重排，以前舊的要等停了才清掉）
          node?.remove();
          node = this.buildBlip(it, p.out, v);
          meta = this.blipMeta.get(node)!;
        } else this.sizeBlip(node, big);
        node.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${bs.toFixed(4)})`);
        node.dataset.id = String(lead.id);
        node.dataset.group = ids;
        this.addFlash(node, p.angle, p.r, (p.out ? 5 : 7) * bs * big);
        if (it.glow && !p.out) this.drawGlow(it.glow, p, GLOW_R * bs * big);
        // 進行中的擴散圈（從 6 放大到 22）：跟光暈同一組；店家營業中不擴散（v1.871，幾百家店一起一直播動畫會卡）
        if (it.phase === 'active' && !it.store && !zoomMove) this.flashTwin(node)?.appendChild(this.fxSpan('ping', 22 * bs));
        const lbl = it === lead ? labelLines.get(it.id) : undefined;
        // 還有多久開始：寫在光點正下方，不跟著變淡；名稱寫在下方時不寫，免得疊在一起
        const badge = it === lead && it.badge && lbl?.at !== 'below' ? it.badge : '';
        // 上方、下方照左右位置對齊；右邊、左邊寫在光點旁邊（跟光點同高）
        const spot = lbl ? labelSpot(lbl.at, lbl.anchor) : null;
        const anchor = spot?.anchor ?? 'middle';
        const tip = g.length > 1 ? g.map((x) => x.label).join('、') : it.label;
        // 小字、名稱、滑鼠移過去的說明：變了才改那一個；名稱換邊只改位置、對齊，不重做（v1.928：縮放跨段時名稱會換邊）
        if (meta.badgeText !== badge) {
          meta.badgeText = badge;
          if (!badge) {
            meta.badgeEl?.remove();
            meta.badgeEl = null;
          } else {
            meta.badgeEl ??= node.appendChild(el('text', { class: 'badge', 'text-anchor': 'middle', y: 19 }) as SVGTextElement);
            meta.badgeEl.textContent = badge;
          }
        }
        if (meta.badgeEl) meta.badgeEl.style.fill = it.badgeColor ?? '';
        if (!lbl || !spot) {
          if (meta.labelEl) {
            meta.labelEl.remove();
            meta.labelEl = null;
            meta.labelKey = '';
            meta.labelText = '';
          }
        } else {
          // 一行，直接寫在 <text>（不另外包 tspan，名稱一多元素少一半）
          meta.labelEl ??= node.appendChild(el('text', { class: 'label' }) as SVGTextElement);
          const key = `${lbl.at}|${anchor}`;
          if (meta.labelKey !== key) {
            meta.labelKey = key;
            meta.labelEl.setAttribute('text-anchor', anchor);
            meta.labelEl.setAttribute('x', String(spot.dx));
            meta.labelEl.setAttribute('y', String(spot.dy));
          }
          if (meta.labelText !== lbl.text) {
            meta.labelText = lbl.text;
            meta.labelEl.textContent = lbl.text;
          }
        }
        if (meta.tip !== tip) {
          meta.tip = tip;
          meta.titleEl ??= node.appendChild(el('title') as SVGTitleElement);
          meta.titleEl.textContent = tip;
        }
        order.push(node);
        this.blipNodes.set(it.id, node);
      }
    }
    if (canvas) {
      const unit = this.squarePx / SIZE;
      this.blipCanvas.paint(this.boxPx, { unit, margin: margin * unit, bs, mid: C, moving: zoomMove }, dots, (d) => this.dotLook(...samples.get(d.look)!));
      // 點的時候照這個找（選到的那一家也算）；名稱的方框跟著代表
      this.blipCanvas.hits = groups.flatMap((g) => {
        const lead = leaderOf(g);
        const ids = g.map((x) => x.id);
        const tip = g.map((x) => x.label).join('、');
        // 看得到的圓（連底圈）多大
        const r = BLIP_SEEN_PX * 0.8 * bs * Math.max(0.6, storeIconScale(this.scaleKm));
        return g.map((it) => {
          const p = pos.get(it.id)!;
          const l = it === lead ? lay.labels.get(it.id) : undefined;
          return { id: lead.id, ids, x: p.x, y: p.y, r, tip, box: l ? { left: p.x + l.box[0], top: p.y + l.box[1], right: p.x + l.box[2], bottom: p.y + l.box[3] } : null };
        });
      });
    }
    if (zoomMove) {
      // 縮放中不重排（幾百個光點搬來搬去瀏覽器要重算）：新的加在最上面，畫面外的先藏起來，停了再整理
      for (const node of order) {
        if (!node.isConnected) host.appendChild(node);
        else if (node.hasAttribute('display')) node.removeAttribute('display');
      }
      // 畫面外的留著（藏起來），回到畫面時沿用
      for (const [id, node] of prevNodes) {
        if (this.blipNodes.has(id)) continue;
        if (!node.hasAttribute('display')) node.setAttribute('display', 'none');
        this.blipNodes.set(id, node);
      }
      return;
    }
    // 順序有變（或有新的、拿掉的）才重排；一樣就不動，瀏覽器不用重算
    for (const node of order) if (node.hasAttribute('display')) node.removeAttribute('display');
    const kids = host.children;
    let same = kids.length === order.length;
    for (let i = 0; same && i < order.length; i++) same = kids[i] === order[i];
    if (!same) host.replaceChildren(...order);
  }

  /** 店家的一種樣子（畫布用）：照平常的做法建一個光點，讀出 styles.css 算好的顏色、粗細 */
  private dotLook(it: RadarItem, v: BlipLook): DotLook {
    const node = this.buildBlip(it, false, { ...v, big: 1, img: null });
    node.querySelector('g.glyph')?.remove();
    node.appendChild(el('text', { class: 'label' })).textContent = '名';
    this.probe.replaceChildren(node);
    const look = readLook(node);
    this.probe.replaceChildren();
    return look;
  }
}
