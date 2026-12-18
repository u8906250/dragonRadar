/**
 * 餵了雞肉乾的小法跟著你走（2026-12-17 使用者說「雞肉乾可以拿去餵小法 餵食後 小法會跟你走 可以離開國館 直到你離開 小法才會回到國館」）。
 * 只算牠在哪、面向哪、在做什麼（公尺，[東, 北]；不碰畫面，測得到），姿勢照 dogs.ts 的 dogPose，畫在 park3d.ts。
 * - 先跑到你面前吃完雞肉乾；
 * - 自由探索（2026-12-18 使用者說「小法跟隨後 可以在附近範圍自由探索 直到我移動超過範圍才跟上」）：在你 ROAM_M 公尺內自己逛，
 *   跑去聞附近的東西（汽車、機車、路燈、樹…）、聞聞地上、停下來張望，偶爾回來坐在你面前看你，你站很久了牠找地方趴著休息；
 *   你在走的時候往你要去的方向逛（聞前面的東西、先跑到前面張望）；你走到離牠超過 ROAM_M 公尺，牠才跑過來跟上（在你斜前方），跟上了又去逛；
 * - 直直過不去的（牆、河、作品）照你走過的路跟上來；真的跟丟了（你瞬間移動、跳下去）從你旁邊出現；
 * - 好奇、愛探險（同一天使用者說帶出去要多一點對外界好奇、探險的個性）；
 * - 點牠（同一天使用者說加）：趴著的常常翻肚給你摸，其他時候有時候跑過來站起來把前腳搭在你腳上
 */
import { dogPose, isMoving, PAWS_AT, PAWS_MS, speedOf, type DogDo, type DogSeg } from './dogs';
import type { DogPose } from './dog';

type Pt = [number, number];

/** 一小步從 a 走到 b（腳現在在 z 高；NaN：直接放在 b，不管高低）：走得過去回傳 b 的地面多高，過不去（牆、水、太高）是 null */
export type PalStep = (a: Pt, b: Pt, z: number) => number | null;
/** at 附近 r 公尺內會想過去聞的東西（公尺，[東, 北]） */
export type PalThings = (at: Pt, r: number) => Pt[];
export interface PalYou {
  at: Pt;
  /** 腳底多高 */
  z: number;
  /** 看哪裡（弧度，0 是北、順時針） */
  yaw: number;
  /** 走多快（公尺／秒，[東, 北]） */
  vel: Pt;
}

/** 吃多久（毫秒） */
export const EAT_MS = 4200;
/** 你走的時候牠在你前面、旁邊多遠；停下來時在你面前多遠 */
const LEAD_M = 2.7;
const SIDE_M = 0.95;
const STAY_M = 2.3;
/** 離你多遠以上、卡住多久就從你旁邊出現 */
const LOST_M = 30;
const STUCK_S = 3;
/** 在高台旁邊等你：坐多久改趴著 */
const SIT_MS = 16_000;
/** 自由探索：離你超過幾公尺才跟上來；自己挑要去的地方離你幾公尺內（留一點空，不會一到就被叫回來） */
export const ROAM_M = 12;
const ROAM_PICK_M = 9;
/** 坐在你面前看你幾秒再去逛（最短～最長）；跟上來了幾秒再去逛；你站著的時候最久多久回來看你一次 */
const STAY_S: [number, number] = [3, 8];
const GO_S: [number, number] = [1.5, 4];
const CHECK_S = 30;
/** 你站多久以上，牠逛一逛會找地方趴著休息；趴多久 */
const REST_AFTER_S = 15;
const REST_MS: [number, number] = [9000, 20000];
/** 去聞多遠的東西（離牠）、聞多久 */
const SNIFF_R = 8;
const SNIFF_MS: [number, number] = [2500, 5000];
/** 點了趴著的翻肚多久（毫秒）、你在幾公尺內會跑過來搭腳 */
const BELLY_MS: [number, number] = [6500, 9000];
const PAWS_M = 4;

