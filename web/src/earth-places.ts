/**
 * 地球 3D 大地圖、小地圖上的地標和路名（2026-12-22 使用者說「叫車 選目的地 地圖沒有地標顯示 例如101 很難選地點」，
 * 選了「地標、常去的地方、整個範圍都做」）：有哪些、停哪裡、字怎麼排才不重疊（純函式；畫的在 earth-map-labels.ts）。
 * 名稱、位置：© OpenStreetMap contributors（ODbL）；座標是公尺 [東, 北]，跟 xinyi.json 一樣
 */
import { EARTH_ROADS } from './earth-roads';
import type { Box, Pt } from './woof-land';

export type PlaceKind = 'tower' | 'gov' | 'hall' | 'office' | 'bus' | 'metro' | 'shop' | 'hotel' | 'park' | 'stadium';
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
  kind: PlaceKind;
  /** 1 一直寫、2 拉近一點、3 再拉近才寫 */
  rank: 1 | 2 | 3;
  /** 小地圖也寫 */
  mini?: true;
  /** 「常去的地方」的按鈕 */
  chip?: string;
}
export const EARTH_PLACES: readonly EarthPlace[] = [
  { name: '台北101', at: [525, -634], go: [533, -686], kind: 'tower', rank: 1, mini: true, chip: '台北101' },
  { name: '臺北市政府', at: [491, -208], go: [416, -208], kind: 'gov', rank: 1, mini: true, chip: '市政府' },
  { name: '臺北市議會', at: [243, -106], go: [207, -106], kind: 'gov', rank: 1, mini: true, chip: '市議會' },
  { name: '國父紀念館', at: [70, 67], go: [66, -186], stand: [68, 2], kind: 'hall', rank: 1, mini: true, chip: '國父紀念館' },
  { name: '世貿一館', at: [263, -593], go: [276, -698], kind: 'office', rank: 1, mini: true, chip: '世貿一館' },
  { name: '市府轉運站', at: [555, 126], go: [520, 176], kind: 'bus', rank: 1, chip: '市府轉運站' },
  { name: '捷運市政府站', label: '市政府站', at: [593, 211], go: [580, 176], kind: 'metro', rank: 1, chip: '捷運市政府站' },
  { name: '捷運台北101/世貿站', label: '101/世貿站', at: [371, -684], go: [371, -690], kind: 'metro', rank: 1, chip: '捷運101/世貿站' },
  { name: '捷運國父紀念館站', label: '國父紀念館站', at: [-168, 192], go: [-168, 192], kind: 'metro', rank: 1, chip: '捷運國父紀念館站' },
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
  { name: '遠雄金融中心', at: [464, 24], go: [464, -14], kind: 'office', rank: 3 },
  { name: '統一國際大樓', at: [583, 35], go: [583, -14], kind: 'office', rank: 3 },
  { name: '聯合報大樓', at: [358, 241], go: [358, 212], kind: 'office', rank: 3 },
  { name: '世貿廣場', at: [189, -467], go: [150, -467], stand: [189, -467], kind: 'park', rank: 3 },
  { name: '信義廣場', at: [659, -652], go: [606, -652], kind: 'park', rank: 3 },
  { name: '正和公園', at: [-31, -371], go: [-31, -371], kind: 'park', rank: 3 },
  { name: '光復市場', at: [92, -345], go: [80, -330], kind: 'shop', rank: 3 },
  { name: '翠湖', at: [-74, -109], go: [-74, -186], stand: [-74, -109], kind: 'park', rank: 3 },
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
