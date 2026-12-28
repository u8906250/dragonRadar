/**
 * 滅鼠行動的模擬（2026-12-28）：老鼠怎麼跑、水槍打到誰、封洞、收垃圾、一回合一回合。沒有 DOM、three.js（畫面在 rat-game3d.ts），
 * 測試可以整場跑完。規則、分數在 rat-rules.ts（伺服器照同一份檢查）。
 * 座標是公尺 [往東, 往北]，z 是離地多高。
 */
import {
  BAG_S,
  LEFT_SHARE,
  MAX_RATS,
  RATS_COUNTED,
  type RatStage,
  REACH_M,
  rng,
  ROUND_EVERY,
  ROUND_RATS,
  ROUND_S,
  ROUNDS,
  type RoundLog,
  roundScore,
  roundSpots,
  SEAL_FAST_S,
  SEAL_S,
  TRASH_RUSH,
} from './rat-rules';

export type P2 = [number, number];
export type P3 = [number, number, number];
export type RatKind = 'sewer' | 'roof';
/** 老鼠現在在做什麼：out 從洞裡鑽出來、go 往目標跑、eat 吃垃圾、in 鑽回洞裡、pipe 在水管上、rush 衝過去咬鐵網 */
export type RatMode = 'out' | 'go' | 'eat' | 'in' | 'pipe' | 'rush';
export interface Rat {
  id: number;
  kind: RatKind;
  hp: number;
  p: P2;
  z: number;
  /** 面向哪（往東、往北的單位向量） */
  dir: P2;
  /** 1 往上爬、-1 往下爬、0 平的 */
  climb: number;
  mode: RatMode;
  /** 這個動作還有幾秒 */
  wait: number;
  /** 要去哪一格、去幹嘛 */
  goal: { cell: number; what: 'trash' | 'hole' | 'pipe' | 'spot'; i: number };
  /** 從哪個洞出來的 */
  home: number;
  pipe: { i: number; s: number; back: boolean; rest: number } | null;
  /** 嚇到了還有幾秒（跑比較快）、淋濕了還有幾秒（跑比較慢） */
  scare: number;
  wet: number;
  /** 現在跑多快（畫腳用） */
  speed: number;
  /** 多大（鑽出來、鑽回去的時候 0～1） */
  size: number;
  /** 咬過鐵網，過幾秒才會再來 */
  calm: number;
  /** 離目標多近算到了（吃垃圾的圍成一圈，不要疊在一起） */
  stop: number;
}

/** 老鼠：打幾下、平常、嚇到跑多快（公尺／秒） */
export const RATS: Record<RatKind, { hp: number; walk: number; run: number; name: string }> = {
  sewer: { hp: 3, walk: 2.3, run: 3.9, name: '溝鼠' },
  roof: { hp: 2, walk: 2, run: 3.4, name: '屋頂鼠' },
};
/** 水管離地多高 */
export const PIPE_Z = 3.4;
/** 水槍：一秒噴幾下、多遠、裝滿幾下、裝水幾秒；網槍：多遠、罩住多大、幾秒一次 */
export const WATER = { rate: 9, range: 24, tank: 40, big: 64, reload: 1.5 };
export const NET = { range: 16, radius: 2.1, every: 1.1, start: 3, pack: 3 };
/** 打得到老鼠身體多大、每遠 1 公尺再寬一點 */
const HIT_R = 0.26;
const HIT_WIDEN = 0.014;
/** 封洞的時候老鼠咬掉幾秒 */
const BITE_S = 1.2;

/** 回合之間買的裝備（用遊戲裡的經費，不是順幣） */
export const SHOP = {
  tank: { name: '大水箱', cost: 80, note: `水從 ${WATER.tank} 發變 ${WATER.big} 發` },
  jet: { name: '強力水柱', cost: 160, note: '打中一下算兩下' },
  nets: { name: `網子 ${NET.pack} 張`, cost: 60, note: '一次罩住一群' },
  wire: { name: '快手鐵網', cost: 140, note: `封洞從 ${SEAL_S} 秒變 ${SEAL_FAST_S} 秒` },
  shoes: { name: '跑鞋', cost: 120, note: '跑快一成半' },
} as const;
export type ShopId = keyof typeof SHOP;
/** 賺多少經費 */
const PAY = { sewer: 8, roof: 12, hole: 50, trash: 25, clear: 80 };