const DEG = Math.PI / 180;
const wrap = (d: number): number => ((((d % 360) + 540) % 360) - 180);
const len = (v: Pt): number => Math.hypot(v[0], v[1]);
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const headOf = (v: Pt): number => Math.atan2(v[0], v[1]) / DEG;
const dirOf = (deg: number): Pt => [Math.sin(deg * DEG), Math.cos(deg * DEG)];
const approach = (a: number, b: number, d: number): number => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));

/** come 跑過來吃、eat 吃、go 跟著你、stay 你停下來牠坐著看你、nose 自己跑去聞東西（或衝到前面張望）、hug 跑過來搭腳 */
type Mode = 'come' | 'eat' | 'go' | 'stay' | 'nose' | 'hug';

export class DogPal {
  mode: Mode = 'come';
  at: Pt;
  z: number;
  /** 面向哪（度） */
  heading: number;
  seg: DogSeg;
  /** 這個動作過了多久（毫秒；跑得快的腳步也快） */
  e = 0;
  /** 轉身：從哪個方向轉到哪個方向 */
  turn: [number, number] | null = null;
  private v = 0;
  private side: 1 | -1 = 1;
  private goal: Pt | null = null;
  /** 停下來時你在哪裡、看哪裡 */
  private anchor: Pt | null = null;
  private still = 0;
  /** 多久沒回來看你了（秒） */
  private sinceYou = 0;
  private stuck = 0;
  private planIn = 0;
  private look: number;
  /** 你走過的路（新的在後面） */
  private trail: Pt[] = [];
  private lastYou: Pt | null = null;
  /** 亂數（測試可以換） */
  rand: () => number = Math.random;
  /** 再過幾秒自己去逛；要去哪（站的地方、面向哪裡）、到了做什麼、做多久、走多快 */
  private curious = STAY_S[0];
  private target: { at: Pt; face: Pt | null; ms: number; how: DogDo; pace: number } | null = null;
  /** 走到逛的地方了（在聞、張望、趴著） */
  private there = false;
  /** 最近聞過的東西（不會一直聞同一個） */
  private sniffed: Pt[] = [];

  constructor(at: Pt, z: number, heading: number, from?: { seg: DogSeg; e: number; deg: number }) {
    [this.at, this.z, this.heading] = [[at[0], at[1]], z, heading];
    this.look = NaN;
    this.seg = { do: 'stand', from: [0, 0], to: [0, 0], start: 0, ms: 1e9, dir0: [1, 0], dir: [1, 0], ring: 0 };
    if (from) {
      // 從原本的姿勢（趴著、睡著）慢慢站起來
      this.seg.pose0 = dogPose(from.seg, from.e, from.deg);
      this.seg.rise = from.seg.do === 'sleep' || from.seg.do === 'lie' ? 1100 : 450;
    }
  }

  /** 吃到哪了（0～1；不是在吃是 null） */
  get eaten(): number | null {
    if (this.mode !== 'eat' || this.seg.do !== 'drink') return null;
    const t0 = this.seg.turn ? this.seg.turn[0] + this.seg.turn[1] : 0;
    return Math.max(0, Math.min(1, (this.e - t0 - 500) / (EAT_MS - 900)));
  }

  /** 換一個動作：從現在的姿勢慢慢變過去；to 是轉身面向哪（踏步轉） */
  private act(how: DogDo, more: Partial<DogSeg> = {}, to?: number): void {
    const rise = isMoving(this.seg.do) && isMoving(how) ? 160 : this.seg.do === 'lie' ? 500 : 300;
    const pose0 = dogPose(this.seg, this.e, this.turnDeg());
    const deg = to === undefined ? 0 : wrap(to - this.heading);
    this.turn = Math.abs(deg) > 8 ? [this.heading, this.heading + deg] : null;
    if (to !== undefined && !this.turn) this.heading = to;
    this.seg = {
      do: how, from: [0, 0], to: [0, 0], start: this.seg.start + 701, ms: 1e9, dir0: [1, 0], dir: [1, 0], ring: 0,
      tail0: this.seg.tail ?? 0, tail: how === 'lie' ? 1 : 0, pose0, rise,
      ...(this.turn ? { turn: [rise * 0.6, 300 + Math.abs(deg) * 5.3] as [number, number] } : {}),
      ...more,
    };
    this.e = 0;
  }
  private turnDeg = (): number => (this.turn ? wrap(this.turn[1] - this.turn[0]) : 0);

