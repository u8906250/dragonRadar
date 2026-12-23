/**
 * 規劃兩站之間的搭車、走路路線（2026-12-23 使用者說加第二站時估從上一站搭車到這一站的時間、把路線畫出來不要直接兩點連起來）：
 * 網頁和伺服器（worker/src/route-time.ts）共用的型別、線的壓縮和簡化。不碰畫面、DOM，worker 直接 import
 */
import { haversineKm, type LatLng } from './geo';

/** 找得到路的：搭車或走路幾秒、幾公里、沿路的線（encodeLine）；off 是上車或下車的地方離馬路幾公里（1 公里以上才有） */
export interface RoadLeg {
  sec: number;
  km: number;
  off?: number;
  path: string;
}
/** 不算開車時間的：far 太遠、ferry 中間要搭船、road 沒有路到得了 */
export interface NoLeg {
  no: 'far' | 'ferry' | 'road';
}
export type LegReply = RoadLeg | NoLeg;

/** 怎麼去下一站（2026-12-23 使用者說可手動選搭車或走路） */
export type LegBy = 'car' | 'walk';
/** 直線超過這麼遠就不查（不會開車、走路去，查起來也很大） */
export const FAR_KM: Record<LegBy, number> = { car: 800, walk: 40 };

/** [緯度, 經度] 的線 → Google polyline（小數 5 位，約 1 公尺） */
export function encodeLine(pts: LatLng[]): string {
  let out = '';
  let [pLat, pLng] = [0, 0];
  const put = (n: number): void => {
    let v = n < 0 ? ~(n << 1) : n << 1;
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };
  for (const p of pts) {
    const [lat, lng] = [Math.round(p.lat * 1e5), Math.round(p.lng * 1e5)];
    put(lat - pLat);
    put(lng - pLng);
    [pLat, pLng] = [lat, lng];
  }
  return out;
}

export function decodeLine(s: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0;
  let [lat, lng] = [0, 0];
  const take = (): number => {
    let [shift, v, b] = [0, 0, 0];
    do {
      b = s.charCodeAt(i++) - 63;
      v |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < s.length) {
    lat += take();
    lng += take();
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

/**
 * 簡化（Douglas-Peucker）：離線段不到 tolKm 的點拿掉。跟 geo.ts 的 simplifyLatLng 不同的是算到「線段」的距離：
 * 開過頭再迴轉回來的那一段（泰國的大馬路很多）跟線同方向，照無限長的線算會被整段拿掉
 */
export function simplifyLine(pts: LatLng[], tolKm: number): LatLng[] {
  const n = pts.length;
  if (n < 3) return pts;
  const kx = 111.32 * Math.cos((pts[0].lat * Math.PI) / 180);
  const xs = pts.map((p) => p.lng * kx);
  const ys = pts.map((p) => p.lat * 110.57);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const [dx, dy] = [xs[b] - xs[a], ys[b] - ys[a]];
    const len2 = dx * dx + dy * dy;
    let far = -1;
    let best = tolKm;
    for (let i = a + 1; i < b; i++) {
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2)) : 0;
      const d = Math.hypot(xs[i] - xs[a] - t * dx, ys[i] - ys[a] - t * dy);
      if (d > best) [best, far] = [d, i];
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

export const tooFar = (a: LatLng, b: LatLng, by: LegBy = 'car'): boolean => haversineKm(a, b) > FAR_KM[by];
