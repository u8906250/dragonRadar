/**
 * 國館裡的動物（2026-12-21 使用者說「幫我在國館裡面隨機草地放10隻黑冠麻鷺 然後翠湖幫我畫一些魚跟烏龜 烏龜可以走到岸邊 不要太遠」）。
 * 這裡只算牠們在哪、在做什麼（純函式，可以測）；畫在 park-wildlife3d.ts。地球、汪星的國館都有（真的國館也有這些動物），雷達上不畫。
 *
 * - 黑冠麻鷺 HERONS 隻：一開始隨機散在草地上（花台不算），大多站著不動，偶爾慢慢走幾步（頭一伸一縮）、低頭啄地上的蚯蚓、伸長脖子警戒；
 *   你走到 HERON_ALERT_M 內伸長脖子盯著你，再近（HERON_SHY_M）慢慢走開；都待在原本那塊草地裡
 * - 翠湖的魚（錦鯉）FISH 條：在水裡慢慢游、轉彎，不碰岸和小島；你站在湖邊會游過來
 * - 翠湖的烏龜 TURTLES 隻：在水裡游（殼露出水面），有時候游到岸邊或小島邊爬上去，離水邊最多 TURTLE_BANK_M 公尺，曬一陣子太陽再爬回水裡；
 *   你走近（TURTLE_SHY_M）牠會趕快滑回水裡
 *
 * 座標是公尺 [東, 北]；方向是度（0 北、順時針）
 */
export type Pt = [number, number];

export const HERONS = 10;
export const FISH = 30;
export const TURTLES = 5;
export const HERON_ALERT_M = 3.2;
export const HERON_SHY_M = 1.7;
export const TURTLE_BANK_M = 0.9;
export const TURTLE_SHY_M = 2.4;
/** 魚、烏龜離岸、小島至少多遠（公尺） */
const FISH_EDGE_M = 0.7;
const TURTLE_EDGE_M = 0.45;
/** 你站在湖邊時，多遠以內的魚會游過來 */
const FISH_CALL_M = 25;
const LAKE_CELL = 0.4;

export interface WildLand {
  /** 草地（不含花台） */
  lawns: Pt[][];
  /** 翠湖：外框、小島 */
  lake: { outer: Pt[]; islands: Pt[][] };
  /** 岸上烏龜站得住（人走得到的地方，或小島上） */
  bankOk: (p: Pt) => boolean;
  /** 麻鷺站不了的地方（樹幹） */
  blocked?: (p: Pt) => boolean;
}

// ---- 幾何
export function inRing([x, y]: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const segDist = (p: Pt, a: Pt, b: Pt): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};
export function ringDist(p: Pt, r: Pt[]): number {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(p, r[i], r[(i + 1) % r.length]));
  return d;
}
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** 從 a 往 b 是幾度（0 北、順時針） */
export const bearing = (a: Pt, b: Pt): number => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
const dirOf = (deg: number): Pt => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
const wrap = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
/** 從 h 轉向 want，最多轉 max 度 */
const turnTo = (h: number, want: number, max: number): number => h + Math.max(-max, Math.min(max, wrap(want - h)));
const area = (r: Pt[]): number => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [a, b] = [r[i], r[(i + 1) % r.length]];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
};
const boxOf = (r: Pt[]): [number, number, number, number] => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];

/** 翠湖的水裡（不在小島上），離岸、小島至少 m 公尺 */
export function inLake(lake: WildLand['lake'], p: Pt, m = 0): boolean {
  if (!inRing(p, lake.outer) || lake.islands.some((i) => inRing(p, i))) return false;
  return m <= 0 || (ringDist(p, lake.outer) >= m && lake.islands.every((i) => ringDist(p, i) >= m));
}
/** 從 a 直直走到 b，一路（每 0.4 公尺看一次）都符合 ok */
const clearPath = (a: Pt, b: Pt, ok: (p: Pt) => boolean): boolean => {
  const n = Math.max(1, Math.ceil(dist(a, b) / 0.4));
  for (let k = 1; k <= n; k++) if (!ok([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])) return false;
  return true;
};