  /** 直直走過去走不走得到（每 0.3 公尺看一次）；走得到回傳那裡多高 */
  private clear(a: Pt, b: Pt, z: number, step: PalStep): number | null {
    const d = sub(b, a);
    const n = Math.max(1, Math.ceil(len(d) / 0.3));
    let p = a;
    let h: number | null = z;
    for (let i = 1; i <= n; i++) {
      const q: Pt = [a[0] + (d[0] * i) / n, a[1] + (d[1] * i) / n];
      h = step(p, q, h);
      if (h === null) return null;
      p = q;
    }
    return h;
  }

  /** 你旁邊（前後 f、左右 s 公尺，照 deg 的方向）從你那裡（你站在椅子上的話，從牠那裡）走得到的地方：照順序第一個 */
  private spot(you: PalYou, deg: number, tries: Pt[], step: PalStep): Pt | null {
    const [f, r] = [dirOf(deg), dirOf(deg + 90)];
    for (const [a, b] of tries) {
      const p: Pt = [you.at[0] + f[0] * a + r[0] * b, you.at[1] + f[1] * a + r[1] * b];
      if (this.clear(you.at, p, you.z, step) !== null || (len(sub(p, this.at)) < 8 && this.clear(this.at, p, this.z, step) !== null)) return p;
    }
    return null;
  }

  /** 從你旁邊出現（跟丟了、你瞬間移動了）：先試背後看不到的地方 */
  private reappear(you: PalYou, step: PalStep): boolean {
    const deg = you.yaw / DEG;
    const tries: Pt[] = [[-2.2, 0.8], [-2.2, -0.8], [-1.4, 0], [0, 1.2], [0, -1.2], [1.4, 0.6], [1.4, -0.6]];
    let p = this.spot(you, deg, tries, step);
    let z = p && (this.clear(you.at, p, you.z, step) ?? step(p, p, NaN));
    if (!p || z === null) {
      // 你站在高的地方（椅子、台子、作品上面）：在你旁邊的地上等你
      const [f, r] = [dirOf(deg), dirOf(deg + 90)];
      p = null;
      for (const [a, b] of [...tries, [2.4, 0], [-3.2, 0], [0, 2.6], [0, -2.6]] as Pt[]) {
        const q: Pt = [you.at[0] + f[0] * a + r[0] * b, you.at[1] + f[1] * a + r[1] * b];
        z = step(q, q, NaN);
        if (z !== null && Math.abs(z - you.z) < 6) {
          p = q;
          break;
        }
      }
    }
    if (!p || z === null) return false;
    this.z = z;
    [this.at, this.heading, this.v, this.stuck, this.goal, this.planIn] = [p, deg, 0, 0, null, 0];
    this.trail = [];
    this.reached = null;
    return true;
  }

