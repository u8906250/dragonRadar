/**
 * 一格裡的海（2026-12-11 使用者說靠近海岸線放大縮小時海的顏色會不見）：雷達 16 km 內的海是街道圖磚裡的，
 * 圖磚還沒到的那一格先用陸地的形狀（台灣的海岸線）算出那一格的海塗上去（main.ts seaStandIn）。
 */

/** 每一圈的範圍 [南, 西, 北, 東]（同一份陸地算一次） */
const ringBoxes = new WeakMap<Array<Array<[number, number]>>, Array<[number, number, number, number]>>();

/** 一圈（[緯度, 經度]）裁到方框裡面（Sutherland–Hodgman，方框是凸的；凹的陸地裁出來可能沿著框邊多一段重疊的邊，塗色不影響） */
export function clipRingToBox(ring: Array<[number, number]>, s: number, w: number, n: number, e: number): Array<[number, number]> {
  type P = [number, number];
  const planes: Array<[(p: P) => boolean, (a: P, b: P) => P]> = [
    [(p) => p[0] >= s, (a, b) => [s, a[1] + ((s - a[0]) / (b[0] - a[0])) * (b[1] - a[1])]],
    [(p) => p[0] <= n, (a, b) => [n, a[1] + ((n - a[0]) / (b[0] - a[0])) * (b[1] - a[1])]],
    [(p) => p[1] >= w, (a, b) => [a[0] + ((w - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), w]],
    [(p) => p[1] <= e, (a, b) => [a[0] + ((e - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), e]],
  ];
  let pts: P[] = ring;
  for (const [inside, cut] of planes) {
    const out: P[] = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    pts = out;
    if (pts.length === 0) break;
  }
  return pts;
}

/** 一圈的面積正負（經度當 x、緯度當 y）：正的是逆時針 */
export function ringSign(r: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [y0, x0] = r[i];
    const [y1, x1] = r[(i + 1) % r.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.sign(a);
}

/** 方框 [南, 西, 北, 東] 裡的海：整格逆時針、陸地裁到框裡順時針挖掉（雷達照 nonzero 塗），[緯度, 經度] 的幾圈 */
export function seaRingsInBox(box: [number, number, number, number], land: Array<Array<[number, number]>>): Array<Array<[number, number]>> {
  const [s, w, n, e] = box;
  const rings: Array<Array<[number, number]>> = [
    [
      [s, w],
      [s, e],
      [n, e],
      [n, w],
    ],
  ];
  let boxes = ringBoxes.get(land);
  if (!boxes) {
    boxes = land.map((r) => {
      let [bs, bw, bn, be] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [lat, lng] of r) {
        bs = Math.min(bs, lat);
        bn = Math.max(bn, lat);
        bw = Math.min(bw, lng);
        be = Math.max(be, lng);
      }
      return [bs, bw, bn, be];
    });
    ringBoxes.set(land, boxes);
  }
  land.forEach((r, i) => {
    const b = boxes[i];
    if (b[2] < s || b[0] > n || b[3] < w || b[1] > e) return;
    const c = clipRingToBox(r, s, w, n, e);
    if (c.length < 3) return;
    rings.push(ringSign(c) > 0 ? c.reverse() : c);
  });
  return rings;
}

/**
 * 上一級圖磚的海（[緯度, 經度, …] 的幾塊，每塊外圈和挖空的圈）裁到方框裡：每一圈各自裁，方向不變（雷達照 nonzero 塗，挖空的照樣挖空）
 */
export function clipAreasToBox(areas: Array<{ rings: Float64Array[] }>, box: [number, number, number, number]): Array<Array<Array<[number, number]>>> {
  const [s, w, n, e] = box;
  const out: Array<Array<Array<[number, number]>>> = [];
  for (const a of areas) {
    const rings: Array<Array<[number, number]>> = [];
    for (const r of a.rings) {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i + 1 < r.length; i += 2) pts.push([r[i], r[i + 1]]);
      const c = clipRingToBox(pts, s, w, n, e);
      if (c.length >= 3) rings.push(c);
    }
    // 外圈整個在框外的，挖空的圈也不要
    if (rings.length > 0 && clipRingToBox(pointsOf(a.rings[0]), s, w, n, e).length >= 3) out.push(rings);
  }
  return out;
}
const pointsOf = (r: Float64Array): Array<[number, number]> => {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + 1 < r.length; i += 2) pts.push([r[i], r[i + 1]]);
  return pts;
};

/** 方框往外多一點（相鄰兩格的海接起來不會有一條細縫） */
export const padBox = (b: [number, number, number, number], f = 0.004): [number, number, number, number] => {
  const dy = (b[2] - b[0]) * f;
  const dx = (b[3] - b[1]) * f;
  return [b[0] - dy, b[1] - dx, b[2] + dy, b[3] + dx];
};
