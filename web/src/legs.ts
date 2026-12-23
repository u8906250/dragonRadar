/**
 * 規劃兩站之間搭車、走路多久和沿路的線（2026-12-23）：跟伺服器要（連續幾站一次問）、記在記憶體，寫成一行字、切出雷達上看得到的那一段。
 * 每一段可以手動選搭車或走路（記在到達的那一站 by）；沒選過的，走路 15 分鐘以內預設走路、其他搭車（2026-12-23 使用者說的）。不碰畫面；plan-sheet.ts 用
 */
import { formatKm, haversineKm, type LatLng } from './geo';
import { spanText } from './plans';
import { decodeLine, type LegBy, type LegReply, type NoLeg, simplifyLine, tooFar } from './road-leg';

export interface RoadPath {
  sec: number;
  km: number;
  off?: number;
  /** 由細到粗幾種簡化的線（用到才算），拉遠時畫粗的 */
  levels: LatLng[][];
}
/** wait 還在查；fail 查不到（連不上、查太多次） */
export type LegState = RoadPath | NoLeg | 'wait' | 'fail';
/** 規劃的一站（by 是從上一站怎麼來，null 是沒選過） */
export type LegStop = LatLng & { type: string; by: LegBy | null };
/** 沒選過怎麼去的：走路這麼久以內就走路 */
export const AUTO_WALK_SEC = 15 * 60;
/** 直線超過這麼遠，走路一定超過 15 分鐘（步行路線最快算 1 小時 5 公里） */
const AUTO_WALK_KM = 1.25;
/** 這一段怎麼去：手動選的優先；沒選過的照走路要多久（很近的還在查時先當走路，才不會先寫搭車又換掉） */
export function legBy(a: LegStop, b: LegStop, legs: Pick<Legs, 'get'>): LegBy {
  if (tooFar(a, b, 'walk')) return 'car';
  if (b.by) return b.by;
  if (haversineKm(a, b) > AUTO_WALK_KM) return 'car';
  const w = legs.get('walk', a, b);
  return w === 'wait' || (hasRoad(w) && w.sec <= AUTO_WALK_SEC) ? 'walk' : 'car';
}

const RETRY_MS = 60_000;
/** 直線這麼近的，沒選走路也先查走路多久（寫在旁邊讓人比） */
const WALK_SHOW_KM = 3;
const BOTH: LegBy[] = ['car', 'walk'];
const keyOf = (by: LegBy, a: LatLng, b: LatLng): string => `${by},${[a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(5)).join(',')}`;

export interface Legs {
  /** 目前畫面上每一天的站：還沒查過的去查，查到了叫 changed */
  want: (days: LegStop[][]) => void;
  get: (by: LegBy, a: LatLng, b: LatLng) => LegState;
}
export function createLegs(load: (pts: LatLng[], by: LegBy) => Promise<LegReply[] | null>, changed: () => void, delay = 300): Legs {
  const known = new Map<string, RoadPath | NoLeg>();
  const failed = new Map<string, number>();
  let days: LegStop[][] = [];
  let timer = 0;
  let running = false;
  const tried = (k: string): boolean => Date.now() - (failed.get(k) ?? -Infinity) < RETRY_MS;
  /** 這一天從第 i 站到下一站要不要去查 */
  const missing = (d: LegStop[], i: number, by: LegBy): boolean => {
    const [a, b] = [d[i], d[i + 1]];
    if (!a || !b || tooFar(a, b, by) || (by === 'walk' && b.by !== 'walk' && haversineKm(a, b) > WALK_SHOW_KM)) return false;
    const k = keyOf(by, a, b);
    return !known.has(k) && !tried(k);
  };
  /** 下一個要問的：同一天連續幾段沒查過的 */
  function next(): { pts: LegStop[]; by: LegBy } | null {
    for (const d of days)
      for (const by of BOTH) {
        const i = d.findIndex((_, k) => missing(d, k, by));
        if (i < 0) continue;
        let end = i + 1;
        while (missing(d, end, by)) end++;
        return { pts: d.slice(i, end + 1), by };
      }
    return null;
  }
  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      // 查的時候又加了一站、換了順序：接著查新的
      for (let q = next(); q; q = next()) {
        const { pts, by } = q;
        const r = await load(pts, by);
        pts.slice(1).forEach((b, i) => {
          const l = r?.[i];
          if (l) known.set(keyOf(by, pts[i], b), 'no' in l ? l : { sec: l.sec, km: l.km, off: l.off, levels: [decodeLine(l.path)] });
        });
        // 連不上：其他天也先不查，過一分鐘再試
        for (const d of r ? [pts] : days) d.forEach((_, i) => missing(d, i, by) && failed.set(keyOf(by, d[i], d[i + 1]), Date.now()));
        changed();
      }
    } finally {
      running = false;
    }
  }
  return {
    want: (d) => {
      days = d;
      clearTimeout(timer);
      if (next()) timer = setTimeout(() => void run(), delay) as unknown as number;
    },
    get: (by, a, b) => (tooFar(a, b, by) ? { no: 'far' } : (known.get(keyOf(by, a, b)) ?? (tried(keyOf(by, a, b)) ? 'fail' : 'wait'))),
  };
}

