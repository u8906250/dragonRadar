/**
 * 規劃兩站之間搭車多久、沿路的線（2026-12-23）：跟伺服器要（一次一天）、記在記憶體，寫成一行字、切出雷達上看得到的那一段。
 * 不碰畫面；plan-sheet.ts 用
 */
import { formatKm, haversineKm, type LatLng } from './geo';
import { decodeLine, type LegReply, type NoLeg, simplifyLine, tooFar } from './road-leg';

export interface RoadPath {
  sec: number;
  km: number;
  off?: number;
  /** 由細到粗幾種簡化的線（用到才算），拉遠時畫粗的 */
  levels: LatLng[][];
}
/** wait 還在查；fail 查不到（連不上、查太多次） */
export type LegState = RoadPath | NoLeg | 'wait' | 'fail';

const RETRY_MS = 60_000;
const keyOf = (a: LatLng, b: LatLng): string => [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(5)).join(',');

export interface Legs {
  /** 目前畫面上每一天的站：還沒查過的去查，查到了叫 changed */
  want: (days: LatLng[][]) => void;
  get: (a: LatLng, b: LatLng) => LegState;
}
export function createLegs(load: (pts: LatLng[]) => Promise<LegReply[] | null>, changed: () => void, delay = 300): Legs {
  const known = new Map<string, RoadPath | NoLeg>();
  const failed = new Map<string, number>();
  let days: LatLng[][] = [];
  let timer = 0;
  let running = false;
  const pairs = (d: LatLng[]): Array<[LatLng, LatLng]> => d.slice(1).map((b, i) => [d[i], b]);
  const missing = ([a, b]: [LatLng, LatLng]): boolean => !tooFar(a, b) && !known.has(keyOf(a, b)) && !(Date.now() - (failed.get(keyOf(a, b)) ?? -Infinity) < RETRY_MS);
  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      // 查的時候又加了一站、換了順序：接著查新的
      for (;;) {
        const day = days.find((d) => pairs(d).some(missing));
        if (!day) break;
        const list = pairs(day);
        const r = await load(day);
        list.forEach(([a, b], i) => {
          const l = r?.[i];
          if (l) known.set(keyOf(a, b), 'no' in l ? l : { sec: l.sec, km: l.km, off: l.off, levels: [decodeLine(l.path)] });
        });
        // 連不上：其他天也先不查，過一分鐘再試
        for (const p of r ? list : days.flatMap(pairs)) if (missing(p)) failed.set(keyOf(...p), Date.now());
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
      if (d.some((x) => pairs(x).some(missing))) timer = setTimeout(() => void run(), delay) as unknown as number;
    },
    get: (a, b) => (tooFar(a, b) ? { no: 'far' } : (known.get(keyOf(a, b)) ?? (failed.has(keyOf(a, b)) && !missing([a, b]) ? 'fail' : 'wait'))),
  };
}

/** 「17 分」「45 分」「1 小時 20 分」：路上沒算塞車，超過 20 分的往上湊到 5 分 */
export function minText(sec: number): string {
  const m = Math.max(1, Math.ceil(sec / 60));
  const t = m > 20 ? Math.ceil(m / 5) * 5 : m;
  if (t < 60) return `${t} 分`;
  return `${Math.floor(t / 60)} 小時${t % 60 ? ` ${t % 60} 分` : ''}`;
}

/** 走路的時間（直線的 1.3 倍、時速 4.5 公里）：15 分鐘走得到的才寫 */
function walkText(straight: number, road: number): string {
  const min = Math.max(1, Math.ceil((Math.min(road, straight * 1.3) / 4.5) * 60));
  return min <= 15 ? `（走路約 ${min} 分）` : '';
}
/** 兩個機場離這麼遠就是搭飛機 */
const FLY_KM = 300;

/** 兩站之間寫的那一行 */
export function legText(a: LatLng & { type: string }, b: LatLng & { type: string }, l: LegState): string {
  const straight = haversineKm(a, b);
  const line = `直線 ${formatKm(straight)}`;
  if (a.type === 'airport' && b.type === 'airport' && (straight >= FLY_KM || (typeof l === 'object' && 'no' in l))) return `搭飛機・${line}`;
  if (l === 'wait') return '搭車時間查詢中…';
  if (l === 'fail') return `${line}（搭車時間暫時查不到）`;
  if ('no' in l) return l.no === 'ferry' ? `中間要搭船・${line}` : l.no === 'road' ? `沒有路可以開車到・${line}` : line;
  return `搭車約 ${minText(l.sec)}${walkText(straight, l.km)}・${formatKm(l.km)}${l.off ? `，另外約 ${formatKm(l.off)} 沒有馬路` : ''}`;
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
  /** 沿著馬路（實線）；沒有是直線（虛線） */
  road: boolean;
}
/** 站離路線的頭尾這麼近就直接接上 */
const JOIN_KM = 0.03;
/** 兩站之間要畫的線：有路線就沿著馬路，站離馬路有一段的用虛線接；還沒查到、到不了的是一條直的虛線 */
export function legLines(id: string, a: LatLng, b: LatLng, l: LegState, at: LatLng, km: number): PlanLine[] {
  const path = typeof l === 'object' && !('no' in l) ? l.levels[0] : [];
  if (typeof l !== 'object' || 'no' in l || path.length < 2) return [{ id, points: [a, b], road: false }];
  const out: PlanLine[] = pathInView(l, at, km).map((points, i) => ({ id: `${id}-r${i}`, points, road: true }));
  const [head, tail] = [path[0], path[path.length - 1]];
  if (haversineKm(a, head) > JOIN_KM) out.push({ id: `${id}-a`, points: [a, head], road: false });
  if (haversineKm(tail, b) > JOIN_KM) out.push({ id: `${id}-b`, points: [tail, b], road: false });
  return out;
}
