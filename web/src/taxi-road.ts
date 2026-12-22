/**
 * 地球的 3D 叫車（2026-12-22 使用者說「在馬路邊可以叫車1順幣 叫完後一台外型像robotaxi(金色那台) 遠處開過來 進去後可以開這台車直到下車為止」）：
 * 車子從哪裡開過來、停哪裡、你開的時候怎麼走（純函式，不用 three.js；車子的樣子在 taxi3d.ts）。
 * 使用者選的：只有地球的 3D、只能開在馬路上（開到人行道、房子邊會被擋住停下來）、從車子後上方看、下車後車子自己開走。
 * 馬路是 OpenStreetMap 的線和寬度（earth3d/xinyi.json 的 r）；座標是公尺 [東, 北]，方向 h 跟 3D 的 yaw 一樣：往前是 [sin h, cos h]
 */
import { Grid, type Pt } from './woof-land';

/** 一條馬路：種類（p 幹道、s、t、m 巷弄、v 停車場和社區裡的通道）、寬、雙向嗎、線（單行道照線的方向） */
export interface TaxiRoad {
  cls: string;
  w: number;
  two: boolean;
  pts: Pt[];
}
export interface Pose {
  at: Pt;
  /** 面向（弧度，北是 0、東是 π/2） */
  h: number;
}
/** 車子開的路：每 STEP_M 公尺一個點 */
export interface TaxiPath {
  pts: Pt[];
  /** 全長（公尺） */
  len: number;
}

/** 車長、寬、前後輪距（公尺） */
export const CAR_L = 4.3;
export const CAR_W = 1.9;
export const WHEEL_BASE = 2.75;
/** 離馬路邊幾公尺內叫得到 */
export const HAIL_M = 6;
/** 從多遠開過來、開多遠才不見（公尺，沿著馬路） */
const COME_M: [number, number] = [130, 260];
const GO_M: [number, number] = [160, 320];
const STEP_M = 1;
/** 靠邊停：車子中間離馬路邊多遠 */
const CURB_M = CAR_W / 2 + 0.35;
/** 停車的地方離路口中間至少多遠；為了這個最多往回退多遠（公尺） */
const JUNCTION_M = 11;
const STOP_BACK = 24;
/** 車子可以超出畫的馬路邊一點（公尺） */
const LOOSE_M = 0.35;

const fwd = (h: number): Pt => [Math.sin(h), Math.cos(h)];
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wrap = (a: number): number => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;

interface Seg {
  a: Pt;
  b: Pt;
  /** 半寬 */
  hw: number;
  two: boolean;
  cls: string;
  /** 兩端的路口編號 */
  na: number;
  nb: number;
}
interface Edge {
  to: number;
  hw: number;
  two: boolean;
  len: number;
  h: number;
}
interface Near {
  seg: Seg;
  /** 線上最近的一點 */
  q: Pt;
  /** 離線多遠、離馬路邊多遠（在馬路上是負的） */
  d: number;
  edge: number;
}

