/**
 * 規劃一天裡每兩站之間搭車（或走路）多久、走哪條路（2026-12-23 使用者說加第二站時評估從上一站搭車到這一站的時間、把路線畫出來）：
 * OSRM（照 OpenStreetMap 的路算最快的路線，沒有算塞車）。先問 FOSSGIS 架的，連不上再問 OSRM 的示範主機；兩個都是免費的公用服務，一秒最多一次。
 * 一天的站一次問完；每一段分開記住（geo_search，7 天，不記是誰查的），排序換了、別人打開同一個規劃不用再問。
 * 只送位置，不送名稱、規劃的內容、IP
 */
import { decodeLine, encodeLine, type LegBy, type LegReply, simplifyLine, tooFar } from '../../web/src/road-leg';
import type { Env } from './env';
import { ReportError } from './reports';

interface LatLng {
  lat: number;
  lng: number;
}

/** 示範主機只有開車的（問走路也回開車的），走路沒有備援 */
const HOSTS: Record<LegBy, string[]> = {
  car: ['https://routing.openstreetmap.de/routed-car', 'https://router.project-osrm.org'],
  walk: ['https://routing.openstreetmap.de/routed-foot'],
};
/** 一天最多幾站（plans.ts 的 PLAN_DAY_STOPS） */
export const LEG_POINTS_MAX = 10;
/** 快取鍵的版本：算法、存的格式改了就加一 */
const KEY: Record<LegBy, string> = { car: 'leg1', walk: 'leg1w' };
const TTL_SEC = 7 * 86400;
/** 真的去問的次數：每個 IP 每小時、全部每分鐘 */
export const LEGS_PER_IP_HOUR = 120;
export const LEGS_PER_MIN = 40;
/** 上下車的地方離馬路這麼遠：超過 OFF_NONE_KM 就是到不了（綠島會被接到臺東的路上），1 公里以上另外說 */
const OFF_NONE_KM = 10;
const OFF_SAY_KM = 1;
/** 一段最多留幾個點 */
const PATH_MAX = 1500;
const MIN_INTERVAL_MS = 1100;
let lastAt = 0;

const r5 = (n: number): number => Math.round(n * 1e5) / 1e5;
const keyOf = (by: LegBy, a: LatLng, b: LatLng): string => `${KEY[by]}|${a.lat},${a.lng}|${b.lat},${b.lng}`;

export function readPoints(raw: unknown): LatLng[] {
  const list = (raw as { points?: unknown } | null)?.points;
  if (!Array.isArray(list) || list.length < 2 || list.length > LEG_POINTS_MAX) throw new ReportError(400, `一次查 2～${LEG_POINTS_MAX} 站`);
  return list.map((p) => {
    const [lat, lng] = Array.isArray(p) ? (p as unknown[]) : [];
    if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 85) || !(Math.abs(lng) <= 180)) throw new ReportError(400, '位置不對');
    return { lat: r5(lat), lng: r5(lng) };
  });
}

interface OsrmReply {
  code?: string;
  routes?: Array<{ legs: Array<{ duration: number; distance: number; steps: Array<{ mode: string; geometry: string }> }> }>;
  waypoints?: Array<{ distance: number }>;
}

/** OSRM 的回答 → 每一段；路線簡化到看不出差別（近的 4 公尺，700 公里的 100 公尺） */
export function readLegs(j: OsrmReply): LegReply[] {
  const at = j.waypoints ?? [];
  return (j.routes?.[0]?.legs ?? []).map((l, i): LegReply => {
    const off = Math.max(at[i]?.distance ?? 0, at[i + 1]?.distance ?? 0) / 1000;
    if (off > OFF_NONE_KM) return { no: 'road' };
    // 船的時間是照很慢的速度猜的（高雄到馬公 26 小時），不能用
    if (l.steps.some((s) => s.mode === 'ferry')) return { no: 'ferry' };
    const km = l.distance / 1000;
    const all = l.steps.flatMap((s) => decodeLine(s.geometry));
    let tol = Math.min(0.1, Math.max(0.004, km * 0.00015));
    let pts = simplifyLine(all, tol);
    while (pts.length > PATH_MAX) pts = simplifyLine(pts, (tol *= 2));
    return { sec: Math.round(l.duration), km: Math.round(km * 100) / 100, ...(off >= OFF_SAY_KM ? { off: Math.round(off * 10) / 10 } : {}), path: encodeLine(pts) };
  });
}