// ---- 黑冠麻鷺
export type HeronDo = 'stand' | 'walk' | 'peck' | 'alert';
export interface Heron {
  at: Pt;
  /** 面向（度） */
  head: number;
  lawn: number;
  do: HeronDo;
  /** 這個動作做了幾秒、要做幾秒 */
  t: number;
  dur: number;
  to: Pt | null;
  /** 走路的步伐（0～1 一步） */
  step: number;
  /** 脖子伸多長（0 縮著，1 伸長）、低頭啄（0～1） */
  neck: number;
  peck: number;
  /** 亞成鳥（灰褐色帶白點）；成鳥是紅褐色、黑頭頂 */
  young: boolean;
  /** 嚇到在躲你：走快一點 */
  shy: boolean;
}
// ---- 魚
export interface Fish {
  at: Pt;
  head: number;
  to: Pt;
  speed: number;
  /** 多長（公尺）、多深（0 貼著水面，1 比較深：顏色混比較多水的藍） */
  len: number;
  deep: number;
  /** 花色：0 橘紅、1 白底紅斑、2 黃金、3 黑、4 白底橘斑、5 灰褐（一般的魚） */
  coat: number;
  /** 尾巴擺動（弧度用） */
  wag: number;
}
// ---- 烏龜
export type TurtleDo = 'swim' | 'climb' | 'walk' | 'bask' | 'back' | 'dive';
export interface Turtle {
  at: Pt;
  head: number;
  do: TurtleDo;
  t: number;
  dur: number;
  to: Pt;
  /** 上岸的地方：水裡那一點、岸邊、岸上（離水邊最多 TURTLE_BANK_M） */
  shore: { water: Pt; edge: Pt; bank: Pt } | null;
  /** 0 在水裡（殼露出水面），1 在岸上 */
  up: number;
  /** 頭伸出來多少（0～1） */
  neck: number;
  len: number;
  /** 0 紅耳龜、1 斑龜 */
  kind: number;
  hurry: boolean;
}

export class Wildlife {
  readonly herons: Heron[] = [];
  readonly fish: Fish[] = [];
  readonly turtles: Turtle[] = [];
  private readonly lawnBoxes: Array<[number, number, number, number]>;
  private readonly lakeBox: [number, number, number, number];
  /** 翠湖每一格（LAKE_CELL 公尺）中間離岸、小島多遠（在水外是負的）：用到才算、記住（魚、烏龜每一格都要問） */
  private readonly lakeCells = new Map<number, number>();
  constructor(
    private readonly land: WildLand,
    public rand: () => number = Math.random,
    counts: { herons?: number; fish?: number; turtles?: number } = {},
  ) {
    this.lawnBoxes = land.lawns.map(boxOf);
    this.lakeBox = boxOf(land.lake.outer);
    // 麻鷺：照草地大小挑一塊（太小的不去），在裡面挑一點
    const big = land.lawns.map((r, i) => ({ i, a: area(r) })).filter((x) => x.a >= 40);
    const total = big.reduce((s, x) => s + x.a, 0);
    for (let k = 0; k < (counts.herons ?? HERONS) && big.length; k++) {
      let u = this.rand() * total;
      const lawn = (big.find((x) => (u -= x.a) <= 0) ?? big[big.length - 1]).i;
      const at = this.onLawn(lawn, null, 0, 0) ?? land.lawns[lawn][0];
      this.herons.push({ at, head: this.rand() * 360, lawn, do: 'stand', t: 0, dur: 2 + this.rand() * 22, to: null, step: 0, neck: 0, peck: 0, young: k % 3 === 2, shy: false });
    }
    for (let k = 0; k < (counts.fish ?? FISH); k++) {
      const at = this.inWater(FISH_EDGE_M) ?? land.lake.outer[0];
      this.fish.push({ at, head: this.rand() * 360, to: at, speed: 0.12 + this.rand() * 0.16, len: 0.32 + this.rand() * 0.28, deep: this.rand(), coat: k % 6, wag: this.rand() * 6 });
    }
    for (let k = 0; k < (counts.turtles ?? TURTLES); k++) {
      const at = this.inWater(TURTLE_EDGE_M) ?? land.lake.outer[0];
      this.turtles.push({ at, head: this.rand() * 360, do: 'swim', t: 0, dur: 10 + this.rand() * 60, to: at, shore: null, up: 0, neck: 0.6, len: 0.2 + this.rand() * 0.08, kind: k % 2, hurry: false });
    }
  }