export class TaxiRoads {
  private readonly segs: Seg[] = [];
  private readonly grid = new Grid<Seg>(25);
  private readonly nodes: Pt[] = [];
  private readonly junctions = new Grid<Pt>(25);
  private readonly out: Edge[][] = [];
  private readonly into: Edge[][] = [];
  constructor(roads: ReadonlyArray<TaxiRoad>) {
    const ids = new Map<string, number>();
    const id = (p: Pt): number => {
      const k = `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
      let n = ids.get(k);
      if (n === undefined) {
        ids.set(k, (n = this.nodes.length));
        this.nodes.push(p);
        this.out.push([]);
        this.into.push([]);
      }
      return n;
    };
    const link = (a: number, b: number, hw: number, two: boolean): void => {
      const [p, q] = [this.nodes[a], this.nodes[b]];
      const [len, h] = [dist(p, q), Math.atan2(q[0] - p[0], q[1] - p[1])];
      this.out[a].push({ to: b, hw, two, len, h });
      this.into[b].push({ to: a, hw, two, len, h });
    };
    for (const r of roads)
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const [a, b] = [r.pts[i], r.pts[i + 1]];
        if (dist(a, b) < 0.05) continue;
        const s: Seg = { a, b, hw: r.w / 2, two: r.two, cls: r.cls, na: id(a), nb: id(b) };
        this.segs.push(s);
        const m = s.hw + HAIL_M + 1;
        this.grid.add([Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m], s);
        link(s.na, s.nb, s.hw, s.two);
        if (s.two) link(s.nb, s.na, s.hw, true);
      }
    // 路口：接了三條以上的馬路
    this.nodes.forEach((p, n) => {
      if (new Set([...this.out[n], ...this.into[n]].map((e) => e.to)).size >= 3) this.junctions.add([p[0] - JUNCTION_M, p[1] - JUNCTION_M, p[0] + JUNCTION_M, p[1] + JUNCTION_M], p);
    });
  }

  private nearOn(s: Seg, p: Pt): Near {
    const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / (dx * dx + dy * dy)));
    const q: Pt = [s.a[0] + dx * t, s.a[1] + dy * t];
    const d = dist(p, q);
    return { seg: s, q, d, edge: d - s.hw };
  }
  /** p 離最近的馬路邊多遠（在馬路上是 0；附近沒有是 Infinity） */
  off(p: Pt): number {
    let m = Infinity;
    for (const s of this.grid.at(p)) {
      m = Math.min(m, this.nearOn(s, p).edge);
      if (m <= 0) return 0;
    }
    return m;
  }
  /** 這裡是路口：離接了三條以上馬路的點很近，或同時在另一條交叉的馬路上（車頭、車尾也算） */
  private crossing(q: Pose): boolean {
    if (this.junctions.at(q.at).some((n) => dist(n, q.at) < JUNCTION_M)) return true;
    const f = fwd(q.h);
    return [-CAR_L / 2, 0, CAR_L / 2 + 2].some((d) => {
      const p: Pt = [q.at[0] + f[0] * d, q.at[1] + f[1] * d];
      return this.grid.at(p).some((s) => s.cls !== 'v' && Math.abs(Math.sin(Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]) - q.h)) > 0.4 && this.nearOn(s, p).edge < 0);
    });
  }
  /** 最近的、叫得到車的馬路（停車場、社區裡的通道不算）；太遠是 null */
  private curb(p: Pt): Near | null {
    let best: Near | null = null;
    for (const s of this.grid.at(p)) {
      if (s.cls === 'v') continue;
      const n = this.nearOn(s, p);
      if (n.edge <= HAIL_M && (!best || n.edge < best.edge)) best = n;
    }
    return best;
  }
  /** 站在這裡叫得到車嗎 */
  canHail(p: Pt): boolean {
    return !!this.curb(p);
  }

  /**
   * 從 start（路口）沿著馬路找一條長度在 span 裡的路，盡量直走、走大條的（back：倒著找，回傳的路是開到 start 的）。
   * 走不到那麼遠的回傳最遠的一條。h0 是在 start 的行進方向
   */
  private roam(start: number, h0: number, span: [number, number], back: boolean, ban: number): Array<{ n: number; hw: number; two: boolean }> {
    interface St {
      n: number;
      h: number;
      len: number;
      cost: number;
      prev: St | null;
      hw: number;
      two: boolean;
    }
    const done = new Set<number>();
    const open: St[] = [{ n: start, h: h0, len: 0, cost: 0, prev: null, hw: 0, two: true }];
    let far: St = open[0];
    let hit: St | null = null;
    while (open.length && !hit) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (open[i].cost < open[k].cost) k = i;
      const [c] = open.splice(k, 1);
      if (done.has(c.n)) continue;
      done.add(c.n);
      if (c.len > far.len) far = c;
      if (c.len >= span[0]) {
        hit = c;
        break;
      }
      for (const e of back ? this.into[c.n] : this.out[c.n]) {
        if (done.has(e.to) || e.to === ban) continue;
        const bend = Math.abs(wrap(e.h - c.h));
        // 不迴轉
        if (bend > 2.4 || c.len + e.len > span[1] + 200) continue;
        open.push({ n: e.to, h: e.h, len: c.len + e.len, cost: c.cost + e.len * (e.hw < 2.5 ? 2 : 1) + bend * 60, prev: c, hw: e.hw, two: e.two });
      }
    }
    const list: Array<{ n: number; hw: number; two: boolean }> = [];
    for (let s: St | null = hit ?? far; s; s = s.prev) list.push({ n: s.n, hw: s.hw, two: s.two });
    // prev 一路接回 start：倒著找的剛好是「遠 → start」，往前找的要反過來
    return back ? list : list.reverse();
  }

  /** 靠右開：雙向的馬路在右半邊的中間，單行道在中間 */
  private lane(hw: number, two: boolean): number {
    return two ? Math.min(Math.max(hw / 2, 0), hw - Math.min(hw, CURB_M)) : 0;
  }

  /**
   * 在 p 叫車：車子從一兩百公尺外沿著馬路開過來，靠你這一邊停下來（雙向的馬路從你那一側的車道來；單行道照方向）。
   * 叫不到（附近沒有馬路、開過來的路太短）回傳 null
   */
  hail(p: Pt, free: (q: Pose) => boolean = () => true): TaxiPath | null {
    const c = this.curb(p);
    if (!c) return null;
    const s = c.seg;
    const h = Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const right = fwd(h + Math.PI / 2);
    const side = (p[0] - c.q[0]) * right[0] + (p[1] - c.q[1]) * right[1];
    const tries: Array<{ from: number; ban: number; h: number; side: 1 | -1 }> = [];
    if (s.two) {
      const a = { from: s.na, ban: s.nb, h, side: 1 as const };
      const b = { from: s.nb, ban: s.na, h: h + Math.PI, side: 1 as const };
      tries.push(...(side >= 0 ? [a, b] : [b, a]));
    } else tries.push({ from: s.na, ban: s.nb, h, side: side >= 0 ? 1 : -1 });
    let best: TaxiPath | null = null;
    for (const t of tries) {
      const way = this.roam(t.from, t.h, COME_M, true, t.ban);
      const r = fwd(t.h + Math.PI / 2);
      const lane = this.lane(s.hw, s.two);
      const pts = this.lay(way, { h: t.h, hw: s.hw, two: s.two });
      pts.push([c.q[0] + r[0] * lane, c.q[1] + r[1] * lane]);
      const path = smooth(pts);
      // 不停在路口中間、斜斜的一小段：前面一點、馬路直的地方就停（最多退 STOP_BACK 公尺，走幾步過去上車）
      const back = (clear: boolean): number => {
        for (let k = 0; k <= STOP_BACK && path.len - k > 30; k++) {
          const q = poseOn(path, path.len - k);
          if (Math.abs(wrap(q.h - poseOn(path, path.len - k - 9).h)) < 0.1 && (!clear || !this.crossing(q))) return k;
        }
        return -1;
      };
      const cut = Math.max(0, back(true) >= 0 ? back(true) : back(false));
      if (cut) {
        path.pts = path.pts.slice(0, Math.floor((path.len - cut) / STEP_M) + 1);
        path.len = (path.pts.length - 1) * STEP_M;
      }
      // 最後 22 公尺慢慢靠邊（往旁邊挪，車頭一直順著馬路）：從車道往那一邊量到馬路邊
      const e = poseOn(path, path.len);
      const r1 = fwd(e.h + Math.PI / 2);
      let over = 0;
      while (over < s.hw * 2 && this.off([e.at[0] + r1[0] * (over + 0.2 + CURB_M) * t.side, e.at[1] + r1[1] * (over + 0.2 + CURB_M) * t.side]) === 0) over += 0.2;
      const side = path.pts.map((_, i) => fwd(poseOn(path, i * STEP_M).h + Math.PI / 2));
      path.pts = path.pts.map((q, i) => {
        const k = Math.max(0, Math.min(1, 1 - (path.len - 3 - i * STEP_M) / 19));
        const m = over * t.side * k * k * (3 - 2 * k);
        const n = i * STEP_M > path.len - 6 ? r1 : side[i];
        return [q[0] + n[0] * m, q[1] + n[1] * m];
      });
      const end = poseOn(path, path.len);
      if (!free(end)) continue;
      if (path.len >= COME_M[0] * 0.75) return path;
      if (!best || path.len > best.len) best = path;
    }
    return best && best.len >= 40 ? best : null;
  }

  /** 從現在這裡開走：沿著馬路往前開一段（找不到馬路就往前直直開一小段） */
  leave(q: Pose): TaxiPath {
    let best: { n: Near; h: number; cost: number } | null = null;
    for (const s of this.grid.at(q.at)) {
      const n = this.nearOn(s, q.at);
      if (n.edge > 3) continue;
      const h = Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      for (const hh of s.two ? [h, h + Math.PI] : [h]) {
        const cost = Math.max(0, n.edge) * 4 + Math.abs(wrap(hh - q.h)) * 6 + n.d * 0.2;
        if (!best || cost < best.cost) best = { n, h: hh, cost };
      }
    }
    const f = fwd(q.h);
    if (!best) return smooth([q.at, [q.at[0] + f[0] * 25, q.at[1] + f[1] * 25]]);
    const s = best.n.seg;
    const ahead = Math.abs(wrap(best.h - Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]))) < 1;
    const [to, ban] = ahead ? [s.nb, s.na] : [s.na, s.nb];
    const way = this.roam(to, best.h, GO_M, false, ban);
    const rest = this.lay(way, { h: best.h, hw: s.hw, two: s.two }, true);
    // 太近的點先跳過，才不會在原地扭一下
    while (rest.length > 1 && (dist(rest[0], q.at) < 8 || (rest[0][0] - q.at[0]) * f[0] + (rest[0][1] - q.at[1]) * f[1] < 0)) rest.shift();
    return smooth([q.at, [q.at[0] + f[0] * 4, q.at[1] + f[1] * 4], ...rest]);
  }

  /** 路口一個接一個 → 靠右的線；last：最後（開過來）或最前面（開走）那一段馬路 */
  private lay(way: Array<{ n: number; hw: number; two: boolean }>, last: { h: number; hw: number; two: boolean }, going = false): Pt[] {
    const P = way.map((w) => this.nodes[w.n]);
    const out: Pt[] = [];
    for (let i = 0; i < P.length; i++) {
      // 這個路口前後的方向：取中間
      const hin = i > 0 ? Math.atan2(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) : going ? last.h : null;
      const hout = i + 1 < P.length ? Math.atan2(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) : going ? null : last.h;
      const a = hin ?? hout ?? last.h;
      const b = hout ?? hin ?? last.h;
      const h = a + wrap(b - a) / 2;
      // 倒著找的（開過來）：way[i] 記的是「它往 start 那一段」的寬；往前找的記的是「開進它那一段」的寬
      const seg = way[i].hw ? way[i] : last;
      const off = this.lane(seg.hw, seg.two);
      const r = fwd(h + Math.PI / 2);
      out.push([P[i][0] + r[0] * off, P[i][1] + r[1] * off]);
    }
    return out;
  }
}

/** 折線 → 每 STEP_M 公尺一個點，轉角磨圓（頭尾不動） */
function smooth(raw: Pt[]): TaxiPath {
  const line = raw.filter((p, i) => i === 0 || dist(p, raw[i - 1]) > 0.3);
  if (line.length < 2) return { pts: [raw[0], raw[raw.length - 1]], len: dist(raw[0], raw[raw.length - 1]) };
  const even = (l: Pt[]): Pt[] => {
    const out: Pt[] = [l[0]];
    let left = STEP_M;
    for (let i = 0; i + 1 < l.length; i++) {
      const d = dist(l[i], l[i + 1]);
      let t = left;
      for (; t < d; t += STEP_M) out.push([l[i][0] + ((l[i + 1][0] - l[i][0]) * t) / d, l[i][1] + ((l[i + 1][1] - l[i][1]) * t) / d]);
      left = t - d;
    }
    if (dist(out[out.length - 1], l[l.length - 1]) > 0.05) out.push(l[l.length - 1]);
    return out;
  };
  let pts = even(line);
  for (let k = 0; k < 24; k++) pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : [(pts[i - 1][0] + p[0] * 2 + pts[i + 1][0]) / 4, (pts[i - 1][1] + p[1] * 2 + pts[i + 1][1]) / 4]));
  pts = even(pts);
  let len = 0;
  for (let i = 0; i + 1 < pts.length; i++) len += dist(pts[i], pts[i + 1]);
  return { pts, len };
}

/** 路上走了 s 公尺的位置和面向（面向看前後各 1.4 公尺，像前後輪都在線上） */
export function poseOn(path: TaxiPath, s: number): Pose {
  const on = (d: number): Pt => {
    const { pts } = path;
    const i = Math.max(0, Math.min(pts.length - 2, Math.floor(d / STEP_M)));
    // 最後一段比 STEP_M 短
    const t = Math.max(0, Math.min(1, (d - i * STEP_M) / (i === pts.length - 2 ? Math.max(0.01, path.len - i * STEP_M) : STEP_M)));
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
  };
  const [a, b] = [on(Math.max(0, s - WHEEL_BASE / 2)), on(Math.min(path.len, s + WHEEL_BASE / 2))];
  return { at: on(Math.max(0, Math.min(path.len, s))), h: Math.atan2(b[0] - a[0], b[1] - a[1]) };
}

/** 自己開（開過來、開走）：這一格開多快。轉彎慢一點；stop：最後要停下來 */
export function autoSpeed(path: TaxiPath, s: number, v: number, dt: number, stop: boolean): number {
  const MAX = 13;
  let want = stop ? Math.sqrt(2 * 2.6 * Math.max(0, path.len - s)) : MAX;
  for (const d of [3, 8, 14]) {
    if (s + d > path.len) break;
    const bend = Math.abs(wrap(poseOn(path, s + d).h - poseOn(path, s + d - 3).h)) / 3;
    if (bend > 0.01) want = Math.min(want, Math.sqrt(2.6 / bend) + d * 0.3);
  }
  want = Math.min(want, MAX);
  return want < v ? Math.max(want, v - 7 * dt) : Math.min(want, v + 3.2 * dt);
}

// ---- 你開的時候
export interface Drive extends Pose {
  /** 速度（公尺／秒，倒車是負的） */
  v: number;
  /** 前輪轉的角度（弧度，往右是正的） */
  steer: number;
}
/** 最快：平常 50 公里、快一點（Shift、搖桿推到底）70 公里；倒車 */
export const DRIVE_MAX = 14;
export const DRIVE_FAST = 19.5;
const REVERSE_MAX = 4;

/** 車子的四個角和兩邊中間 */
export function corners(q: Pose, grow = 0): Pt[] {
  const [f, r] = [fwd(q.h), fwd(q.h + Math.PI / 2)];
  const [l, w] = [CAR_L / 2 - 0.25 + grow, CAR_W / 2 - 0.1 + grow];
  return ([[l, w], [l, -w], [-l, w], [-l, -w], [0, w], [0, -w]] as Pt[]).map(([a, b]) => [q.at[0] + f[0] * a + r[0] * b, q.at[1] + f[1] * a + r[1] * b]);
}
/** 這個位置多不行：超出馬路幾公尺（加總），撞到房子、出了範圍再加 100 */
export function badness(q: Pose, off: (p: Pt) => number, solid: (p: Pt) => boolean): number {
  let n = 0;
  for (const c of corners(q)) {
    n += Math.min(50, Math.max(0, off(c) - LOOSE_M));
    if (solid(c)) n += 100;
  }
  return n;
}
/**
 * 開車的這一格：gas 往前 1、往後 -1（往前開的時候往後是煞車），turn 往右 1；fast 快一點。
 * 開到馬路邊擋住：斜斜靠上去會沿著邊滑（方向轉一點），正面撞上去停下來。hit 是這一格被擋住了
 */
export function driveStep(d: Drive, gas: number, turn: number, dt: number, fast: boolean, off: (p: Pt) => number, solid: (p: Pt) => boolean): Drive & { hit: boolean } {
  const max = fast ? DRIVE_FAST : DRIVE_MAX;
  let v = d.v;
  if (gas > 0.05) v += (v < 0 ? 9 : 5.5 * gas * Math.max(0.25, 1 - Math.max(0, v) / (max * 1.15))) * dt;
  else if (gas < -0.05) v += (v > 0.2 ? -10 : -3.5) * -gas * dt;
  else v -= Math.sign(v) * Math.min(Math.abs(v), 2.2 * dt);
  if (v > max) v = Math.max(max, v - 5 * dt);
  v = Math.max(-REVERSE_MAX, v);
  // 越快方向盤打得越少（側向加速度有上限，不會甩來甩去）
  const lim = Math.min(0.62, Math.atan((WHEEL_BASE * 5.5) / Math.max(1, v * v)));
  const want = Math.max(-1, Math.min(1, turn)) * lim;
  const steer = d.steer + Math.max(-2.6 * dt, Math.min(2.6 * dt, want - d.steer));
  if (Math.abs(v) < 0.02 && Math.abs(gas) <= 0.05) return { ...d, v: 0, steer, hit: false };
  // 後輪軸在車子中間往後半個輪距：照後輪軸轉
  const go = (h1: number, k: number): Pose => {
    const back: Pt = [d.at[0] - (fwd(d.h)[0] * WHEEL_BASE) / 2, d.at[1] - (fwd(d.h)[1] * WHEEL_BASE) / 2];
    const f = fwd(d.h + wrap(h1 - d.h) / 2);
    const b2: Pt = [back[0] + f[0] * v * k * dt, back[1] + f[1] * v * k * dt];
    return { at: [b2[0] + (fwd(h1)[0] * WHEEL_BASE) / 2, b2[1] + (fwd(h1)[1] * WHEEL_BASE) / 2], h: h1 };
  };
  const h1 = d.h + ((v * dt) / WHEEL_BASE) * Math.tan(steer);
  const bad0 = badness(d, off, solid);
  const fits = (q: Pose): boolean => {
    const b = badness(q, off, solid);
    return b <= 0 || b < bad0 - 1e-4;
  };
  const next = go(h1, 1);
  if (fits(next)) return { ...next, v, steer, hit: false };
  // 沿著邊滑：方向往路的方向轉一點就過得去的話，慢一點照那個方向走
  const turnMax = Math.min(0.09, (Math.abs(v) * dt) / 1.6 + 0.004);
  for (const k of [0.25, 0.5, 1])
    for (const sgn of steer >= 0 ? [-1, 1] : [1, -1]) {
      const q = go(d.h + sgn * turnMax * k, 0.85);
      if (fits(q)) return { ...q, v: v * Math.max(0, 1 - 1.6 * dt), steer, hit: Math.abs(v) > 3 };
    }
  return { at: d.at, h: d.h, v: 0, steer, hit: true };
}

/** 下車站哪裡：靠人行道的右邊先找，再左邊、後面（站得住、盡量不在馬路上） */
export function exitSpot(q: Pose, off: (p: Pt) => number, stand: (p: Pt) => boolean): Pt | null {
  const [f, r] = [fwd(q.h), fwd(q.h + Math.PI / 2)];
  let road: Pt | null = null;
  for (let d = CAR_W / 2 + 0.7; d <= 14; d += 0.6)
    for (const side of [1, -1])
      for (const a of [0, 1.5, -1.5, 3, -3]) {
        const p: Pt = [q.at[0] + r[0] * d * side + f[0] * a, q.at[1] + r[1] * d * side + f[1] * a];
        if (!stand(p)) continue;
        if (off(p) > 0.2) return p;
        road ??= p;
      }
  return road;
}