  /** 一格（dt 秒） */
  step(dt: number, you: PalYou, step: PalStep, things?: PalThings): void {
    this.lastStep = step;
    const s = len(you.vel);
    if (!Number.isFinite(this.look)) this.look = you.yaw / DEG;
    // 你轉頭看別的地方一下下，牠不用跟著甩過去
    this.look += wrap(you.yaw / DEG - this.look) * (1 - Math.exp(-dt / 0.45));
    this.still = s < 0.15 ? this.still + dt : 0;
    const gone = this.lastYou ? len(sub(you.at, this.lastYou)) : 0;
    this.lastYou = [you.at[0], you.at[1]];
    const far = len(sub(you.at, this.at));
    if (gone > 8) this.trail = [];
    const last = this.trail[this.trail.length - 1];
    if (!last || len(sub(you.at, last)) > 0.6) this.trail.push([you.at[0], you.at[1]]);
    if (this.trail.length > 90) this.trail.shift();
    if ((gone > 8 || far > LOST_M || this.stuck > STUCK_S) && this.reappear(you, step) && (this.mode === 'stay' || this.mode === 'nose' || this.mode === 'hug')) this.follow();
    this.sinceYou += dt;
    // 自由探索：你離牠超過 ROAM_M 公尺才跟上來（在高台旁邊等你的照舊等）
    if (far > ROAM_M && (this.mode === 'nose' || (this.mode === 'stay' && !this.waiting))) this.follow();

    if (this.mode === 'eat') {
      this.advance(dt, 1);
      const t = (this.seg.turn ? this.seg.turn[0] + this.seg.turn[1] : 0) + EAT_MS;
      if (this.e >= t) {
        this.mode = 'stay';
        this.sit(you);
      }
      return;
    }
    // 坐在你面前看你一下、你在走的時候跟上來了：過幾秒自己去逛（翻肚的、在高台旁邊等你的不去）
    if ((this.mode === 'go' && s > 0.4 && far < 4.5) || (this.mode === 'stay' && !this.waiting && this.seg.do !== 'belly')) {
      this.curious -= dt;
      if (this.curious <= 0) {
        this.curious = 2 + this.rand() * 2;
        if (this.roam(you, s, step, things)) return;
      }
    }
    if (this.mode === 'hug' && this.seg.do === 'paws') {
      this.advance(dt, 1);
      // 搭完放下來，退回去坐著看你；你走開了就跟上
      if (this.e >= this.seg.ms || len(sub(you.at, this.anchor ?? you.at)) > 0.4) {
        [this.mode, this.target] = ['stay', null];
        this.sit(you);
      }
      return;
    }
    if (this.mode === 'nose' && this.target && this.there) {
      this.advance(dt, 1);
      // 聞完、看完、休息夠了：挑下一件事（沒得挑就回來看看你）
      if (this.e >= (this.seg.rise ?? 0) + this.target.ms && !this.roam(you, s, step, things)) this.follow();
      return;
    }
    if (this.mode === 'stay') {
      this.advance(dt, 1);
      const moved = this.anchor ? len(sub(you.at, this.anchor)) : 0;
      // 你往牠走過來：早一點起來讓開
      const toward = len(you.vel) > 0.5 && far < 3 && (you.vel[0] * (this.at[0] - you.at[0]) + you.vel[1] * (this.at[1] - you.at[1])) / (len(you.vel) * far) > 0.7;
      if (moved > (toward ? 0.2 : this.waiting ? 0.9 : 1.5) || far < 0.55) {
        // 你走開了：邊逛邊跟（往你要去的方向）；在高台旁邊等你的、太近的直接跟上來
        if (this.waiting || far < 0.55 || !this.roam(you, s, step, things)) this.follow();
      } else if (this.waiting && this.seg.do === 'sit' && this.e > SIT_MS) this.act('lie', { rest: this.seg.start % 2 === 0 });
      else if (this.seg.do === 'belly' && this.e >= this.seg.ms) this.sit(you);
      return;
    }
    this.travel(dt, you, s, step);
  }

  /** 跟上來（在你斜前方，你停著的話到你面前坐下） */
  private follow(): void {
    [this.mode, this.target, this.goal, this.planIn] = ['go', null, null, 0];
    this.curious = GO_S[0] + this.rand() * (GO_S[1] - GO_S[0]);
  }