export type SimEvent =
  | { type: 'spawn'; rat: Rat }
  | { type: 'hit'; rat: Rat }
  | { type: 'caught'; rat: Rat; points: number }
  | { type: 'gone'; rat: Rat }
  | { type: 'bite'; hole: number }
  | { type: 'sealed'; hole: number }
  | { type: 'bagged'; trash: number }
  | { type: 'won'; round: number }
  | { type: 'lost'; round: number };

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 走得到的格子、從哪裡都找得到路（往目標的距離，一次算好整張） */
export class RatNav {
  readonly w: number;
  readonly h: number;
  private readonly bits: Uint8Array;
  private readonly flows = new Map<number, Uint16Array>();
  constructor(private readonly stage: RatStage) {
    [this.w, this.h] = stage.size;
    this.bits = b64(stage.walk);
  }
  free(i: number, j: number): boolean {
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return false;
    const k = j * this.w + i;
    return (this.bits[k >> 3] & (1 << (k & 7))) !== 0;
  }
  cell(p: ArrayLike<number>): number {
    const i = Math.max(0, Math.min(this.w - 1, Math.floor(p[0] - this.stage.box[0])));
    const j = Math.max(0, Math.min(this.h - 1, Math.floor(p[1] - this.stage.box[1])));
    return j * this.w + i;
  }
  mid(c: number): P2 {
    return [this.stage.box[0] + (c % this.w) + 0.5, this.stage.box[1] + Math.floor(c / this.w) + 0.5];
  }
  /** 最近的走得到的格子 */
  near(p: ArrayLike<number>): number {
    const c = this.cell(p);
    const [ci, cj] = [c % this.w, Math.floor(c / this.w)];
    let [best, bd] = [c, Infinity];
    for (let r = 0; r <= 4 && bd === Infinity; r++)
      for (let j = cj - r; j <= cj + r; j++)
        for (let i = ci - r; i <= ci + r; i++) {
          if (!this.free(i, j)) continue;
          const k = j * this.w + i;
          const d = dist(this.mid(k), p);
          if (d < bd) [best, bd] = [k, d];
        }
    return best;
  }
  /** 每一格走到 goal 有多遠（0.1 公尺；走不到是 65535）；算過的留著：目標只有洞、垃圾、水管兩頭、路點這一百多格 */
  flow(goal: number): Uint16Array {
    const had = this.flows.get(goal);
    if (had) return had;
    const { w, h } = this;
    const d = new Uint16Array(w * h).fill(65535);
    // 直的 10、斜的 14：照距離一桶一桶往外（不用排序）
    const buckets: number[][] = [[goal]];
    d[goal] = 0;
    for (let c = 0; c < buckets.length; c++) {
      for (const k of buckets[c] ?? []) {
        if (d[k] !== c) continue;
        const [i, j] = [k % w, Math.floor(k / w)];
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            if ((!a && !b) || !this.free(i + a, j + b) || (a && b && (!this.free(i + a, j) || !this.free(i, j + b)))) continue;
            const [n, e] = [(j + b) * w + i + a, c + (a && b ? 14 : 10)];
            if (e < d[n]) {
              d[n] = e;
              (buckets[e] ??= []).push(n);
            }
          }
      }
      buckets[c] = [];
    }
    this.flows.set(goal, d);
    return d;
  }
  /** 路點：到處逛、逃跑的目標（分散的幾十格） */
  spots(): number[] {
    if (this.wander.length) return this.wander;
    for (let j = 3; j < this.h; j += 5)
      for (let i = 3; i < this.w; i += 5) if (this.free(i, j) && this.wander.every((c) => dist(this.mid(c), [this.stage.box[0] + i, this.stage.box[1] + j]) > 11)) this.wander.push(j * this.w + i);
    return this.wander;
  }
  private readonly wander: number[] = [];
  /** 從 p 往 goal 的下一步走到哪；很近、走不到就直直去 */
  next(p: P2, goal: number): P2 {
    const d = this.flow(goal);
    const c = this.near(p);
    if (d[c] <= 14 || d[c] === 65535) return this.mid(goal);
    const { w } = this;
    let [best, bd] = [c, d[c]];
    const [i, j] = [c % w, Math.floor(c / w)];
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        if ((!a && !b) || !this.free(i + a, j + b) || (a && b && (!this.free(i + a, j) || !this.free(i, j + b)))) continue;
        const n = (j + b) * w + i + a;
        if (d[n] < bd) [best, bd] = [n, d[n]];
      }
    return this.mid(best);
  }
}

