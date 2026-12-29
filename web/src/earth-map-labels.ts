/** 地球 3D 大地圖、小地圖：畫地標的圖示和字、路名（位置在 earth-places.ts 排好） */
import type { PlaceKind, PlaceMark, RoadMark } from './earth-places';

/** 圖示：24×24 的形狀（挖空用 evenodd）、底色 */
const KIND: Record<PlaceKind, { d: string; color: string }> = {
  tower: { color: '#0f7f8a', d: 'M11.2 1.5h1.6V5h-1.6zM9.6 9l.9-4h3l.9 4zM8.8 14l1-5h4.4l1 5zM8 19l1-5h6l1 5zM6.5 19.5h11V22h-11z' },
  gov: { color: '#4b5fc4', d: 'M12 3l9 5H3zM5 9.5h2.6V17H5zM10.7 9.5h2.6V17h-2.6zM16.4 9.5H19V17h-2.6zM3.5 18.3h17V21h-17z' },
  hall: { color: '#b0602a', d: 'M12 3c3 3 6 4 10 4.4-1 1-2 1.7-3 1.9V18h-2.6v-8H7.6v8H5V9.3C4 9.1 3 8.4 2 7.4 6 7 9 6 12 3zM3.5 19h17v2.2h-17z' },
  office: { color: '#56606e', d: 'M4.5 21V3.5h9V21zM6.7 6v2h1.6V6zM9.8 6v2h1.6V6zM6.7 10v2h1.6v-2zM9.8 10v2h1.6v-2zM6.7 14v2h1.6v-2zM9.8 14v2h1.6v-2zM15 21V9h4.5v12z' },
  bus: { color: '#d07a12', d: 'M5 3.5h14A1.5 1.5 0 0 1 20.5 5v12H19v3h-2.7v-3H7.7v3H5v-3H3.5V5A1.5 1.5 0 0 1 5 3.5zM6 6v5.5h12V6z' },
  metro: { color: '#2468b4', d: 'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3l2 3h-2.7l-1.9-3H9.6l-1.9 3H5l2-3a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM6.5 6v5h11V6zM8 13.2a1.3 1.3 0 1 0 .01 0zM16 13.2a1.3 1.3 0 1 0 .01 0z' },
  shop: { color: '#c8435a', d: 'M4.8 8h14.4l1 13H3.8zM8 8V6.6a4 4 0 0 1 8 0V8h-2V6.6a2 2 0 0 0-4 0V8z' },
  hotel: { color: '#7e57b8', d: 'M2.5 5h2.4v8H12V8h6.3a3.2 3.2 0 0 1 3.2 3.2V19h-2.4v-3H4.9v3H2.5zM8.4 8a2.1 2.1 0 1 0 .01 0z' },
  park: { color: '#3b8a45', d: 'M12 2a6 6 0 0 1 4.6 9.8A4.4 4.4 0 0 1 15 17h-1.8v5h-2.4v-5H9a4.4 4.4 0 0 1-1.6-5.2A6 6 0 0 1 12 2z' },
  stadium: { color: '#b0602a', d: 'M2 14C2 8.5 6.5 5 12 5s10 3.5 10 9v5H2zM5 14.5h14c-.4-4-3.3-6.5-7-6.5s-6.6 2.5-7 6.5z' },
  school: { color: '#8a5a2b', d: 'M12 4l10 4.6-10 4.6L2 8.6zM6 12.2l6 2.8 6-2.8v4.3c-1.4 1.6-3.5 2.5-6 2.5s-4.6-.9-6-2.5zM20 10.2h1.5v6H20z' },
  peak: { color: '#3b7f4f', d: 'M9 5l5 8 2-3 6 10H2zM9 8.6L6.6 13l1.6-.6L9.4 14l1.8-1.6z' },
  market: { color: '#d0562a', d: 'M4 4h16l1.5 5.5a2.4 2.4 0 0 1-3.2 1.8V20H5.700v-8.700A2.4 2.4 0 0 1 2.500 9.500zM8 13v4.500h8V13z' },
  hospital: { color: '#c23b4b', d: 'M9.500 3h5v6.500H21v5h-6.500V21h-5v-6.500H3v-5h6.500z' },
  train: { color: '#1f5c9a', d: 'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3l2 3h-2.700l-1.900-3H9.600l-1.900 3H5l2-3a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM6.500 6v5h11V6zM8 13.200a1.300 1.300 0 1 0 .01 0zM16 13.200a1.300 1.300 0 1 0 .01 0z' },
};

/** 「常去的地方」按鈕前面的小圖示 */
export const kindSvg = (k: PlaceKind): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" style="background:${KIND[k].color}"><path d="${KIND[k].d}" fill="#fff" fill-rule="evenodd"/></svg>`;

const FONT = 'system-ui, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const paths = new Map<PlaceKind, Path2D>();

/** 畫布的一個像素是 1/dpr 個 CSS 像素 */
export function drawRoadMarks(g: CanvasRenderingContext2D, roads: readonly RoadMark[], dpr: number): void {
  g.save();
  g.scale(dpr, dpr);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  for (const r of roads) {
    g.font = `600 ${r.size}px ${FONT}`;
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    for (const q of r.chars) g.strokeText(q.ch, q.x, q.y);
    g.fillStyle = '#6b6459';
    for (const q of r.chars) g.fillText(q.ch, q.x, q.y);
  }
  g.restore();
}

/** 地標的圖示、字調淡一點（2026-12-29 使用者說「各大地標可以稍微暗一點」，市政問題才看得清楚） */
const DIM = 0.62;
const DIM_TEXT = '#77716a';

export function drawPlaceMarks(g: CanvasRenderingContext2D, marks: readonly PlaceMark[], dpr: number): void {
  g.save();
  g.scale(dpr, dpr);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  for (const m of marks) {
    const k = m.place.kind;
    g.globalAlpha = DIM;
    g.beginPath();
    g.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    g.fillStyle = KIND[k].color;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
    let p = paths.get(k);
    if (!p) paths.set(k, (p = new Path2D(KIND[k].d)));
    const s = (m.r * 1.24) / 24;
    g.save();
    g.translate(m.x - 12 * s, m.y - 12 * s);
    g.scale(s, s);
    g.fillStyle = '#ffffff';
    g.fill(p, 'evenodd');
    g.restore();
    g.globalAlpha = 1;
    if (!m.named) continue;
    g.font = `${m.place.rank === 1 ? 700 : 600} ${m.size}px ${FONT}`;
    g.lineWidth = 3.5;
    g.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    g.strokeText(m.text, m.tx, m.ty);
    g.fillStyle = DIM_TEXT;
    g.fillText(m.text, m.tx, m.ty);
  }
  g.restore();
}