  /**
   * 自由探索：挑下一件事（你在走的話只挑你前面的）。你站很久了偶爾找地方趴著休息；好一陣子沒回來看你就回來坐在你面前；
   * 不然去聞附近的東西（離牠 SNIFF_R、離你 ROAM_PICK_M 公尺內走得到的），沒有的話走到附近一個地方聞聞地上、或停下來張望
   */
  private roam(you: PalYou, s: number, step: PalStep, things?: PalThings): boolean {
    const walking = s > 0.4;
    const pick = (how: DogDo, at: Pt, face: Pt | null, ms: number, pace: number): boolean => {
      this.target = { at, face, ms, how, pace };
      [this.mode, this.goal, this.planIn, this.there] = ['nose', null, 0, false];
      return true;
    };
    const f: Pt = walking ? [you.vel[0] / s, you.vel[1] / s] : [0, 0];
    // 你在走：跑得比你快一點；你停著：慢慢走或小跑步
    const pace = walking ? Math.max(2.4, s * 1.8) : 0.55 + this.rand() * 1.05;
    // 你在走：照牠走到那裡的時候你會走到哪裡算（不然到了你已經走過去了）
    const youAt = (p: Pt): Pt => {
      const t = len(sub(p, this.at)) / pace;
      return walking ? [you.at[0] + you.vel[0] * t, you.at[1] + you.vel[1] * t] : you.at;
    };
    const ahead = (p: Pt): boolean => {
      const y = youAt(p);
      return !walking || (p[0] - y[0]) * f[0] + (p[1] - y[1]) * f[1] > 1;
    };
    const inRange = (p: Pt): boolean => len(sub(p, youAt(p))) < ROAM_PICK_M;
    // 你在走的時候聞短一點
    const sniffMs = (): number => (walking ? 0.4 : 1) * (SNIFF_MS[0] + this.rand() * (SNIFF_MS[1] - SNIFF_MS[0]));
    if (!walking) {
      const r = this.rand();
      // 你站越久越想趴著
      if (this.still > REST_AFTER_S && r < Math.min(0.45, 0.15 + (this.still - REST_AFTER_S) / 150)) return pick('lie', this.at, null, REST_MS[0] + this.rand() * (REST_MS[1] - REST_MS[0]), 0);
      if (len(sub(you.at, this.at)) > 3.5 && (r > 0.85 || this.sinceYou > CHECK_S)) {
        this.follow();
        return true;
      }
    }
    // 有時候不找東西，隨便走走（聞聞地上、張望）
    const wander = !walking && this.rand() < 0.35;
    const list = (wander ? [] : (things?.(this.at, SNIFF_R) ?? []))
      .filter((p) => len(sub(p, this.at)) > 0.9 && inRange(p) && ahead(p) && !this.sniffed.some((q) => len(sub(p, q)) < 1.2))
      .map((p) => ({ p, k: len(sub(p, this.at)) * (0.6 + this.rand()) }))
      .sort((a, b) => a.k - b.k)
      .slice(0, 6);
    for (const { p } of list) {
      const at = this.approach(p, step);
      if (!at) continue;
      this.sniffed = [...this.sniffed.slice(-3), p];
      return pick('sniff', at, p, sniffMs(), pace);
    }
    // 走到附近一個地方（你在走的話到你前面 3～7 公尺）
    for (let i = 0; i < 8; i++) {
      let p: Pt;
      if (walking) {
        const [fw, side] = [4 + this.rand() * 5, (this.rand() - 0.5) * 6];
        const q: Pt = [you.at[0] + f[0] * fw + f[1] * side, you.at[1] + f[1] * fw - f[0] * side];
        // 牠走過去的時候你也往前走了：q 跟著往前挪（算兩次就夠準）
        p = q;
        for (let k = 0; k < 2; k++) {
          const y = youAt(p);
          p = [q[0] + y[0] - you.at[0], q[1] + y[1] - you.at[1]];
        }
      } else {
        const [a, d] = [this.rand() * 360, 2 + this.rand() * 5];
        p = [this.at[0] + Math.sin(a * DEG) * d, this.at[1] + Math.cos(a * DEG) * d];
      }
      if (len(sub(p, this.at)) < 1.5 || !inRange(p) || this.clear(this.at, p, this.z, step) === null) continue;
      // 聞聞地上（朝走過去的方向低頭）、或停下來往隨便一個方向張望
      const u = sub(p, this.at);
      const n = len(u);
      if (this.rand() < 0.5) return pick('sniff', p, [p[0] + (u[0] / n) * 0.5, p[1] + (u[1] / n) * 0.5], sniffMs(), pace);
      // 你在走的話回頭看你、等你走過來一下
      if (walking) return pick('idle', p, null, 900 + this.rand() * 1200, pace);
      const g = dirOf(this.rand() * 360);
      return pick('idle', p, [p[0] + g[0], p[1] + g[1]], 2000 + this.rand() * 2500, pace);
    }
    return false;
  }

