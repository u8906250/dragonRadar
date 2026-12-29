/**
 * 地球 3D 的小地圖、大地圖上的市政問題畫在哪裡、多大（CSS 像素，畫的在 park3d.ts drawIssueSpots）
 * 2026-12-29 使用者說「有看到了 但有點不清楚」：圖示放大、加光圈，距離寫在白底的小牌子上、不蓋到圖示；大地圖寫名稱。
 */
type Pt = [number, number];
export type Rect = [number, number, number, number];

/** 小地圖（手機的比較小）、大地圖上圖示的直徑 */
export const ringIcon = (css: number): number => (css < 120 ? 24 : 27);
export const BIG_ICON = 32;
/** 小地圖邊上寫多遠以內的市政問題（公尺）；這個範圍裡都沒有的時候標最近的那一則 */
export const RING_M = 1500;
/** 距離牌子的高 */
export const TAG_H = 14;
const TAG_CH = 6.2;
/** 牌子蓋住圖示邊緣多少（只蓋到外圈，不蓋到中間的圖） */
const TAG_LAP = 4;
/** 中間的箭頭（你）佔的半徑 */
export const YOU_R = 11;

export interface IssueMark<T> {
  spot: T;
  x: number;
  y: number;
  /** 超出小地圖、貼在邊上的：往外的方向（畫小箭頭） */
  out: Pt | null;
  /** 距離的牌子（只有貼在邊上的有） */
  tag: { text: string; x: number; y: number; w: number } | null;
}

/** 640 m、1.2 km */
export const farText = (m: number): string => (m >= 995 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(1, Math.round(m / 10)) * 10} m`);

/**
 * 圓的小地圖（直徑 css）：中間是 c，每個 CSS 像素 mpp 公尺。範圍外的貼在邊上、寫多遠；結案的只有真的在範圍裡才標。
 * 遠的排前面（先畫），近的疊在上面
 */
export function ringIssues<T extends { at: Pt; closed: boolean }>(spots: readonly T[], c: Pt, mpp: number, css: number): Array<IssueMark<T>> {
  const all = spots.map((spot) => ({ spot, d: Math.hypot(spot.at[0] - c[0], spot.at[1] - c[1]) })).sort((a, b) => b.d - a.d);
  const open = all.filter((q) => !q.spot.closed);
  const nearest = open[open.length - 1];
  const size = ringIcon(css);
  const R = css / 2 - (size / 2 + 9);
  return all.flatMap(({ spot, d }): Array<IssueMark<T>> => {
    const [ux, uy]: Pt = d > 0 ? [(spot.at[0] - c[0]) / d, -(spot.at[1] - c[1]) / d] : [0, 0];
    const r = d / mpp;
    if (spot.closed) return r > css / 2 ? [] : [{ spot, x: css / 2 + ux * r, y: css / 2 + uy * r, out: null, tag: null }];
    if (r <= R) return [{ spot, x: css / 2 + ux * r, y: css / 2 + uy * r, out: null, tag: null }];
    if (d > RING_M && spot !== nearest.spot) return [];
    const [x, y] = [ux * R, uy * R];
    const text = farText(d);
    const w = text.length * TAG_CH + 8;
    // 牌子掛在圖示靠中間的那一邊（上半圈掛下面、下半圈掛上面），不碰到中間的箭頭、不超出圓
    const ty = y + (uy > 0.05 ? -1 : 1) * (size / 2 + TAG_H / 2 - TAG_LAP);
    const near = Math.max(0, Math.abs(ty) - TAG_H / 2);
    const clear = near < YOU_R ? Math.sqrt(YOU_R ** 2 - near ** 2) + w / 2 : 0;
    const most = Math.sqrt((css / 2 - 1) ** 2 - (Math.abs(ty) + TAG_H / 2) ** 2) - w / 2;
    const tx = (ux < 0 ? -1 : 1) * Math.min(most, Math.max(clear, Math.abs(x)));
    return [{ spot, x: css / 2 + x, y: css / 2 + y, out: [ux, uy], tag: { text, x: css / 2 + tx, y: css / 2 + ty, w } }];
  });
}

/** 小地圖上市政問題佔的地方：地標避開 */
export const ringBoxes = (marks: ReadonlyArray<IssueMark<unknown>>, size: number): Rect[] =>
  marks.flatMap(({ x, y, tag }) => {
    const h = size / 2 + 1;
    const icon: Rect = [x - h, y - h, x + h, y + h];
    return tag ? [icon, [tag.x - tag.w / 2, tag.y - TAG_H / 2, tag.x + tag.w / 2, tag.y + TAG_H / 2] as Rect] : [icon];
  });

/** 大地圖上寫的短名稱：括號以後的不寫，最多 14 個字 */
export function issueName(title: string): string {
  const t = title.replace(/[（(].*$/s, '').trim() || title.trim();
  const ch = [...t];
  return ch.length > 14 ? `${ch.slice(0, 13).join('')}…` : t;
}