const hasRoad = (l: LegState): l is RoadPath => typeof l === 'object' && !('no' in l);

/** 路上幾分鐘：沒算塞車，超過 20 分的往上湊到 5 分 */
export function roundMin(sec: number): number {
  const m = Math.max(1, Math.ceil(sec / 60));
  return m > 20 ? Math.ceil(m / 5) * 5 : m;
}
/** 「17 分」「45 分」「1 小時 20 分」 */
export const minText = (sec: number): string => spanText(roundMin(sec));

/** 兩個機場離這麼遠就是搭飛機 */
const FLY_KM = 300;
export interface LegInfo {
  /** 可以選的（搭飛機、太遠走不到的不給選）：time 是「3 分」，還不知道是空字串 */
  picks: Array<{ by: LegBy; label: string; time: string; on: boolean }>;
  /** 選的那一種後面寫的：幾公里、查詢中、要搭船… */
  detail: string;
}
/** 兩個機場之間遠的、開車到不了的：搭飛機 */
const flies = (a: LegStop, b: LegStop, car: LegState): boolean => a.type === 'airport' && b.type === 'airport' && (haversineKm(a, b) >= FLY_KM || (typeof car === 'object' && 'no' in car));
/** 兩站之間：搭車、走路各多久，選了哪一種 */
export function legInfo(a: LegStop, b: LegStop, legs: Pick<Legs, 'get'>): LegInfo {
  const straight = haversineKm(a, b);
  const line = `直線 ${formatKm(straight)}`;
  const car = legs.get('car', a, b);
  if (flies(a, b, car)) return { picks: [], detail: `搭飛機・${line}` };
  if (tooFar(a, b)) return { picks: [], detail: line };
  const canWalk = !tooFar(a, b, 'walk');
  const by = legBy(a, b, legs);
  const walk = canWalk ? legs.get('walk', a, b) : null;
  const picks: LegInfo['picks'] = [{ by: 'car', label: '搭車', time: hasRoad(car) ? minText(car.sec) : '', on: by === 'car' }];
  if (walk) picks.push({ by: 'walk', label: '走路', time: hasRoad(walk) ? minText(walk.sec) : '', on: by === 'walk' });
  const l = by === 'walk' ? walk! : car;
  const detail =
    l === 'wait'
      ? '時間查詢中…'
      : l === 'fail'
        ? `${line}（時間暫時查不到）`
        : 'no' in l
          ? `${l.no === 'ferry' ? '中間要搭船・' : l.no === 'road' ? `沒有路可以${by === 'walk' ? '走' : '開車'}到・` : ''}${line}`
          : `${formatKm(l.km)}${l.off ? `，另外約 ${formatKm(l.off)} 沒有路` : ''}`;
  return { picks, detail };
}
/** 看規劃時寫的那一行：「搭車約 3 分・1.3 km（走路約 17 分）」 */
export function legText(x: LegInfo): string {
  const on = x.picks.find((p) => p.on);
  const other = x.picks.find((p) => !p.on && p.time);
  return [on && `${on.label}${on.time ? `約 ${on.time}` : ''}`, x.detail].filter(Boolean).join('・') + (other ? `（${other.label}約 ${other.time}）` : '');
}

