/**
 * 地球 3D 裡畫了模型的市政問題（純資料，不用 three.js）：civic3d.ts 照這個畫，worker 的市政小幫手（woofBuilder.ts）照這個知道
 * 現在那裡有什麼、佔了哪裡（2026-12-22 使用者說在 3D 裡放小幫手解決市政問題）。
 * 座標是公尺 [東, 北]（原點跟 woof-land.ts 的 WOOF_O 一樣）
 */
import type { Pt } from './woof-land';

/** 一塊長方形（施工圍籬、傘）：中心、東西寬、南北長 */
export interface Fence {
  c: Pt;
  w: number;
  d: number;
}
export interface CivicSite {
  /** 照哪一天的進度畫 */
  asOf: string;
  /** 卡片上寫 3D 裡畫了什麼 */
  note: string;
  /** 圖示放哪 */
  pin: Pt;
  /** 現在佔的地（立好的、圍起來的、規劃要蓋的）：提案沒說要換掉它的話不能蓋在這裡 */
  occupied: Fence[];
}

/**
 * 市政小幫手的提案（2026-12-22 使用者說「小幫手的限制要更多 只能產生地球能做到的事情」）：佔的地都要在問題的位置 reach 公尺內、
 * 離提案中心最遠 radius 公尺、最高 up 公尺（另外不能有生物、不能浮在半空、不能蓋進真的房子，worker/src/woofbuilds.ts earthProblems）
 */
export const CIVIC_LIMITS = { reach: 60, radius: 40, up: 30 };

// ---- 信義區行人遮陽傘（2514）
/** 立好的：傘面半徑約 3.8 公尺、高約 5.6 公尺 */
export const SUNSHADE_BUILT: Array<{ at: Pt; tone: 0 | 1 }> = [
  // 遠雄金融中心南側（松高路 1 號前方空地）：2 座，在兩條草皮中間的鋪面上
  { at: [446, -9.5], tone: 0 },
  { at: [461, -9.5], tone: 0 },
  // 對面（基隆路車行地下道上方、市民廣場的東北角）：1 座
  { at: [381, -46], tone: 1 },
];
export const SUNSHADE_FENCES: Fence[] = [
  { c: [453.5, -9.5], w: 26, d: 11 },
  { c: [381, -46.5], w: 10, d: 10 },
];
/** 還沒蓋的：市政大樓東北角、世貿展覽大樓東南角、101 西南角 */
export const SUNSHADE_PLANNED: Pt[] = [
  [540, -45],
  [369, -688],
  [410, -690],
];

export const CIVIC_SITES: Record<number, CivicSite> = {
  2514: {
    asOf: '2026-12-14',
    note:
      '市府路、基隆路一段、松高路口的 3 座（遠雄金融中心南側 2 座、對面市民廣場那角 1 座）主結構、傘面立好了，還圍著施工圍籬；其他 3 處（市政大樓東北角、世貿展覽大樓東南角、101 西南角）的 5 座還沒蓋，地上是虛線圈。新工處說這 3 座預計 12 月底完成，其他照契約 2027 年 1 月中旬前完成。位置照 OpenStreetMap 和照片估的。',
    pin: [453.5, -9.5],
    occupied: [...SUNSHADE_FENCES, ...SUNSHADE_PLANNED.map((c) => ({ c, w: 8, d: 8 }))],
  },
};
