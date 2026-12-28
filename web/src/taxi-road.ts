/**
 * 地球的 3D 叫車（2026-12-22 使用者說「在馬路邊可以叫車1順幣 叫完後一台外型像robotaxi(金色那台) 遠處開過來 進去後可以開這台車直到下車為止」）：
 * 車子從哪裡開過來、停哪裡、你開的時候怎麼走（純函式，不用 three.js；車子的樣子在 taxi3d.ts）。
 * 使用者選的：只有地球的 3D、只能開在馬路上（開到人行道、房子邊會被擋住停下來）、從車子後上方看、下車後車子自己開走。
 * 馬路是 OpenStreetMap 的線和寬度（earth3d/index.json 的 r，2026-12-23 起是大安區、信義區，12-28 加中山區）；座標是公尺 [東, 北]，方向 h 跟 3D 的 yaw 一樣：往前是 [sin h, cos h]
 */
import { Grid, type Pt } from './woof-land';

/** 一條馬路：種類（p 幹道、s、t、m 巷弄、v 停車場和社區裡的通道）、寬、雙向嗎、線（單行道照線的方向） */
export interface TaxiRoad {
  cls: string;
  w: number;
  two: boolean;
  pts: Pt[];
  /** 穿過房子、開不過去的那幾段（第幾段；那一格的房子還沒讀到的時候也知道） */
  no?: ReadonlyArray<number>;
  /** 哪幾段（同上）路邊被房子壓到：車子走路中間才過得去 */
  mid?: ReadonlyArray<number>;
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
/** 自動開過去：迴轉算多繞幾公尺（盡量不迴轉；開到這一塊的邊上只能迴轉）、目的地至少在前面多遠才停得下來 */
const UTURN_M = 150;
const AHEAD_M = 12;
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
  /** 穿過房子、開不過去 */
  no: boolean;
  /** 靠右開（單行道、路邊被房子壓到的走中間） */
  side: boolean;
  /** 這一段兩個方向在 dirs 的第幾個（k 是 a → b、k+1 是 b → a） */
  k: number;
}
interface Edge {
  to: number;
  hw: number;
  two: boolean;
  len: number;
  h: number;
}
/** 一段馬路的一個方向（自動開過去找路線用）：rev 是同一段的另一個方向；wrong：單行道逆向（照規矩開不到才用） */
interface Dir {
  seg: Seg;
  from: number;
  to: number;
  h: number;
  len: number;
  rev: number;
  wrong: boolean;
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
  private readonly dirs: Dir[] = [];
  /** 從這個路口開得出去的方向（dirs 的編號） */
  private readonly outDirs: number[][] = [];
  /** 這個方向整段開得過去嗎（房子、水、走得到的範圍外不行；不會變，算過就記著） */
  private readonly open: Array<boolean | undefined> = [];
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
        this.outDirs.push([]);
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
        const s: Seg = { a, b, hw: r.w / 2, two: r.two, cls: r.cls, na: id(a), nb: id(b), no: r.no?.includes(i) ?? false, side: r.two && !r.mid?.includes(i), k: this.dirs.length };
        this.segs.push(s);
        const m = s.hw + HAIL_M + 1;
        this.grid.add([Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m], s);
        // 穿過房子的那幾段：車子不從那裡開過來、開走
        if (!s.no) link(s.na, s.nb, s.hw, s.side);
        if (!s.no && s.two) link(s.nb, s.na, s.hw, s.side);
        const [h, len, k] = [Math.atan2(b[0] - a[0], b[1] - a[1]), dist(a, b), this.dirs.length];
        this.dirs.push({ seg: s, from: s.na, to: s.nb, h, len, rev: k + 1, wrong: false }, { seg: s, from: s.nb, to: s.na, h: wrap(h + Math.PI), len, rev: k, wrong: !s.two });
        this.outDirs[s.na].push(k);
        this.outDirs[s.nb].push(k + 1);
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
      if (s.cls === 'v' || s.no) continue;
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