/** 房子擋不擋（3D 那邊給；測試用走得到的格子） */
export interface SimWorld {
  /** a 看得到 b 嗎 */
  sees(a: P3, b: P3): boolean;
  /** 這一點在房子裡嗎 */
  solid(p: P2, z: number): boolean;
}
export interface Hole {
  /** 候選的第幾個 */
  i: number;
  p: P2;
  /** 牆往外 */
  n: P2;
  done: boolean;
  /** 幾秒後跑出下一隻 */
  next: number;
}
export interface Trash {
  i: number;
  p: P2;
  n: P2;
  done: boolean;
}
export type RatPhase = 'ready' | 'play' | 'won' | 'lost' | 'done';

export class RatSim {
  readonly nav: RatNav;
  phase: RatPhase = 'ready';
  round = 0;
  /** 這一回合過了幾秒 */
  clock = 0;
  rats: Rat[] = [];
  holes: Hole[] = [];
  trash: Trash[] = [];
  /** 這一回合老鼠最多的時候幾隻 */
  peak = 0;
  cash = 0;
  readonly gear: Record<Exclude<ShopId, 'nets'>, boolean> = { tank: false, jet: false, wire: false, shoes: false };
  nets = NET.start;
  /** 正在封洞、收垃圾：做了幾秒 */
  work: { kind: 'hole' | 'trash'; i: number; t: number } | null = null;
  readonly log: RoundLog[] = [];
  /** 前幾回合的分數 */
  private banked = 0;
  private marks: string[] = [];
  private count = { sewer: 0, roof: 0 };
  private readonly rand: () => number;
  private ids = 0;
  private events: SimEvent[] = [];
  private readonly routes: Array<{ pts: P3[]; len: number[]; ends: [number, number] }>;

  constructor(
    readonly stage: RatStage,
    readonly seed: number,
    private readonly world: SimWorld,
  ) {
    this.nav = new RatNav(stage);
    this.rand = rng(seed ^ 0x5bd1e995);
    this.routes = stage.pipes.map(([ax, ay, bx, by, nx, ny]) => {
      const at = (x: number, y: number, m: number, z: number): P3 => [x + nx * m, y + ny * m, z];
      const pts = [at(ax, ay, 0.35, 0), at(ax, ay, 0.2, 0.3), at(ax, ay, 0.14, PIPE_Z), at(bx, by, 0.14, PIPE_Z), at(bx, by, 0.2, 0.3), at(bx, by, 0.35, 0)];
      const len = [0];
      for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
      return { pts, len, ends: [this.nav.near([ax + nx, ay + ny]), this.nav.near([bx + nx, by + ny])] };
    });
  }