  /** 走到東西旁邊站哪裡：從牠這裡直直往東西走，走到過不去（頭不要伸進去）或離它 0.45 公尺；離它太遠（中間隔著牆、河）是 null */
  private approach(p: Pt, step: PalStep): Pt | null {
    const d = sub(p, this.at);
    const n = len(d);
    const u: Pt = [d[0] / n, d[1] / n];
    let [q, z] = [this.at, this.z as number | null];
    for (let t = 0.15; t <= n - 0.45; t += 0.15) {
      const w: Pt = [this.at[0] + u[0] * t, this.at[1] + u[1] * t];
      const h = step(q, w, z!);
      if (h === null || step(w, [w[0] + u[0] * 0.25, w[1] + u[1] * 0.25], h) === null) break;
      [q, z] = [w, h];
    }
    return len(sub(p, q)) < 1.6 && len(sub(q, this.at)) > 0.4 ? q : null;
  }

  /** 你在牠上不去的地方：坐著等，你動了才跟 */
  private waiting = false;
  /** 坐下來看你（被點了的那種坐：轉過來、抬頭、開心地搖尾巴）；坐幾秒再去逛 */
  private sit(you: PalYou): void {
    this.anchor = [you.at[0], you.at[1]];
    this.sinceYou = 0;
    this.curious = STAY_S[0] + this.rand() * (STAY_S[1] - STAY_S[0]);
    this.waiting = false;
    this.v = 0;
    this.act('sit', { pet: true }, headOf(sub(you.at, this.at)));
  }

  /**
   * 點了牠：趴著的（逛累了趴著休息的也是）常常翻肚給你摸；在逛的不逛了跑回來；坐著的有時候跑過來搭腳；
   * 其他：坐著的多搖一下（回傳 false），趴著的坐起來（回傳有沒有換動作）
   */
  pet(you: PalYou): boolean {
    if (this.seg.do === 'lie' && (this.mode === 'stay' || this.mode === 'nose') && this.e > 600 && this.rand() < 0.6) {
      [this.mode, this.target, this.waiting] = ['stay', null, false];
      this.anchor = [you.at[0], you.at[1]];
      this.act('belly', { lying: true, ms: BELLY_MS[0] + this.rand() * (BELLY_MS[1] - BELLY_MS[0]), tail: 1 });
      return true;
    }
    if (this.mode === 'nose') {
      this.follow();
      return true;
    }
    if (this.mode !== 'stay' || this.seg.do === 'belly') return false;
    const far = len(sub(you.at, this.at));
    if (far < PAWS_M && far > PAWS_AT + 0.1 && this.rand() < 0.5) {
      const at: Pt = [you.at[0] + ((this.at[0] - you.at[0]) / far) * PAWS_AT, you.at[1] + ((this.at[1] - you.at[1]) / far) * PAWS_AT];
      if (this.clear(this.at, at, this.z, step0(this)) !== null) {
        this.target = { at, face: null, ms: 0, how: 'paws', pace: 0 };
        this.anchor = [you.at[0], you.at[1]];
        [this.mode, this.goal, this.planIn] = ['hug', null, 0];
        return true;
      }
    }
    if (this.seg.do === 'sit') return false;
    this.sit(you);
    return true;
  }
  /** 最近一次 step 用的「走不走得過去」（點了牠的時候用） */
  lastStep: PalStep | null = null;

  private advance(dt: number, rate: number): void {
    this.e += dt * 1000 * rate;
    const t = this.seg.turn;
    if (this.turn && t && this.e >= t[0] + t[1]) {
      // 轉好了
      this.heading = this.turn[1];
      this.turn = null;
      this.seg = { ...this.seg, rise: Math.max(this.seg.rise ?? 0, t[0] + t[1]), turn: undefined };
    }
  }