  /** 開到路的最後靠邊停（side 1 右邊、-1 左邊）：不停在路口，最後慢慢往馬路邊挪；直接改 path */
  private park(path: TaxiPath, hw: number, side: 1 | -1): void {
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
    while (over < hw * 2 && this.off([e.at[0] + r1[0] * (over + 0.2 + CURB_M) * side, e.at[1] + r1[1] * (over + 0.2 + CURB_M) * side]) === 0) over += 0.2;
    const rights = path.pts.map((_, i) => fwd(poseOn(path, i * STEP_M).h + Math.PI / 2));
    path.pts = path.pts.map((q, i) => {
      const k = Math.max(0, Math.min(1, 1 - (path.len - 3 - i * STEP_M) / 19));
      const m = over * side * k * k * (3 - 2 * k);
      const n = i * STEP_M > path.len - 6 ? r1 : rights[i];
      return [q[0] + n[0] * m, q[1] + n[1] * m];
    });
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
      const lane = this.lane(s.hw, s.side);
      const pts = this.lay(way, { h: t.h, hw: s.hw, two: s.side });
      pts.push([c.q[0] + r[0] * lane, c.q[1] + r[1] * lane]);
      const path = smooth(pts);
      this.park(path, s.hw, t.side);
      const end = poseOn(path, path.len);
      if (!free(end)) continue;
      if (path.len >= COME_M[0] * 0.75) return path;
      if (!best || path.len > best.len) best = path;
    }
    return best && best.len >= 40 ? best : null;
  }

  /** 車子現在在哪一段馬路上、照哪個方向開（離馬路太遠是 null） */
  private onto(q: Pose): { n: Near; h: number } | null {
    let best: { n: Near; h: number; cost: number } | null = null;
    for (const s of this.grid.at(q.at)) {
      const n = this.nearOn(s, q.at);
      if (n.edge > 3 || s.no) continue;
      const h = Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      for (const hh of s.two ? [h, h + Math.PI] : [h]) {
        const cost = Math.max(0, n.edge) * 4 + Math.abs(wrap(hh - q.h)) * 6 + n.d * 0.2;
        if (!best || cost < best.cost) best = { n, h: hh, cost };
      }
    }
    return best;
  }

  /** 從現在這裡開走：沿著馬路往前開一段（找不到馬路就往前直直開一小段） */
  leave(q: Pose): TaxiPath {
    const best = this.onto(q);
    const f = fwd(q.h);
    if (!best) return smooth([q.at, [q.at[0] + f[0] * 25, q.at[1] + f[1] * 25]]);
    const s = best.n.seg;
    const ahead = Math.abs(wrap(best.h - Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]))) < 1;
    const [to, ban] = ahead ? [s.nb, s.na] : [s.na, s.nb];
    const way = this.roam(to, best.h, GO_M, false, ban);
    const rest = this.lay(way, { h: best.h, hw: s.hw, two: s.side }, true);
    // 太近的點先跳過，才不會在原地扭一下
    skipNear(rest, q);
    return smooth([q.at, [q.at[0] + f[0] * 4, q.at[1] + f[1] * 4], ...rest]);
  }

  /** 照方向 k 從 m0 公尺開到 m1 公尺，車道上過得去嗎（車子左右兩邊都看） */
  private clear(k: number, m0: number, m1: number, ok: (p: Pt) => boolean): boolean {
    const d = this.dirs[k];
    const [a, f, r] = [this.nodes[d.from], fwd(d.h), fwd(d.h + Math.PI / 2)];
    const lane = this.lane(d.seg.hw, d.seg.side);
    const n = Math.max(1, Math.ceil((m1 - m0) / 3));
    for (let i = 0; i <= n; i++) {
      const m = m0 + ((m1 - m0) * i) / n;
      for (const w of [lane - CAR_W / 2, lane + CAR_W / 2]) if (!ok([a[0] + f[0] * m + r[0] * w, a[1] + f[1] * m + r[1] * w])) return false;
    }
    return true;
  }
  /** 這個方向整段開得過去嗎 */
  private passable(k: number, ok: (p: Pt) => boolean): boolean {
    if (this.dirs[k].seg.no) return false;
    return (this.open[k] ??= this.clear(k, 0, this.dirs[k].len, ok));
  }

  /**
   * 從 q（車子現在的位置）自動開到 to 附近（2026-12-22 使用者說「叫車後 能否指定地圖的位置 自動開過去？」）：
   * 沿著馬路、照單行道的方向、靠右開，停在離 to 最近的馬路邊；盡量不迴轉、不走停車場的通道。
   * 這一塊的邊上有些單行道只能往外開，照規矩到不了的話才逆向開一段。
   * ok：這裡開得過去嗎（房子、水、範圍外不行）；free：停在這裡行嗎。開不到是 null，已經在旁邊是 'here'
   */
  route(q: Pose, to: Pt, ok: (p: Pt) => boolean = () => true, free: (q: Pose) => boolean = () => true): TaxiPath | 'here' | null {
    // 整條路有一個地方擦到房子、開出馬路：那一段不走，再找一條（範圍大、路長的時候常常只是一個轉角過不去）
    for (const wrong of [false, true]) {
      const skip = new Set<number>();
      for (let i = 0; i < 10; i++) {
        const n = skip.size;
        const r = this.find(q, to, ok, free, wrong, skip);
        if (r) return r;
        if (skip.size === n) break;
      }
    }
    return null;
  }
  /** skip：不走的方向；找到的路有地方過不去的時候，把那一段加進去 */
  private find(q: Pose, to: Pt, ok: (p: Pt) => boolean, free: (q: Pose) => boolean, wrong: boolean, skip: Set<number>): TaxiPath | 'here' | null {
    const st = this.onto(q);
    if (!st) return null;
    // 車頭朝的那個方向（可能是單行道逆向：你自己開反了，先迴轉）
    const s0 = st.n.seg.k + (Math.abs(wrap(this.dirs[st.n.seg.k].h - q.h)) <= Math.PI / 2 + 1e-9 ? 0 : 1);
    const s1 = this.dirs[s0].rev;
    const legal = (k: number): boolean => wrong || !this.dirs[k].wrong;
    const N = this.dirs.length;
    const cost = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    const left = (k: number): number => dist(st.n.q, this.nodes[this.dirs[k].to]);
    // 開完一個方向（到那一頭的路口）要多少；一開始是車子所在的那一段剩下的，或原地迴轉開回去
    const start = [s0, s1].filter((k) => legal(k) && this.clear(k, this.dirs[k].len - left(k), this.dirs[k].len, ok));
    // 窄的路不好迴轉，多算一倍；太窄的不迴轉
    const uturn = (k: number): number => (this.dirs[k].seg.hw < 2.4 ? Infinity : UTURN_M * (this.dirs[k].seg.hw < 4.5 ? 2 : 1));
    for (const k of start) cost[k] = left(k) + (k === s1 ? uturn(k) : 0);
    const turn = (a: number, b: number): number => {
      if (b === this.dirs[a].rev) return uturn(a);
      const bend = Math.abs(wrap(this.dirs[b].h - this.dirs[a].h));
      return bend > 2.4 ? Infinity : bend * 15;
    };
    // 有幾萬段馬路：用堆積找最近的（以前一個個比，路多了會停一下）
    const open = new Heap();
    for (const k of start) open.push(k, cost[k]);
    for (let k = open.pop(); k >= 0; k = open.pop()) {
      if (done[k]) continue;
      done[k] = 1;
      for (const e of this.outDirs[this.dirs[k].to]) {
        if (done[e] || skip.has(e) || !legal(e) || !this.passable(e, ok)) continue;
        const { seg, len } = this.dirs[e];
        const c = cost[k] + turn(k, e) + len * (seg.hw < 2.5 ? 2 : 1) * (seg.cls === 'v' ? 4 : 1) * (this.dirs[e].wrong ? 5 : 1);
        if (c < cost[e]) {
          cost[e] = c;
          prev[e] = k;
          open.push(e, c);
        }
      }
    }
    // 停哪裡：離 to 最近的幾段馬路，兩個方向都看
    const reach = this.around(to);
    const near = reach
      .filter((s) => s.cls !== 'v' && !s.no)
      .map((s) => this.nearOn(s, to))
      .filter((n) => ok(n.q))
      .sort((a, b) => a.edge - b.edge);
    const stops = near.filter((n, i) => i < 40 && Math.max(0, n.edge) <= Math.max(0, near[0].edge) + 60);
    const tries: Array<{ k: number; from: number; n: Near; side: 1 | -1; score: number }> = [];
    for (const n of stops)
      for (const k of [n.seg.k, n.seg.k + 1]) {
        const d = this.dirs[k];
        if (!legal(k) || skip.has(k)) continue;
        const along = dist(this.nodes[d.from], n.q);
        // from -1：就在車子前面、同一段上（或迴轉回去的那一段上）
        let [from, c] = [-2, Infinity];
        if (start.includes(k) && Number.isFinite(cost[k])) {
          const ahead = along - dist(this.nodes[d.from], st.n.q);
          if (ahead >= AHEAD_M + (k === s1 ? 12 : 0)) [from, c] = [-1, ahead + (k === s1 ? uturn(k) : 0)];
        }
        // 開進這個路口的每一個方向（從這個路口開出去的那些的另一個方向）
        for (const o of this.outDirs[d.from]) {
          const p = this.dirs[o].rev;
          if (cost[p] + turn(p, k) + along < c) [from, c] = [p, cost[p] + turn(p, k) + along];
        }
        if (from === -2 || !this.clear(k, from === -1 ? along - c + (k === s1 ? uturn(k) : 0) : 0, along, ok)) continue;
        const r = fwd(d.h + Math.PI / 2);
        const right = (to[0] - n.q[0]) * r[0] + (to[1] - n.q[1]) * r[1] >= 0;
        const side = d.seg.two || right ? 1 : -1;
        tries.push({ k, from, n, side, score: c * 0.15 + Math.max(0, n.edge) * 5 + (d.seg.two && !right ? 8 : 0) });
      }
    // 已經在旁邊了
    if (near.length && dist(q.at, to) < Math.max(0, near[0].edge) + 14) return 'here';
    tries.sort((a, b) => a.score - b.score);
    for (const t of tries.slice(0, 12)) {
      const way = [t.k];
      for (let p = t.from; p >= 0; p = prev[p]) way.unshift(p);
      const path = this.drive(q, st.n, s0, t.from === -1 ? [t.k] : way, t.n.q);
      this.park(path, t.n.seg.hw, t.side);
      if (!free(poseOn(path, path.len))) continue;
      // 整條再看一次：都在馬路上、沒穿過房子
      let bad: Pt | null = null;
      for (let s = 6; !bad && s < path.len; s += 2) {
        const { at } = poseOn(path, s);
        if (this.off(at) >= 0.8 || !ok(at)) bad = at;
      }
      if (!bad) return path;
      // 過不去的是哪一段（車子現在這一段、最後那一段不算：那就是真的到不了）
      const at = bad;
      const mid = way.slice(0, -1).map((k) => [k, Math.min(dist(at, this.nodes[this.dirs[k].from]), dist(at, this.nodes[this.dirs[k].to]), this.nearOn(this.dirs[k].seg, at).d)] as const);
      const worst = mid.filter(([k]) => k !== s0 && k !== s1).sort((x, y) => x[1] - y[1])[0];
      if (worst && worst[1] < 25) {
        skip.add(worst[0]);
        // 前面同一段過不去的，後面幾個停車的地方也一樣：重找
        return null;
      }
    }
    return null;
  }

  /** p 附近的馬路：150 公尺內的，沒有就 500 公尺，再沒有就全部（公園、山上） */
  private around(p: Pt): Seg[] {
    for (const m of [150, 500]) {
      const l = this.segs.filter((s) => Math.min(s.a[0], s.b[0]) - m < p[0] && Math.max(s.a[0], s.b[0]) + m > p[0] && Math.min(s.a[1], s.b[1]) - m < p[1] && Math.max(s.a[1], s.b[1]) + m > p[1]);
      if (l.some((s) => s.cls !== 'v' && !s.no && this.nearOn(s, p).d < m)) return l;
    }
    return this.segs;
  }

  /** 一段接一段的方向 → 靠右開的路：從車子現在的位置到 end（最後那一段馬路線上的一點）；first 是車子現在的方向 */
  private drive(q: Pose, on: Near, first: number, way: number[], end: Pt): TaxiPath {
    const f = fwd(q.h);
    const lane = (k: number): number => this.lane(this.dirs[k].seg.hw, this.dirs[k].seg.side);
    const parts: Pt[][] = [];
    let cur: Pt[] = [q.at, [q.at[0] + f[0] * 4, q.at[1] + f[1] * 4]];
    /** 在 p（馬路線上）迴轉到對向：從右邊 x 公尺繞半圈到左邊，盡量繞大圈 */
    const around = (p: Pt, k: number, x: number): void => {
      const [g, r, hw] = [fwd(this.dirs[k].h), fwd(this.dirs[k].h + Math.PI / 2), this.dirs[k].seg.hw - 1];
      const b = Math.min(hw, Math.max(lane(k), 3));
      const a = Math.min(hw, Math.max(x, 6.5 - b));
      const [R, c] = [(a + b) / 2, (a - b) / 2];
      const at = (w: number, m: number): Pt => [p[0] + r[0] * w + g[0] * m, p[1] + r[1] * w + g[1] * m];
      cur.push(at(a, -3), at(a, 0));
      parts.push(soften(cur));
      parts.push(Array.from({ length: 13 }, (_, i) => at(c + R * Math.cos((i * Math.PI) / 12), R * Math.sin((i * Math.PI) / 12))));
      cur = [at(-b, 0), at(-b, -3)];
    };
    const rest: Array<Pt | number> = [];
    for (let i = 0; i + 1 < way.length; i++) {
      const [a, b] = [this.dirs[way[i]], this.dirs[way[i + 1]]];
      if (way[i + 1] === a.rev) {
        rest.push(way[i]);
        continue;
      }
      const p = this.nodes[a.to];
      const r = fwd(a.h + wrap(b.h - a.h) / 2 + Math.PI / 2);
      // 有一段要走中間的：路口就先到中間
      const m = a.seg.side === b.seg.side ? (lane(way[i]) + lane(way[i + 1])) / 2 : Math.min(lane(way[i]), lane(way[i + 1]));
      rest.push([p[0] + r[0] * m, p[1] + r[1] * m]);
    }
    const last = way[way.length - 1];
    const r = fwd(this.dirs[last].h + Math.PI / 2);
    rest.push([end[0] + r[0] * lane(last), end[1] + r[1] * lane(last)]);
    if (way[0] !== first) {
      const [g, n] = [fwd(this.dirs[first].h), fwd(this.dirs[first].h + Math.PI / 2)];
      cur = [q.at];
      around([on.q[0] + g[0] * 6, on.q[1] + g[1] * 6], first, (q.at[0] - on.q[0]) * n[0] + (q.at[1] - on.q[1]) * n[1]);
    } else skipNear(rest, q);
    for (const p of rest) {
      if (typeof p !== 'number') cur.push(p);
      else {
        // 迴轉在路口（路的盡頭）前面一點，不超出去
        const d = this.dirs[p];
        const [g, back] = [fwd(d.h), Math.min(6.5, d.len / 2)];
        around([this.nodes[d.to][0] - g[0] * back, this.nodes[d.to][1] - g[1] * back], p, lane(p));
      }
    }
    parts.push(soften(cur));
    return measure(even(parts.flat().filter((p, i, l) => i === 0 || dist(p, l[i - 1]) > 0.02)));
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

/** 最小堆積：數字小的先拿 */
class Heap {
  private readonly ids: number[] = [];
  private readonly at: number[] = [];
  push(id: number, v: number): void {
    const { ids, at } = this;
    let i = ids.length;
    for (; i > 0; ) {
      const p = (i - 1) >> 1;
      if (at[p] <= v) break;
      [ids[i], at[i]] = [ids[p], at[p]];
      i = p;
    }
    [ids[i], at[i]] = [id, v];
  }
  /** 沒有了是 -1 */
  pop(): number {
    const { ids, at } = this;
    if (!ids.length) return -1;
    const top = ids[0];
    const [id, v] = [ids.pop()!, at.pop()!];
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && at[c + 1] < at[c]) c++;
        if (at[c] >= v) break;
        [ids[i], at[i]] = [ids[c], at[c]];
        i = c;
      }
      [ids[i], at[i]] = [id, v];
    }
    return top;
  }
}