  /** 草地 lawn 裡的一點（離 from near～far 公尺、走過去一路都在草地上；沒給 from 就隨便一點） */
  private onLawn(lawn: number, from: Pt | null, near: number, far: number, away?: Pt): Pt | null {
    const r = this.land.lawns[lawn];
    const b = this.lawnBoxes[lawn];
    const ok = (p: Pt): boolean => inRing(p, r) && ringDist(p, r) > 0.4 && !this.land.blocked?.(p);
    for (let k = 0; k < 40; k++) {
      let p: Pt;
      if (from) {
        const d = near + this.rand() * (far - near);
        const a = away ? bearing(away, from) + (this.rand() - 0.5) * 120 : this.rand() * 360;
        const v = dirOf(a);
        p = [from[0] + v[0] * d, from[1] + v[1] * d];
      } else p = [b[0] + this.rand() * (b[2] - b[0]), b[1] + this.rand() * (b[3] - b[1])];
      if (ok(p) && (!from || clearPath(from, p, (q) => inRing(q, r)))) return p;
    }
    return null;
  }
  /** 水裡、離岸和小島至少 m 公尺（照格子估，保守一點） */
  private wet(p: Pt, m: number): boolean {
    const [i, j] = [Math.floor(p[0] / LAKE_CELL), Math.floor(p[1] / LAKE_CELL)];
    const k = (i + 20000) * 40000 + (j + 20000);
    let d = this.lakeCells.get(k);
    if (d === undefined) {
      const c: Pt = [(i + 0.5) * LAKE_CELL, (j + 0.5) * LAKE_CELL];
      const lake = this.land.lake;
      const e = Math.min(ringDist(c, lake.outer), ...lake.islands.map((r) => ringDist(c, r)));
      d = inLake(lake, c) ? e : -e;
      this.lakeCells.set(k, d);
    }
    return d - LAKE_CELL * 0.71 >= m;
  }
  /** 水裡隨便一點（離岸、小島至少 m 公尺） */
  private inWater(m: number): Pt | null {
    const b = this.lakeBox;
    for (let k = 0; k < 200; k++) {
      const p: Pt = [b[0] + this.rand() * (b[2] - b[0]), b[1] + this.rand() * (b[3] - b[1])];
      if (inLake(this.land.lake, p, m)) return p;
    }
    return null;
  }
  /** 從 from 游得過去的水裡一點（near 有給：在那附近） */
  private swimTo(from: Pt, m: number, near?: Pt, r = 3): Pt | null {
    for (let k = 0; k < 30; k++) {
      let p: Pt | null;
      if (near) {
        const v = dirOf(this.rand() * 360);
        const d = this.rand() * r;
        p = [near[0] + v[0] * d, near[1] + v[1] * d];
        if (!inLake(this.land.lake, p, m)) continue;
      } else p = this.inWater(m);
      if (p && clearPath(from, p, (q) => this.wet(q, m * 0.6))) return p;
    }
    return null;
  }
  /** 上岸的地方：岸邊（外框或小島）隨便一段，從那裡往水外 0.3～TURTLE_BANK_M 公尺是岸上站得住的地方 */
  private pickShore(from: Pt): Turtle['shore'] {
    const rings = [this.land.lake.outer, ...this.land.lake.islands];
    for (let k = 0; k < 40; k++) {
      const r = rings[Math.floor(this.rand() * rings.length)];
      const i = Math.floor(this.rand() * r.length);
      const [a, b] = [r[i], r[(i + 1) % r.length]];
      const l = dist(a, b);
      if (l < 0.6) continue;
      const t = 0.2 + this.rand() * 0.6;
      const e: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      // 往水外的方向
      let n: Pt = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      const probe: Pt = [e[0] + n[0] * 0.2, e[1] + n[1] * 0.2];
      if (inLake(this.land.lake, probe)) n = [-n[0], -n[1]];
      const water: Pt = [e[0] - n[0] * 0.4, e[1] - n[1] * 0.4];
      const out = 0.3 + this.rand() * (TURTLE_BANK_M - 0.3);
      const bank: Pt = [e[0] + n[0] * out, e[1] + n[1] * out];
      const edge: Pt = [e[0] + n[0] * 0.12, e[1] + n[1] * 0.12];
      if (!inLake(this.land.lake, water, 0.2) || !this.land.bankOk(edge) || !this.land.bankOk(bank) || !clearPath(edge, bank, this.land.bankOk)) continue;
      if (!clearPath(from, water, (q) => inLake(this.land.lake, q, 0.15))) continue;
      return { water, edge, bank };
    }
    return null;
  }