  private travel(dt: number, you: PalYou, s: number, step: PalStep): void {
    const come = this.mode === 'come';
    // 自己跑去聞東西、跑過來搭腳：直直走到那一點（走不到就算了，回來跟著你）
    const seek = (this.mode === 'nose' || this.mode === 'hug') && this.target ? this.target : null;
    const walking = !come && !seek && this.still < 0.35;
    this.planIn -= dt;
    if (this.planIn <= 0 || !this.goal) {
      this.planIn = 0.2;
      if (seek) {
        this.goal = seek.at;
        this.direct = this.clear(this.at, seek.at, this.z, step) !== null;
        this.noWay = false;
        if (!this.direct) {
          [this.mode, this.target] = ['go', null];
          this.goal = this.plan(you, s, false, step);
        }
      } else this.goal = this.plan(you, s, walking, step);
    }
    const to = this.goal ?? you.at;
    const d = sub(to, this.at);
    const dist = len(d);
    const direct = this.direct;
    // 到了：停下來（還沒吃的先吃；已經在你面前看得到的地方就直接吃）
    const far = len(sub(you.at, this.at));
    const seen = far > 1.9 && far < 2.8 && Math.abs(wrap(headOf(sub(this.at, you.at)) - you.yaw / DEG)) < 20;
    if (seek && this.mode !== 'go' && direct && dist < (this.mode === 'hug' ? 0.08 : 0.2)) {
      if (this.mode === 'hug') {
        this.act('paws', { pet: true }, headOf(sub(you.at, this.at)));
        // 轉過來了才站起來，站 PAWS_MS 毫秒（最後放下來）
        this.seg.ms = (this.seg.turn ? this.seg.turn[0] + this.seg.turn[1] : (this.seg.rise ?? 0)) + PAWS_MS;
      }
      // 逛到了：轉向那裡低頭聞、張望，或趴下來休息（面向你）
      else {
        this.act(seek.how, seek.how === 'lie' ? { rest: this.rand() < 0.35 } : {}, headOf(sub(seek.face ?? you.at, this.at)));
        this.there = true;
      }
      this.v = 0;
      return;
    }
    if (!seek && !walking && direct && (dist < 0.3 || (come && seen))) {
      if (come) {
        this.mode = 'eat';
        // 側著身體吃，看得到牠低頭咬（正對著你只看得到頭頂）
        const to = headOf(sub(you.at, this.at));
        this.act('drink', {}, to + 70 * (wrap(this.heading - to) < 0 ? -1 : 1));
      } else {
        this.mode = 'stay';
        this.sit(you);
      }
      return;
    }
    // 想走的速度：跟你一樣快，再加上離該在的地方多遠
    // 上不去（你在高台上）：在最近的地方坐下來等
    if (!come && !seek && !walking && this.noWay && far < 5 && Math.abs(you.z - this.z) > 0.36) {
      this.mode = 'stay';
      this.sit(you);
      this.waiting = true;
      return;
    }
    // 逛的時候照挑的快慢（不急）
    const top = this.mode === 'nose' && this.target ? this.target.pace : Math.max(3.4, s * 1.35 + 1);
    let want: Pt = [d[0] * 1.6, d[1] * 1.6];
    if (walking && direct) want = [want[0] + you.vel[0], want[1] + you.vel[1]];
    else if (seek && dist < 0.6) want = [d[0] * 2.2, d[1] * 2.2];
    else if (dist > 0.01) {
      const k = Math.max(direct ? 0.7 : 2.6, dist * 1.6) / dist;
      want = [d[0] * k, d[1] * k];
    }
    // 不要從你身上走過去
    const off = sub(this.at, you.at);
    const near = len(off);
    if (near < 0.8 && near > 1e-3 && !come && this.mode !== 'hug') want = [want[0] + (off[0] / near) * (0.8 - near) * 6, want[1] + (off[1] / near) * (0.8 - near) * 6];
    const fast = Math.min(top, len(want));
    const turn = fast > 0.05 ? wrap(headOf(want) - this.heading) : 0;
    this.heading += Math.max(-1, Math.min(1, turn / (420 * dt || 1))) * 420 * dt;
    const left = fast > 0.05 ? wrap(headOf(want) - this.heading) : 0;
    this.v = approach(this.v, fast * Math.max(0.12, Math.cos(Math.min(90, Math.abs(left)) * DEG)), (fast < this.v ? 11 : 7) * dt);
    // 走一步；過不去就往旁邊偏一點繞
    const m = this.v * dt;
    let ok = m < 1e-4;
    for (const a of [0, 30, -30, 60, -60, 85, -85]) {
      if (ok) break;
      const u = dirOf(this.heading + a);
      const q: Pt = [this.at[0] + u[0] * m, this.at[1] + u[1] * m];
      // 看前面一點點（頭不要伸進牆裡）
      const h = step(this.at, q, this.z);
      if (h === null || step(q, [q[0] + u[0] * 0.2, q[1] + u[1] * 0.2], h) === null) continue;
      [this.at, this.z, ok] = [q, h, true];
      if (a) this.heading += Math.sign(a) * Math.min(Math.abs(a), 300 * dt);
    }
    // 找不到路（沿著牆滑來滑去也算）、走不動：卡住多久了
    this.stuck = ok && !this.noWay ? Math.max(0, this.stuck - dt * 2) : this.stuck + dt;
    if (!ok) {
      this.v = 0;
      this.planIn = Math.min(this.planIn, 0.05);
    }
    // 腳步：慢的走、快一點小跑步、再快用跑的（門檻錯開一點，不會一直換）
    const now = this.seg.do;
    const how: DogDo =
      this.v < 0.12 && fast < 0.2 ? 'stand'
      : this.v < (now === 'walk' ? 0.65 : 0.5) ? 'walk'
      : this.v < (now === 'run' ? 1.5 : 1.8) ? 'trot'
      : 'run';
    if (how !== now) this.act(how);
    this.advance(dt, isMoving(how) ? Math.max(0.6, Math.min(1.7, this.v / speedOf(this.seg))) : 1);
  }