/** 問一次；沒有路是 null，兩個都連不上就丟錯誤 */
async function ask(by: LegBy, pts: LatLng[]): Promise<LegReply[] | null> {
  const q = `/route/v1/driving/${pts.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=false&steps=true&geometries=polyline&continue_straight=false&generate_hints=false`;
  let last = '';
  for (const host of HOSTS[by]) {
    const wait = lastAt + MIN_INTERVAL_MS - Date.now();
    lastAt = Math.max(Date.now(), lastAt + MIN_INTERVAL_MS);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(host + q, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'route-time/1.0', accept: 'application/json' } });
      // 沒有路、附近沒有馬路是 400，內容寫 NoRoute、NoSegment
      const j = (await res.json()) as OsrmReply;
      if (j.code === 'NoRoute' || j.code === 'NoSegment') return null;
      const legs = j.code === 'Ok' ? readLegs(j) : [];
      if (legs.length === pts.length - 1) return legs;
      last = `${res.status} ${j.code ?? ''}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    console.warn('route-time', new URL(host).hostname, last);
  }
  throw new ReportError(503, '時間暫時查不到');
}

async function count(env: Env, ip: string, now: number): Promise<void> {
  const hour = Math.floor(now / 3600);
  const minute = Math.floor(now / 60);
  const bump = (k: string, until: number) =>
    env.DB.prepare('INSERT INTO geo_search_counts (k, n, until) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(k, until);
  const [mine, all] = await env.DB.batch<{ n: number }>([bump(`leg:${ip}:${hour}`, (hour + 2) * 3600), bump(`legs:${minute}`, (minute + 2) * 60)]);
  if ((mine.results[0]?.n ?? 0) > LEGS_PER_IP_HOUR || (all.results[0]?.n ?? 0) > LEGS_PER_MIN) throw new ReportError(429, '查太多次了，等一下再查');
}

/** 照順序的幾站 → 每兩站之間一段（by: 'walk' 是走路）；ip 是 IP 的加鹽雜湊，只用來算次數 */
export async function routeLegs(env: Env, body: unknown, ip: string, now: number): Promise<LegReply[]> {
  const pts = readPoints(body);
  const by: LegBy = (body as { by?: unknown }).by === 'walk' ? 'walk' : 'car';
  const keys = pts.slice(1).map((b, i) => keyOf(by, pts[i], b));
  const found = new Map<string, LegReply>();
  const rows = await env.DB.prepare(`SELECT query, results FROM geo_search WHERE resolved_at > ? AND query IN (${keys.map(() => '?').join(',')})`)
    .bind(now - TTL_SEC, ...keys)
    .all<{ query: string; results: string }>();
  for (const r of rows.results) found.set(r.query, JSON.parse(r.results) as LegReply);

  const fresh = new Map<string, LegReply>();
  const missing = (i: number): boolean => i < keys.length && !found.has(keys[i]) && !fresh.has(keys[i]) && !tooFar(pts[i], pts[i + 1], by);
  try {
    for (let i = 0; i < keys.length; i++) {
      if (!missing(i)) continue;
      // 連續幾段沒查過的一次問完
      let end = i + 1;
      while (missing(end)) end++;
      await count(env, ip, now);
      const legs = await ask(by, pts.slice(i, end + 1));
      if (legs) legs.forEach((l, k) => fresh.set(keys[i + k], l));
      else if (end === i + 1) fresh.set(keys[i], { no: 'road' });
      else {
        // 其中一段到不了，整條都沒有答案：一段一段問
        for (let k = i; k < end; k++) {
          if (!missing(k)) continue;
          await count(env, ip, now);
          fresh.set(keys[k], (await ask(by, [pts[k], pts[k + 1]]))?.[0] ?? { no: 'road' });
        }
      }
      i = end - 1;
    }
  } finally {
    // 問到一半連不上：已經問到的也記住
    if (fresh.size > 0) {
      await env.DB.batch(
        [...fresh].map(([k, l]) =>
          env.DB.prepare('INSERT INTO geo_search (query, results, resolved_at) VALUES (?, ?, ?) ON CONFLICT(query) DO UPDATE SET results = excluded.results, resolved_at = excluded.resolved_at').bind(k, JSON.stringify(l), now),
        ),
      );
    }
  }
  return keys.map((k) => found.get(k) ?? fresh.get(k) ?? { no: 'far' });
}