  /** 往前走 dt 秒；you 是你站在哪（沒有就不管你），others 是其他會嚇到麻鷺、烏龜的（小法） */
  step(dt: number, you: Pt | null, others: Pt[] = []): void {
    const all = you ? [you, ...others] : others;
    const nearest = (p: Pt): Pt | null => {
      let [best, d] = [null as Pt | null, Infinity];
      for (const q of all) if (dist(p, q) < d) [best, d] = [q, dist(p, q)];
      return best;
    };
    for (const h of this.herons) this.heron(h, dt, nearest(h.at));
    for (const f of this.fish) this.swim(f, dt, you);
    for (const t of this.turtles) this.turtle(t, dt, nearest(t.at));
  }

  private heron(h: Heron, dt: number, you: Pt | null): void {
    h.t += dt;
    const near = you ? dist(you, h.at) : Infinity;
    // 你太近：伸長脖子看著你，再近就走開
    if (near < HERON_SHY_M && !(h.do === 'walk' && h.shy)) {
      const to = this.onLawn(h.lawn, h.at, 1.8, 3.2, you!);
      if (to) Object.assign(h, { do: 'walk', t: 0, dur: 30, to, shy: true });
    } else if (near < HERON_ALERT_M && h.do !== 'walk' && h.do !== 'alert') Object.assign(h, { do: 'alert', t: 0, dur: 2 + this.rand() * 3 });
    switch (h.do) {
      case 'stand':
        h.neck += (0 - h.neck) * (1 - Math.exp(-dt * 2));
        h.peck += (0 - h.peck) * (1 - Math.exp(-dt * 4));
        if (h.t >= h.dur) this.nextHeron(h);
        break;
      case 'alert': {
        h.neck += (1 - h.neck) * (1 - Math.exp(-dt * 3));
        if (you && near < HERON_ALERT_M) h.head = turnTo(h.head, bearing(h.at, you), 40 * dt);
        if (h.t >= h.dur && near >= HERON_ALERT_M) Object.assign(h, { do: 'stand', t: 0, dur: 4 + this.rand() * 12 });
        else if (h.t >= h.dur) h.t = 0;
        break;
      }
      case 'peck': {
        // 很快低頭啄下去、慢慢抬起來
        const k = h.t / h.dur;
        h.peck = k < 0.3 ? k / 0.3 : Math.max(0, 1 - (k - 0.3) / 0.7);
        h.neck += (0.4 - h.neck) * (1 - Math.exp(-dt * 4));
        if (h.t >= h.dur) Object.assign(h, { do: 'stand', t: 0, dur: 5 + this.rand() * 18, peck: 0 });
        break;
      }
      case 'walk': {
        const to = h.to!;
        const want = bearing(h.at, to);
        h.head = turnTo(h.head, want, (h.shy ? 160 : 90) * dt);
        h.neck += ((h.shy ? 0.8 : 0.25) - h.neck) * (1 - Math.exp(-dt * 3));
        h.peck *= Math.exp(-dt * 4);
        // 轉過去了才走
        if (Math.abs(wrap(want - h.head)) < 35) {
          const v = (h.shy ? 0.42 : 0.2) * dt;
          const d = dist(h.at, to);
          const m = Math.min(d, v);
          const u = dirOf(want);
          h.at = [h.at[0] + u[0] * m, h.at[1] + u[1] * m];
          h.step = (h.step + m / 0.11) % 1;
          if (d - m < 0.02) {
            const shy = h.shy;
            h.shy = false;
            if (shy) Object.assign(h, { do: 'alert', t: 0, dur: 2 + this.rand() * 2 });
            else if (this.rand() < 0.5) Object.assign(h, { do: 'peck', t: 0, dur: 1.2 + this.rand() * 0.5 });
            else Object.assign(h, { do: 'stand', t: 0, dur: 6 + this.rand() * 20 });
          }
        }
        if (h.t > 40) Object.assign(h, { do: 'stand', t: 0, dur: 5, shy: false });
        break;
      }
    }
  }
  private nextHeron(h: Heron): void {
    const r = this.rand();
    if (r < 0.5) {
      const to = this.onLawn(h.lawn, h.at, 1.2, 4.5);
      if (to) return void Object.assign(h, { do: 'walk', t: 0, dur: 30, to });
    }
    if (r < 0.8) return void Object.assign(h, { do: 'peck', t: 0, dur: 1.2 + this.rand() * 0.5 });
    Object.assign(h, { do: 'alert', t: 0, dur: 1.5 + this.rand() * 3 });
  }