  private direct = true;
  private noWay = false;
  /** 照你走過的路，走到哪一點了 */
  private reached: Pt | null = null;
  /** 現在要往哪裡：該在的地方直直走得到就走過去，不然照你走過的路（走得到的、最新的那一點） */
  private plan(you: PalYou, s: number, walking: boolean, step: PalStep): Pt {
    const v = you.vel;
    // 在你前面的左邊還是右邊：照牠現在在哪一邊（差不多在中間的不換）
    const look = dirOf(this.look);
    const u: Pt = walking && s > 0.2 ? [look[0] + (v[0] / s) * 0.7, look[1] + (v[1] / s) * 0.7] : look;
    const deg = headOf(u);
    const r = dirOf(deg + 90);
    const lat = (this.at[0] - you.at[0]) * r[0] + (this.at[1] - you.at[1]) * r[1];
    if (Math.abs(lat) > 0.3) this.side = lat > 0 ? 1 : -1;
    const k = this.side;
    const want = this.spot(
      you,
      deg,
      walking
        ? [[LEAD_M, SIDE_M * k], [LEAD_M, -SIDE_M * k], [1.6, SIDE_M * k], [1.6, -SIDE_M * k], [0.4, 0.9 * k], [0.4, -0.9 * k], [-1.1, 0.3 * k]]
        : [[STAY_M, 0.45 * k], [STAY_M, -0.45 * k], [1.6, 0.5 * k], [1.6, -0.5 * k], [0.9, 0.9 * k], [0.9, -0.9 * k], [0, 1.1 * k], [0, -1.1 * k], [-1.2, 0]],
      step,
    );
    this.direct = true;
    this.noWay = false;
    if (want && this.clear(this.at, want, this.z, step) !== null) return want;
    this.direct = false;
    let done = this.reached ? this.trail.indexOf(this.reached) : -1;
    for (let i = this.trail.length - 1; i > done; i--) if (len(sub(this.trail[i], this.at)) < 0.4) [done, this.reached] = [i, this.trail[i]];
    // 走到過的那一點以後的，走得到的最新一點；沒有就停在這裡
    for (let i = this.trail.length - 1; i > done; i--) if (this.clear(this.at, this.trail[i], this.z, step) !== null) return this.trail[i];
    this.noWay = true;
    return [this.at[0], this.at[1]];
  }
}

/** 點牠時用：最近一次的「走不走得過去」，還沒走過就都走得過去 */
const step0 = (p: DogPal): PalStep => p.lastStep ?? ((_a, _b, z) => z);

/** 現在的姿勢（吃的時候頭不要整個埋到地上：低著頭、一口一口咬，看得到臉） */
export const palPose = (p: DogPal): DogPose => {
  const q = dogPose(p.seg, p.e, p.turn ? wrap(p.turn[1] - p.turn[0]) : 0);
  if (p.eaten === null) return q;
  const k = Math.min(1, q.nod / 53);
  return { ...q, lean: q.lean * 0.5, nod: k * (24 + 7 * Math.sin((2 * Math.PI * p.e) / 360)), tongue: false };
};