  get sealTime(): number {
    return this.gear.wire ? SEAL_FAST_S : SEAL_S;
  }
  get tank(): number {
    return this.gear.tank ? WATER.big : WATER.tank;
  }
  /** 現在幾分（這回合過關、剩幾秒的分數過關了才加） */
  get score(): number {
    return this.banked + (this.phase === 'play' ? this.roundPoints(false) : 0);
  }
  get openHoles(): number {
    return this.holes.filter((h) => !h.done).length;
  }
  /** 老鼠剩幾隻以下才算過關 */
  get allowed(): number {
    return Math.max(1, Math.floor(this.peak * LEFT_SHARE));
  }
  private roundPoints(ok: boolean): number {
    return roundScore({ rats: this.count, holes: this.holes.filter((h) => h.done).length, trash: this.trash.filter((t) => t.done).length, ok, t: Math.ceil(this.clock * 10) });
  }
  /** 這段時間發生的事（畫面、聲音用），拿走就清空 */
  take(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  startRound(k: number): void {
    this.round = k;
    this.clock = 0;
    this.phase = 'play';
    this.rats = [];
    this.work = null;
    this.marks = [];
    this.count = { sewer: 0, roof: 0 };
    const s = roundSpots(this.stage, this.seed, k);
    const at = (c: number[]): { p: P2; n: P2 } => ({ p: [c[0], c[1]], n: [c[2], c[3]] });
    this.holes = s.holes.map((i, m) => ({ i, ...at(this.stage.holes[i]), done: false, next: 1.5 + m * 1.2 + this.rand() * 2 }));
    this.trash = s.trash.map((i) => ({ i, ...at(this.stage.trash[i]), done: false }));
    // 一開始就在外面的：在垃圾旁邊、洞附近
    for (let m = 0; m < ROUND_RATS[k]; m++) {
      const h = Math.floor(this.rand() * this.holes.length);
      const rat = this.spawn(h);
      const base = m % 3 ? this.trash[m % this.trash.length].p : this.holes[h].p;
      rat.p = this.nav.mid(this.around(base, 7));
      rat.mode = 'go';
      rat.size = 1;
      this.think(rat);
    }
    this.peak = this.rats.length;
  }

  buy(id: ShopId): boolean {
    const x = SHOP[id];
    if (this.cash < x.cost || (id !== 'nets' && this.gear[id])) return false;
    this.cash -= x.cost;
    if (id === 'nets') this.nets += NET.pack;
    else this.gear[id] = true;
    return true;
  }

  /** 逛到離 p 差不多 m 公尺的路點 */
  private spot(p: ArrayLike<number>, m: number): number {
    const d = this.nav.spots().map((c) => ({ c, d: Math.abs(dist(this.nav.mid(c), p) - m * (0.5 + this.rand())) })).sort((a, b) => a.d - b.d);
    return (d[Math.floor(this.rand() * 3)] ?? d[0]).c;
  }
  /** p（洞、垃圾）附近 m 公尺內隨便一格走得到的 */
  private around(p: ArrayLike<number>, m: number): number {
    const from = this.nav.flow(this.nav.near(p));
    for (let k = 0; k < 24; k++) {
      const a = this.rand() * Math.PI * 2;
      const r = 1 + this.rand() * (m - 1);
      const c = this.nav.cell([p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r]);
      if (from[c] < m * 18) return c;
    }
    return this.nav.near(p);
  }
  private spawn(h: number): Rat {
    const hole = this.holes[h];
    const kind: RatKind = this.rand() < (this.round === 0 ? 0.25 : 0.38) ? 'roof' : 'sewer';
    const rat: Rat = {
      id: ++this.ids,
      kind,
      hp: RATS[kind].hp,
      p: [hole.p[0] + hole.n[0] * 0.1, hole.p[1] + hole.n[1] * 0.1],
      z: 0,
      dir: [hole.n[0], hole.n[1]],
      climb: 0,
      mode: 'out',
      wait: 0.7,
      goal: { cell: this.nav.near(hole.p), what: 'spot', i: 0 },
      home: h,
      pipe: null,
      scare: 0,
      wet: 0,
      speed: 0,
      size: 0,
      calm: 2,
      stop: 0.7,
    };
    this.rats.push(rat);
    this.events.push({ type: 'spawn', rat });
    return rat;
  }
  /** 決定接下來去哪 */
  private think(r: Rat, after?: 'eat' | 'pipe'): void {
    r.mode = 'go';
    r.stop = 0.7;
    const far = (p: ArrayLike<number>): number => dist(r.p, p);
    const food = this.trash.filter((t) => !t.done);
    if (r.kind === 'roof' && after !== 'pipe' && this.rand() < 0.65) {
      const near = this.routes.map((q, i) => ({ i, d: Math.min(far(q.pts[0]), far(q.pts[5])) })).filter((q) => q.d < 60).sort((a, b) => a.d - b.d);
      const q = near[this.rand() < 0.7 ? 0 : 1] ?? near[0];
      if (q) {
        const e = this.routes[q.i].ends;
        const back = far(this.routes[q.i].pts[5]) < far(this.routes[q.i].pts[0]);
        r.goal = { cell: e[back ? 1 : 0], what: 'pipe', i: q.i };
        r.pipe = { i: q.i, s: back ? this.routes[q.i].len[5] : 0, back, rest: 0 };
        return;
      }
    }
    r.pipe = null;
    if (food.length && after !== 'eat' && this.rand() < 0.75) {
      const t = food.sort((a, b) => far(a.p) - far(b.p))[this.rand() < 0.75 ? 0 : food.length - 1];
      r.goal = { cell: this.nav.near([t.p[0] + t.n[0] * 0.5, t.p[1] + t.n[1] * 0.5]), what: 'trash', i: this.trash.indexOf(t) };
      r.stop = 0.8 + this.rand() * 1.2;
      return;
    }
    const open = this.holes.map((h, i) => ({ h, i })).filter((x) => !x.h.done);
    if (open.length && this.rand() < 0.4) {
      const o = open.find((x) => x.i === r.home) ?? open[Math.floor(this.rand() * open.length)];
      r.goal = { cell: this.nav.near([o.h.p[0] + o.h.n[0] * 0.8, o.h.p[1] + o.h.n[1] * 0.8]), what: 'hole', i: o.i };
      return;
    }
    r.goal = { cell: this.spot(r.p, 20), what: 'spot', i: 0 };
  }

  /** 往前 dt 秒；you 你在哪，doing：正按著的動作（放開就從頭來） */
  step(dt: number, you: P2, doing: { kind: 'hole' | 'trash'; i: number } | null): void {
    if (this.phase !== 'play') return;
    this.clock += dt;
    this.act(dt, you, doing);
    for (const [i, h] of this.holes.entries()) {
      if (h.done || (this.work?.kind === 'hole' && this.work.i === i)) continue;
      const smell = this.trash.some((t) => !t.done && dist(t.p, h.p) < 28);
      h.next -= smell ? dt / TRASH_RUSH : dt;
      if (h.next > 0) continue;
      h.next = ROUND_EVERY[this.round] * (0.8 + this.rand() * 0.4);
      if (this.rats.length < MAX_RATS) this.spawn(i);
    }
    for (const r of [...this.rats]) this.moveRat(r, dt, you);
    this.peak = Math.max(this.peak, this.rats.length);
    if (!this.openHoles && this.rats.length <= this.allowed) this.end(true);
    else if (this.clock >= ROUND_S) this.end(false);
  }
  private end(ok: boolean): void {
    this.clock = Math.min(this.clock, ROUND_S);
    this.banked += this.roundPoints(ok);
    this.log.push({ t: Math.ceil(this.clock * 10), ok: ok ? 1 : 0, e: this.marks.join(',') });
    this.work = null;
    if (ok) this.cash += PAY.clear;
    this.phase = !ok ? 'lost' : this.round === ROUNDS - 1 ? 'done' : 'won';
    this.events.push({ type: ok ? 'won' : 'lost', round: this.round });
  }

  /** 你旁邊可以動手的：最近的洞、垃圾 */
  reach(you: P2): { kind: 'hole' | 'trash'; i: number } | null {
    let best: { kind: 'hole' | 'trash'; i: number } | null = null;
    let bd = REACH_M;
    for (const [kind, list] of [['hole', this.holes], ['trash', this.trash]] as const)
      for (const [i, x] of list.entries()) {
        const d = dist(x.p, you);
        if (!x.done && d < bd) [best, bd] = [{ kind, i }, d];
      }
    return best;
  }
  private act(dt: number, you: P2, doing: { kind: 'hole' | 'trash'; i: number } | null): void {
    const target = doing && (doing.kind === 'hole' ? this.holes : this.trash)[doing.i];
    if (!doing || !target || target.done || dist(target.p, you) > REACH_M + 0.3) {
      this.work = null;
      return;
    }
    if (this.work?.kind !== doing.kind || this.work.i !== doing.i) {
      this.work = { ...doing, t: 0 };
      // 附近的老鼠衝過來咬鐵網（最多兩隻）
      if (doing.kind === 'hole') this.rush(doing.i);
    }
    this.work.t += dt;
    if (doing.kind === 'hole' && Math.floor(this.work.t) !== Math.floor(this.work.t - dt)) this.rush(doing.i);
    if (this.work.t < (doing.kind === 'hole' ? this.sealTime : BAG_S)) return;
    target.done = true;
    this.work = null;
    this.mark(doing.kind === 'hole' ? 'h' : 'g', target.i);
    this.cash += doing.kind === 'hole' ? PAY.hole : PAY.trash;
    this.events.push(doing.kind === 'hole' ? { type: 'sealed', hole: doing.i } : { type: 'bagged', trash: doing.i });
  }
  private rush(h: number): void {
    const { p, n } = this.holes[h];
    const busy = this.rats.filter((r) => r.mode === 'rush').length;
    const near = this.rats.filter((r) => r.mode === 'go' && r.z < 0.1 && r.calm <= 0 && dist(r.p, p) < 16).sort((a, b) => dist(a.p, p) - dist(b.p, p));
    for (const r of near.slice(0, Math.max(0, 2 - busy))) {
      r.mode = 'rush';
      r.pipe = null;
      r.goal = { cell: this.nav.near([p[0] + n[0] * 0.8, p[1] + n[1] * 0.8]), what: 'hole', i: h };
    }
  }
  private mark(c: string, i?: number): void {
    this.marks.push(`${Math.floor(this.clock * 10)}${c}${i ?? ''}`);
  }

  private moveRat(r: Rat, dt: number, you: P2): void {
    const spec = RATS[r.kind];
    r.scare = Math.max(0, r.scare - dt);
    r.wet = Math.max(0, r.wet - dt);
    r.calm = Math.max(0, r.calm - dt);
    const v = (r.scare > 0 || r.mode === 'rush' ? spec.run : spec.walk) * (r.wet > 0 ? 0.55 : 1);
    r.speed = 0;
    if (r.mode === 'out') {
      r.wait -= dt;
      r.size = Math.min(1, 1 - r.wait / 0.7);
      r.p = [r.p[0] + r.dir[0] * dt * 1.2, r.p[1] + r.dir[1] * dt * 1.2];
      r.speed = 1.2;
      if (r.wait <= 0) {
        r.size = 1;
        this.think(r);
      }
      return;
    }
    if (r.mode === 'in') {
      r.wait -= dt;
      r.size = Math.max(0, r.wait / 0.4);
      const h = this.holes[r.goal.i];
      r.p = [r.p[0] + (h.p[0] - r.p[0]) * dt * 6, r.p[1] + (h.p[1] - r.p[1]) * dt * 6];
      r.speed = 1;
      if (r.wait <= 0) this.remove(r, 'gone');
      return;
    }
    if (r.mode === 'pipe') return this.onPipe(r, dt, v);
    // 你靠太近：嚇到跑走（正在衝過去咬的不怕）
    if (r.mode !== 'rush' && dist(r.p, you) < 2.6 && r.scare <= 0) {
      r.scare = 1.6;
      const away: P2 = [r.p[0] * 2 - you[0], r.p[1] * 2 - you[1]];
      r.goal = { cell: this.spot([r.p[0] + (away[0] - r.p[0]) * 5, r.p[1] + (away[1] - r.p[1]) * 5], 4), what: 'spot', i: 0 };
      r.mode = 'go';
    }
    if (r.mode === 'eat') {
      r.wait -= dt;
      if (r.wait <= 0 || this.trash[r.goal.i]?.done) this.think(r, 'eat');
      return;
    }
    const to = this.nav.next(r.p, r.goal.cell);
    const d = dist(r.p, to);
    if (d > 0.02) {
      const want: P2 = [(to[0] - r.p[0]) / d, (to[1] - r.p[1]) / d];
      // 轉彎順一點，跑的時候左右晃一點點
      const k = Math.min(1, dt * 9);
      const wob = Math.sin(this.clock * 7 + r.id * 2.1) * 0.12;
      const x = r.dir[0] + (want[0] - want[1] * wob - r.dir[0]) * k;
      const y = r.dir[1] + (want[1] + want[0] * wob - r.dir[1]) * k;
      const l = Math.hypot(x, y) || 1;
      r.dir = [x / l, y / l];
      const go = Math.min(v * dt, d + 0.3);
      const q: P2 = [r.p[0] + r.dir[0] * go, r.p[1] + r.dir[1] * go];
      const c = this.nav.cell(q);
      // 轉太大彎會切到牆角：直接朝下一格走
      r.p = this.nav.free(c % this.nav.w, Math.floor(c / this.nav.w)) ? q : [r.p[0] + want[0] * Math.min(go, d), r.p[1] + want[1] * Math.min(go, d)];
      r.speed = v;
    }
    if (dist(r.p, this.nav.mid(r.goal.cell)) > (r.mode === 'rush' ? 0.7 : r.stop)) return;
    const h = this.holes[r.goal.i];
    if (r.mode === 'rush') {
      if (this.work?.kind === 'hole' && this.work.i === r.goal.i) {
        this.work.t = Math.max(0, this.work.t - BITE_S);
        this.events.push({ type: 'bite', hole: r.goal.i });
      }
      r.calm = 6;
      r.scare = 1.5;
      r.goal = { cell: this.spot(r.p, 14), what: 'spot', i: 0 };
      r.mode = 'go';
    } else if (r.goal.what === 'trash' && !this.trash[r.goal.i].done) {
      r.mode = 'eat';
      r.wait = 3 + this.rand() * 3;
      const t = this.trash[r.goal.i].p;
      const l = dist(r.p, t) || 1;
      r.dir = [(t[0] - r.p[0]) / l, (t[1] - r.p[1]) / l];
    } else if (r.goal.what === 'hole' && !h.done && !(this.work?.kind === 'hole' && this.work.i === r.goal.i)) {
      r.mode = 'in';
      r.wait = 0.4;
      r.dir = [-h.n[0], -h.n[1]];
    } else if (r.goal.what === 'pipe' && r.pipe) {
      r.mode = 'pipe';
      this.onPipe(r, 0, v);
    } else this.think(r);
  }
  private onPipe(r: Rat, dt: number, v: number): void {
    const q = r.pipe!;
    const { pts, len } = this.routes[q.i];
    const total = len[5];
    const half = (len[2] + len[3]) / 2;
    if (q.rest > 0) q.rest = r.scare > 0 ? 0 : q.rest - dt;
    else {
      const was = q.s;
      q.s = Math.max(0, Math.min(total, q.s + (q.back ? -1 : 1) * v * dt));
      r.speed = dt ? v : 0;
      // 爬到中間停下來看看
      if ((was < half) !== (q.s < half) && r.scare <= 0) q.rest = 1 + this.rand() * 1.8;
    }
    let k = 1;
    while (k < 5 && len[k] < q.s) k++;
    const f = (q.s - len[k - 1]) / (len[k] - len[k - 1] || 1);
    const [a, b] = [pts[k - 1], pts[k]];
    r.p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    r.z = a[2] + (b[2] - a[2]) * f;
    const sg = q.back ? -1 : 1;
    const [dx, dy, dz] = [(b[0] - a[0]) * sg, (b[1] - a[1]) * sg, (b[2] - a[2]) * sg];
    r.climb = Math.abs(dz) > Math.hypot(dx, dy) ? Math.sign(dz) : 0;
    const l = Math.hypot(dx, dy);
    const [, , , , nx, ny] = this.stage.pipes[q.i];
    // 直的時候背對牆（畫的時候照 climb 立起來）
    r.dir = r.climb ? [nx, ny] : [dx / (l || 1), dy / (l || 1)];
    if (dt && (q.back ? q.s <= 0 : q.s >= total)) {
      r.z = 0;
      r.climb = 0;
      r.pipe = null;
      this.think(r, 'pipe');
    }
  }
  private remove(r: Rat, type: 'gone' | 'caught', points = 0): void {
    this.rats = this.rats.filter((x) => x !== r);
    this.events.push(type === 'caught' ? { type, rat: r, points } : { type, rat: r });
  }
  private caught(r: Rat): void {
    const before = this.roundPoints(false);
    this.count[r.kind]++;
    this.mark(r.kind === 'sewer' ? 's' : 'r');
    if (this.count.sewer + this.count.roof <= RATS_COUNTED) this.cash += PAY[r.kind];
    this.remove(r, 'caught', this.roundPoints(false) - before);
  }

  /** 從 o 往 d 射出去碰到牆、地上多遠（公尺，最多 range） */
  cast(o: P3, d: P3, range: number): number {
    const ground = d[2] < 0 ? o[2] / -d[2] : Infinity;
    const most = Math.min(range, ground);
    for (let t = 0.4; t < most; t += 0.4) if (this.world.solid([o[0] + d[0] * t, o[1] + d[1] * t], o[2] + d[2] * t)) return t;
    return most;
  }
  /** 準星對著的老鼠（寬 widen 倍）：身體中間離這條線多近 */
  aimed(o: P3, d: P3, range: number, widen = 1): Rat | null {
    let [best, bt]: [Rat | null, number] = [null, Infinity];
    for (const r of this.rats) {
      if (r.mode === 'in' || r.size < 0.3) continue;
      const q: P3 = [r.p[0] - o[0], r.p[1] - o[1], r.z + 0.14 - o[2]];
      const t = q[0] * d[0] + q[1] * d[1] + q[2] * d[2];
      if (t < 0.3 || t > range || t > bt) continue;
      const off = Math.hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t);
      if (off > (HIT_R + t * HIT_WIDEN) * widen || !this.world.sees(o, [r.p[0], r.p[1], r.z + 0.14])) continue;
      [best, bt] = [r, t];
    }
    return best;
  }
  /** 噴一下水：打到誰、噴多遠 */
  spray(o: P3, d: P3): { rat: Rat | null; far: number } {
    const rat = this.aimed(o, d, WATER.range);
    if (!rat) {
      const far = this.cast(o, d, WATER.range);
      // 水花濺到旁邊：附近的嚇跑
      const at = [o[0] + d[0] * far, o[1] + d[1] * far];
      for (const r of this.rats) if (r.z < 0.1 && dist(r.p, at) < 1.4) r.scare = Math.max(r.scare, 1.2);
      return { rat: null, far };
    }
    rat.hp -= this.gear.jet ? 2 : 1;
    rat.wet = 0.5;
    rat.scare = 1.6;
    if (rat.mode === 'eat') this.think(rat, 'eat');
    if (rat.hp <= 0) this.caught(rat);
    else this.events.push({ type: 'hit', rat });
    return { rat, far: dist(rat.p, o) };
  }
  /** 射一張網子：落在哪、罩住幾隻 */
  net(o: P3, d: P3): { at: P3; n: number } {
    const hit = this.aimed(o, d, NET.range, 1.6);
    const far = hit ? dist(hit.p, o) : this.cast(o, d, NET.range);
    const at: P3 = hit ? [hit.p[0], hit.p[1], hit.z] : [o[0] + d[0] * far, o[1] + d[1] * far, Math.max(0, o[2] + d[2] * far)];
    const inside = this.rats.filter((r) => r.mode !== 'in' && Math.hypot(r.p[0] - at[0], r.p[1] - at[1], r.z - at[2]) < NET.radius);
    for (const r of inside) this.caught(r);
    return { at, n: inside.length };
  }
}