/** 播放行程（plan-play.ts）、檢查時間（plan-clock.ts）：這一段怎麼走、沿路每一點、路上幾分鐘 */
export interface LegGo {
  look: 'car' | 'walk' | 'plane' | 'ship';
  label: string;
  /** 路上幾分鐘；不知道是 null */
  min: number | null;
  points: LatLng[];
  /** 「約 3 分・1.3 km」 */
  text: string;
  /** 還在查 */
  waiting: boolean;
}
export function legGo(a: LegStop, b: LegStop, legs: Pick<Legs, 'get'>): LegGo {
  const by = legBy(a, b, legs);
  const l = legs.get(by, a, b);
  const info = legInfo(a, b, legs);
  const on = info.picks.find((p) => p.on);
  const text = [on?.time && `約 ${on.time}`, info.detail].filter(Boolean).join('・');
  const straight = { min: null, points: [a, b], text, waiting: false };
  if (flies(a, b, legs.get('car', a, b))) return { ...straight, look: 'plane', label: '搭飛機', text: info.detail.replace('搭飛機・', '') };
  // 開車到不了那麼遠的（超過 800 公里）多半也是飛的，但不知道怎麼去，不寫
  if (tooFar(a, b)) return { ...straight, look: 'plane', label: '' };
  if (typeof l === 'object' && 'no' in l && l.no === 'ferry') return { ...straight, look: 'ship', label: '搭船', text: info.detail.replace('中間要搭船・', '') };
  const label = by === 'walk' ? '走路' : '搭車';
  if (!hasRoad(l) || l.levels[0].length < 2) return { ...straight, look: by, label, waiting: l === 'wait' };
  return { look: by, label, min: roundMin(l.sec), points: [a, ...l.levels[0], b], text, waiting: false };
}

/** 每一種簡化差多少公里（第一種是伺服器給的） */
const LEVEL_KM = [0, 0.02, 0.08, 0.32, 1.28];
/** 路線在畫面附近的那幾段（外圈 km 公里、正中間 at）：拉遠用簡化過的，畫面外的不畫（拖曳時每一格都要重算） */
export function pathInView(p: RoadPath, at: LatLng, km: number): LatLng[][] {
  let lv = 0;
  while (lv + 1 < LEVEL_KM.length && LEVEL_KM[lv + 1] <= km / 500) lv++;
  const pts = (p.levels[lv] ??= simplifyLine(p.levels[0], LEVEL_KM[lv]));
  // 全螢幕很長的畫面，角落離正中間大約外圈的 2.5 倍
  const dLat = (km * 3) / 111;
  const dLng = dLat / Math.max(0.1, Math.cos((at.lat * Math.PI) / 180));
  const out: LatLng[][] = [];
  let run: LatLng[] | null = null;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const near = Math.min(a.lat, b.lat) < at.lat + dLat && Math.max(a.lat, b.lat) > at.lat - dLat && Math.min(a.lng, b.lng) < at.lng + dLng && Math.max(a.lng, b.lng) > at.lng - dLng;
    if (!near) run = null;
    else if (run) run.push(b);
    else out.push((run = [a, b]));
  }
  return out;
}

export interface PlanLine {
  id: string;
  points: LatLng[];
  /** 沿著路：搭車是實線、走路是圓點；null 是直線（虛線） */
  road: LegBy | null;
}
/** 站離路線的頭尾這麼近就直接接上 */
const JOIN_KM = 0.03;
/** 兩站之間要畫的線：有路線就沿著路，站離路有一段的用虛線接；到不了、查不到的是一條直的虛線；還在查的先不畫（不然一打開會閃一下直線，2026-12-23 使用者說拿掉） */
export function legLines(id: string, a: LatLng, b: LatLng, l: LegState, by: LegBy, at: LatLng, km: number): PlanLine[] {
  if (l === 'wait') return [];
  const path = hasRoad(l) ? l.levels[0] : [];
  if (!hasRoad(l) || path.length < 2) return [{ id, points: [a, b], road: null }];
  const out: PlanLine[] = pathInView(l, at, km).map((points, i) => ({ id: `${id}-r${i}`, points, road: by }));
  const [head, tail] = [path[0], path[path.length - 1]];
  if (haversineKm(a, head) > JOIN_KM) out.push({ id: `${id}-a`, points: [a, head], road: null });
  if (haversineKm(tail, b) > JOIN_KM) out.push({ id: `${id}-b`, points: [tail, b], road: null });
  return out;
}