  /** 你站在湖邊、橋上、小島上：水裡離你最近、離岸夠遠的一點（沒有是 null） */
  private shoreNear(you: Pt | null): Pt | null {
    if (!you || (!inRing(you, this.land.lake.outer) && ringDist(you, this.land.lake.outer) > 2.5)) return null;
    // 在橋上：橋底下看不到，從橋邊外面開始找
    for (let d = inRing(you, this.land.lake.outer) ? 1.8 : 0.8; d < 3.6; d += 0.3)
      for (let k = 0; k < 12; k++) {
        const v = dirOf(k * 30);
        const p: Pt = [you[0] + v[0] * d, you[1] + v[1] * d];
        if (inLake(this.land.lake, p, FISH_EDGE_M)) return p;
      }
    return null;
  }
  private swim(f: Fish, dt: number, you: Pt | null): void {
    f.wag += dt * (4 + f.speed * 10);
    const want = bearing(f.at, f.to);
    f.head = turnTo(f.head, want, 45 * dt);
    const v = dirOf(f.head);
    const s = f.speed * (Math.abs(wrap(want - f.head)) > 60 ? 0.5 : 1);
    const next: Pt = [f.at[0] + v[0] * s * dt, f.at[1] + v[1] * s * dt];
    // 前面快碰到岸、小島：換個地方游（原地轉）
    const ok = this.wet(next, FISH_EDGE_M * 0.4);
    if (ok) f.at = next;
    // 你站在湖邊：附近的魚大多游過來
    const call = this.shoreNear(you);
    if (call && f.to !== call && dist(f.to, call) > 1.5 && dist(call, f.at) < FISH_CALL_M && this.rand() < dt * 0.15) f.to = this.swimTo(f.at, FISH_EDGE_M, call, 1.2) ?? f.to;
    if (dist(f.at, f.to) < 0.5 || !ok) {
      const near = call && dist(call, f.at) < FISH_CALL_M && this.rand() < 0.7 ? call : undefined;
      f.to = this.swimTo(f.at, FISH_EDGE_M, near, near ? 1.2 : 3) ?? f.to;
      if (!near) f.speed = 0.12 + this.rand() * 0.16;
    }
  }