/** 從 q 開始走 rest：太近的點拿掉；第一點在車子後面的也拿掉（後面的點是轉過去的，要留著；數字是迴轉，不動） */
function skipNear(rest: Array<Pt | number>, q: Pose): void {
  const f = fwd(q.h);
  for (let first = true; rest.length > 1; first = false) {
    const p = rest[0];
    if (typeof p === 'number' || !((first && (p[0] - q.at[0]) * f[0] + (p[1] - q.at[1]) * f[1] < 4) || dist(p, q.at) < 7)) return;
    rest.shift();
  }
}

/** 折線 → 每 STEP_M 公尺一個點 */
function even(l: Pt[]): Pt[] {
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
}
/** 每 STEP_M 公尺一個點，轉角磨圓（頭尾不動） */
function soften(line: Pt[]): Pt[] {
  let pts = even(line.filter((p, i) => i === 0 || dist(p, line[i - 1]) > 0.3));
  for (let k = 0; k < 24; k++) pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : [(pts[i - 1][0] + p[0] * 2 + pts[i + 1][0]) / 4, (pts[i - 1][1] + p[1] * 2 + pts[i + 1][1]) / 4]));
  return pts;
}
function measure(pts: Pt[]): TaxiPath {
  let len = 0;
  for (let i = 0; i + 1 < pts.length; i++) len += dist(pts[i], pts[i + 1]);
  return { pts, len };
}
/** 折線 → 車子開的路 */
function smooth(raw: Pt[]): TaxiPath {
  const line = raw.filter((p, i) => i === 0 || dist(p, raw[i - 1]) > 0.3);
  if (line.length < 2) return measure([raw[0], raw[raw.length - 1]]);
  return measure(even(soften(line)));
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

/** 自己開的時候：平常最快、煞車多用力、加速多快、轉彎往旁邊多用力（公尺／秒、公尺／秒²） */
const AUTO = { max: 13, brake: 2.4, gas: 3.2, side: 2.4 };
/**
 * 在車上可以調的速度（公里／小時；2026-12-23 使用者說「坐進車內可以調速度」，同一天說「車速有辦法再快嗎」從 70 加到 120）：
 * 自己開最快到這裡，自動開也照這個
 */
export const TAXI_KMH = [20, 30, 40, 50, 60, 70, 80, 100, 120] as const;
export const TAXI_KMH_0 = 50;
/** 快一級（d 是 1）、慢一級（-1）；存的數字不對就從平常的開始 */
export function stepKmh(kmh: number, d: number): number {
  const i = (TAXI_KMH as readonly number[]).indexOf(kmh);
  return i < 0 ? TAXI_KMH_0 : TAXI_KMH[Math.max(0, Math.min(TAXI_KMH.length - 1, i + d))];
}
/** 超過 70 公里的時候加速、煞車跟著變有力（最多 1.6 倍）：不然路不夠長，還沒加速到就要煞車了；70 以下照舊 */
const power = (v: number): number => Math.max(1, Math.min(1.6, v / 19.5));
/**
 * 自己開（開過來、開走、自動開）：這一格開多快。彎越急越慢，提早慢慢煞車、慢慢加速（一下煞一下衝看起來像卡住）；
 * stop：最後要停下來；max：最快（調慢了就慢慢降下來，不急煞）
 */
export function autoSpeed(path: TaxiPath, s: number, v: number, dt: number, stop: boolean, max: number = AUTO.max): number {
  const rest = Math.max(0, path.len - s);
  const k = power(Math.max(max, v));
  const brake = AUTO.brake * k;
  let want = Math.max(max, v - 2.5 * dt);
  if (stop) want = Math.min(want, Math.sqrt(2 * 2.6 * k * rest));
  // 往前看到煞得住的地方：每一個彎能開多快，從現在開始慢慢煞到剛好（看路上固定的點，不跟著車子移，才不會忽快忽慢）
  const end = Math.min(path.len, s + (v * v) / (2 * brake) + 6);
  let q = Math.floor(s / 2) * 2;
  let h = poseOn(path, q).h;
  for (; q + 2 <= end; q += 2) {
    const h1 = poseOn(path, q + 2).h;
    const bend = Math.abs(wrap(h1 - h)) / 2;
    h = h1;
    // 很緩的彎開得快也要慢下來（以前小於 0.012 的不算，120 公里過緩彎會甩）
    if (bend > 1e-4) want = Math.min(want, Math.sqrt(Math.max(3, AUTO.side / bend) + 2 * brake * Math.max(0, q - s)));
  }
  return want < v ? Math.max(want, v - 6 * k * dt) : Math.min(want, v + Math.min(AUTO.gas * k, 0.4 + (want - v) * 1.6) * dt);
}

// ---- 你開的時候
export interface Drive extends Pose {
  /** 速度（公尺／秒，倒車是負的） */
  v: number;
  /** 前輪轉的角度（弧度，往右是正的） */
  steer: number;
}
/** 開車的時候鏡頭在車子後面多遠：最近、最遠、一開始（公尺） */
export const RIDE_CAM = [5.5, 20, 8.5] as const;
/**
 * 開車時拉近拉遠：v 是滾輪、兩指累積到哪（公尺），d 這次拉多少；回傳新的 v、鏡頭要在車子後面多遠。
 * 拉到最近再往前拉一點就坐進車裡（cam 是 0），在車裡往外拉一點就出來
 */
export function rideZoom(v: number, d: number): { v: number; cam: number } {
  const n = Math.min(RIDE_CAM[1], Math.max(3.5, v + d));
  return { v: n, cam: n < 4.5 ? 0 : Math.max(RIDE_CAM[0], n) };
}
/** 自己開最快（公尺／秒）：平常 50 公里、按住 Shift 70 公里；倒車 */
export const DRIVE_MAX = 14;
export const DRIVE_FAST = 19.5;
const REVERSE_MAX = 4;

/** 前輪最多轉幾弧度（約 35 度）；轉彎往旁邊最多多用力（公尺／秒²，輪胎抓得住的） */
const STEER_MAX = 0.62;
const GRIP = 7.5;
/** 這個速度方向盤打到底，前輪轉多少：越快打得越少，不會甩出去 */
export const steerMax = (v: number): number => Math.min(STEER_MAX, Math.atan((WHEEL_BASE * GRIP) / Math.max(1, v * v)));
/** 方向盤（打到底是 1）：一按每秒轉 1，打得越多轉得越快一點，按住約 0.8 秒打到底；放開、往回打 0.4 秒回正 */
const HAND = { start: 1, more: 0.5, back: 0.4 };
/**
 * 方向盤的這一格（2026-12-24 使用者說「車子左右轉可以更貼合真實 例如按久一點可以轉多一點」，以前一按就打到底、放開馬上回正）：
 * turn 往右 1（搖桿推一半就只打一半），回傳前輪的角度
 */
export function steerStep(steer: number, turn: number, v: number, dt: number): number {
  const lim = steerMax(v);
  const want = Math.max(-1, Math.min(1, turn)) * lim;
  const now = Math.abs(steer);
  // 放開、往另一邊打、搖桿收回來一點：先往回轉
  const keep = want * steer > 0 ? Math.abs(want) : 0;
  if (now > keep) return Math.sign(steer) * Math.max(keep, now - (Math.max(lim, now) / HAND.back) * dt);
  const k = HAND.start / HAND.more;
  const next = ((now / lim + k) * Math.exp(HAND.more * dt) - k) * lim;
  return Math.sign(want) * Math.min(Math.abs(want), next);
}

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
 * 開車的這一格：gas 往前 1、往後 -1（往前開的時候往後是煞車），turn 往右 1；max 最快多快（公尺／秒）。
 * 開到馬路邊擋住：斜斜靠上去會沿著邊滑（方向轉一點），正面撞上去停下來。hit 是這一格被擋住了。
 * 開得快、畫得慢的時候一格會走好幾公尺：切成每次最多 1 公尺，不會離牆還很遠就停住
 */
export function driveStep(d: Drive, gas: number, turn: number, dt: number, max: number, off: (p: Pt) => number, solid: (p: Pt) => boolean): Drive & { hit: boolean } {
  const n = Math.max(1, Math.min(6, Math.ceil(Math.abs(d.v) * dt)));
  let c = driveBit(d, gas, turn, dt / n, max, off, solid);
  let hit = c.hit;
  for (let i = 1; i < n; i++) {
    c = driveBit(c, gas, turn, dt / n, max, off, solid);
    hit ||= c.hit;
  }
  return { ...c, hit };
}
function driveBit(d: Drive, gas: number, turn: number, dt: number, max: number, off: (p: Pt) => number, solid: (p: Pt) => boolean): Drive & { hit: boolean } {
  let v = d.v;
  if (gas > 0.05) v += (v < 0 ? 9 : 5.5 * power(max) * gas * Math.max(0.25, 1 - Math.max(0, v) / (max * 1.15))) * dt;
  else if (gas < -0.05) v += (v > 0.2 ? -10 * power(v) : -3.5) * -gas * dt;
  else v -= Math.sign(v) * Math.min(Math.abs(v), 2.2 * dt);
  if (v > max) v = Math.max(max, v - 5 * dt);
  v = Math.max(-REVERSE_MAX, v);
  const steer = steerStep(d.steer, turn, v, dt);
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

/** 哪一邊：1 右邊、-1 左邊 */
export type Side = 1 | -1;
/** p 在車子的哪一邊 */
export const sideOf = (q: Pose, p: Pt): Side => (Math.cos(q.h) * (p[0] - q.at[0]) - Math.sin(q.h) * (p[1] - q.at[1]) < 0 ? -1 : 1);
/** 車子靠哪一邊停：車頭、中間、車尾往兩邊量到馬路邊，近的那一邊；差不多近的（車子在中間）照 same */
export function curbSide(q: Pose, off: (p: Pt) => number, same: Side = 1): Side {
  const [f, r] = [fwd(q.h), fwd(q.h + Math.PI / 2)];
  const gap = (side: Side): number => {
    let sum = 0;
    for (const a of [-1.4, 0, 1.4]) {
      let d = CAR_W / 2;
      while (d < 14 && off([q.at[0] + f[0] * a + r[0] * d * side, q.at[1] + f[1] * a + r[1] * d * side]) <= 0) d += 0.2;
      sum += d / 3;
    }
    return sum;
  };
  const more = gap(1) - gap(-1);
  return Math.abs(more) < 0.3 ? same : more < 0 ? 1 : -1;
}
/** 下車站哪裡：先找 first 那一邊，再另一邊、後面（站得住、盡量不在馬路上） */
export function exitSpot(q: Pose, off: (p: Pt) => number, stand: (p: Pt) => boolean, first: Side = 1): Pt | null {
  const [f, r] = [fwd(q.h), fwd(q.h + Math.PI / 2)];
  let road: Pt | null = null;
  for (let d = CAR_W / 2 + 0.7; d <= 14; d += 0.6)
    for (const side of [first, -first])
      for (const a of [0, 1.5, -1.5, 3, -3]) {
        const p: Pt = [q.at[0] + r[0] * d * side + f[0] * a, q.at[1] + r[1] * d * side + f[1] * a];
        if (!stand(p)) continue;
        if (off(p) > 0.2) return p;
        road ??= p;
      }
  return road;
}

// ---- 車子快撞到人：人先退開一點（2026-12-24 使用者說「車子如果撞到自己或是小幫手 自己或是小幫手被撞到前要稍微退開」）
/** 離車身不到這麼近算會撞到；退到離車身這麼遠（公尺） */
export const DODGE_NEAR = 0.35;
export const DODGE_M = 0.8;
/** 看車子接下來幾秒會開到哪裡 */
const DODGE_S = 1.1;

/** p 在車子的前面多遠、右邊多遠（從車子中間量） */
const inCar = (q: Pose, p: Pt): Pt => {
  const d: Pt = [p[0] - q.at[0], p[1] - q.at[1]];
  return [Math.sin(q.h) * d[0] + Math.cos(q.h) * d[1], Math.cos(q.h) * d[0] - Math.sin(q.h) * d[1]];
};
/** p 離車身多遠（公尺；在車身裡面是負的） */
export function carGap(q: Pose, p: Pt): number {
  const [a, r] = inCar(q, p);
  const [x, y] = [Math.abs(a) - CAR_L / 2, Math.abs(r) - CAR_W / 2];
  return x < 0 && y < 0 ? Math.max(x, y) : Math.hypot(Math.max(0, x), Math.max(0, y));
}
/** 車子現在和接下來一秒多會開過的地方，每公尺一個；照 path 走的（s 是走到哪）不會超過終點，你開的照現在的方向盤。停著的是空的 */
export function sweep(d: Drive, path?: TaxiPath, s = 0): Pose[] {
  if (Math.abs(d.v) < 0.05) return [];
  const n = Math.ceil(Math.abs(d.v) * DODGE_S + 0.8);
  const out: Pose[] = [{ at: d.at, h: d.h }];
  if (path) {
    for (let i = 1; i <= n && s + i - 1 < path.len; i++) out.push(poseOn(path, Math.min(path.len, s + i)));
    return out;
  }
  const m = Math.sign(d.v);
  const bend = (Math.tan(d.steer) / WHEEL_BASE) * m;
  let q = out[0];
  for (let i = 1; i <= n; i++) {
    const f = fwd(q.h + bend / 2);
    q = { at: [q.at[0] + f[0] * m, q.at[1] + f[1] * m], h: q.h + bend };
    out.push(q);
  }
  return out;
}
/** p 離車子會開過的地方多遠 */
export const laneGap = (lane: Pose[], p: Pt): number => lane.reduce((m, q) => Math.min(m, carGap(q, p)), Infinity);
/**
 * 站在 p 會不會被撞到：會的話往旁邊退到哪裡、走多快（公尺／秒，車子越快到就越快）；不會就是 null。
 * 往近的那一邊退，差不多近就退到人行道那邊（off 是離馬路多遠）；兩邊都站不了人就不動
 */
export function dodge(lane: Pose[], v: number, p: Pt, off: (p: Pt) => number, stand: (p: Pt) => boolean): { to: Pt; speed: number } | null {
  const first = lane.findIndex((q) => carGap(q, p) < DODGE_NEAR);
  if (first < 0) return null;
  // 車子開到哪裡的時候 p 就在旁邊
  let by = lane[first];
  for (const q of lane) if (carGap(q, p) < DODGE_NEAR && Math.abs(inCar(q, p)[0]) < Math.abs(inCar(by, p)[0])) by = q;
  const [r, right] = [inCar(by, p)[1], fwd(by.h + Math.PI / 2)];
  let best: { to: Pt; move: number; cost: number } | null = null;
  for (const side of [1, -1])
    for (const m of [DODGE_M, DODGE_M + 0.5, DODGE_M + 1, 0.5]) {
      const move = side * (CAR_W / 2 + m) - r;
      const to: Pt = [p[0] + right[0] * move, p[1] + right[1] * move];
      const cost = Math.abs(move) + (off(to) > 0 ? 0 : 1) + (laneGap(lane, to) < 0.45 ? 3 : 0) + (m < DODGE_M ? 0.8 : 0);
      if ((best && cost >= best.cost) || !stand(to) || !stand([(p[0] + to[0]) / 2, (p[1] + to[1]) / 2])) continue;
      best = { to, move: Math.abs(move), cost };
    }
  if (!best) return null;
  return { to: best.to, speed: Math.max(1.8, Math.min(10, best.move / Math.max(0.12, (first / Math.max(0.1, Math.abs(v))) * 0.7))) };
}
/** 一個人（你、小幫手）退開：開始退就退到定位，車子過了也不會停在一半 */
export class Aside {
  private go: { to: Pt; speed: number } | null = null;
  stop(): void {
    this.go = null;
  }
  /** 這一格退到哪裡；不用退是 null */
  step(p: Pt, dt: number, lane: Pose[], v: number, off: (p: Pt) => number, stand: (p: Pt) => boolean): Pt | null {
    if (lane.length) this.go = dodge(lane, v, p, off, stand) ?? this.go;
    if (!this.go) return null;
    const { to, speed } = this.go;
    const d = Math.hypot(to[0] - p[0], to[1] - p[1]);
    const k = d > 1e-6 ? Math.min(1, (speed * dt) / d) : 1;
    const q: Pt = [p[0] + (to[0] - p[0]) * k, p[1] + (to[1] - p[1]) * k];
    if (k === 1 || !stand(q)) this.go = null;
    return k === 1 || stand(q) ? q : null;
  }
}