  private turtle(t: Turtle, dt: number, you: Pt | null): void {
    t.t += dt;
    const near = you ? dist(you, t.at) : Infinity;
    const onLand = t.do === 'walk' || t.do === 'bask';
    // 有人走近：趕快回水裡
    if (onLand && near < TURTLE_SHY_M && t.shore) Object.assign(t, { do: 'back', t: 0, hurry: true, to: t.shore.edge });
    const move = (to: Pt, v: number): boolean => {
      const want = bearing(t.at, to);
      t.head = turnTo(t.head, want, 70 * dt);
      const d = dist(t.at, to);
      if (Math.abs(wrap(want - t.head)) > 50 && d > 0.05) return false;
      const m = Math.min(d, v * dt);
      const u = dirOf(want);
      t.at = [t.at[0] + u[0] * m, t.at[1] + u[1] * m];
      return d - m < 0.02;
    };
    switch (t.do) {
      case 'swim': {
        t.neck += (0.6 - t.neck) * (1 - Math.exp(-dt * 2));
        if (move(t.to, 0.1) && !t.shore) t.to = this.swimTo(t.at, TURTLE_EDGE_M) ?? t.to;
        if (t.t >= t.dur && !t.shore) {
          const s = this.pickShore(t.at);
          if (s) Object.assign(t, { shore: s, to: s.water });
          else t.t = 0;
        }
        // 游到上岸的地方了：爬上去
        if (t.shore && dist(t.at, t.shore.water) < 0.03) Object.assign(t, { do: 'climb', t: 0, dur: 2.4 });
        else if (t.shore && t.to !== t.shore.water) t.to = t.shore.water;
        break;
      }
      case 'climb': {
        const s = t.shore!;
        t.head = turnTo(t.head, bearing(s.water, s.edge), 120 * dt);
        const k = Math.min(1, t.t / t.dur);
        t.at = [s.water[0] + (s.edge[0] - s.water[0]) * k, s.water[1] + (s.edge[1] - s.water[1]) * k];
        t.up = k;
        if (k >= 1) Object.assign(t, { do: 'walk', t: 0, to: s.bank });
        break;
      }
      case 'walk':
        if (move(t.to, 0.05)) Object.assign(t, { do: 'bask', t: 0, dur: 40 + this.rand() * 110 });
        break;
      case 'bask':
        // 曬太陽：頭伸長、不動
        t.neck += (1 - t.neck) * (1 - Math.exp(-dt * 1.5));
        if (t.t >= t.dur) Object.assign(t, { do: 'back', t: 0, to: t.shore!.edge });
        break;
      case 'back':
        t.neck += ((t.hurry ? 0.2 : 0.6) - t.neck) * (1 - Math.exp(-dt * 3));
        if (move(t.to, t.hurry ? 0.2 : 0.05)) Object.assign(t, { do: 'dive', t: 0, dur: t.hurry ? 0.7 : 1.2 });
        break;
      case 'dive': {
        const s = t.shore!;
        t.head = turnTo(t.head, bearing(s.edge, s.water), 200 * dt);
        const k = Math.min(1, t.t / t.dur);
        t.at = [s.edge[0] + (s.water[0] - s.edge[0]) * k, s.edge[1] + (s.water[1] - s.edge[1]) * k];
        t.up = 1 - k;
        if (k >= 1) Object.assign(t, { do: 'swim', t: 0, dur: 40 + this.rand() * 90, shore: null, hurry: false, to: this.swimTo(t.at, TURTLE_EDGE_M) ?? t.at });
        break;
      }
    }
  }
}
