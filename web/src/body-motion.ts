/**
 * 3D 裡的人怎麼動（不碰畫面，測得到）：跳（先微蹲再跳、落地彎一下膝蓋）、蹲下、爬，和拉遠時那個平面虛線人的姿勢。
 * 2026-12-17 使用者說：要能邊跑邊跳、跳之前微蹲一下比較好、蹲著走路改成用爬的而且變慢
 */
export type V3 = [number, number, number];
export type Joint = 'head' | 'neck' | 'shoulder' | 'elbow' | 'hand' | 'hip' | 'knee' | 'heel' | 'toe';
export const JOINTS: Joint[] = ['head', 'neck', 'shoulder', 'elbow', 'hand', 'hip', 'knee', 'heel', 'toe'];

/** 眼睛多高（公尺）：站著、蹲著、爬 */
export const EYE = 1.6;
export const CROUCH_EYE = 0.95;
export const CRAWL_EYE = 0.68;

/** 跳起來的速度（公尺／秒，約跳高 0.6 公尺、0.7 秒落地）、重力 */
export const JUMP_V = 3.4;
export const GRAVITY = 9.8;
/** 起跳前：蹲多久（秒）、眼睛降多少（公尺）；跑著跳的短一點、淺一點 */
const READY = { s: 0.17, dip: 0.28 };
const READY_RUN = { s: 0.09, dip: 0.15 };
/** 離地後多久伸直、落地多久彎到底、多久站直（秒），平常跳落地眼睛降多少、最多多少（公尺） */
const STRAIGHT_S = 0.15;
const LAND_S = 0.08;
const RISE_S = 0.28;
const LAND_DIP = 0.18;
const LAND_MAX = 0.34;
/** 快落地時先按的，落地馬上再跳（秒） */
const AGAIN_S = 0.22;

const ease = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 跳：h 離地多高、v 往上的速度（落地是 0） */
export class Jumper {
  h = 0;
  v = 0;
  private ready: { t: number; s: number; dip: number } | null = null;
  /** 起跳時蹲了多少、離地多久 */
  private up = { dip: 0, t: 1 };
  private land = { dip: 0, t: 1 };
  private again = 0;

  get airborne(): boolean {
    return this.h > 0 || this.v !== 0;
  }
  /** 正在微蹲準備跳 */
  get prepping(): boolean {
    return !!this.ready;
  }
  /** 按了跳（run：正在跑）；在空中快落地時按的記著，落地再跳 */
  press(run: boolean): void {
    if (this.ready) return;
    if (this.airborne) this.again = AGAIN_S;
    else this.ready = { t: 0, ...(run ? READY_RUN : READY) };
  }
  /** 過了 dt 秒；還在動回傳 true */
  step(dt: number, run: boolean): boolean {
    const busy = this.airborne || !!this.ready || this.dip > 0;
    this.up.t += dt;
    this.land.t += dt;
    this.again = Math.max(0, this.again - dt);
    if (this.ready) {
      this.ready.t += dt;
      const late = this.ready.t - this.ready.s;
      if (late < 0) return true;
      this.up = { dip: this.ready.dip, t: late };
      this.ready = null;
      this.v = JUMP_V;
      this.fly(late, run);
    } else if (this.airborne) this.fly(dt, run);
    return busy;
  }
  /** 照拋物線算（畫面很慢、一格很久也跳得一樣高） */
  private fly(dt: number, run: boolean): void {
    const hit = Math.sqrt(Math.max(0, this.v * this.v + 2 * GRAVITY * this.h));
    this.h += this.v * dt - (GRAVITY * dt * dt) / 2;
    this.v -= GRAVITY * dt;
    if (this.h > 0) return;
    [this.h, this.v] = [0, 0];
    this.land = { dip: Math.min(LAND_MAX, (LAND_DIP * hit) / JUMP_V), t: 0 };
    if (this.again > 0) this.press(run);
    this.again = 0;
  }
  /** 從很高的地方落地：膝蓋彎到最低再站起來 */
  thud(): void {
    [this.h, this.v, this.ready, this.again] = [0, 0, null, 0];
    this.land = { dip: LAND_MAX, t: 0 };
  }
  /** 膝蓋彎了眼睛低多少（公尺） */
  get dip(): number {
    const r = this.ready ? this.ready.dip * ease(0, this.ready.s, this.ready.t) : 0;
    const up = this.up.dip * (1 - ease(0, STRAIGHT_S, this.up.t));
    const land = this.land.dip * ease(0, LAND_S, this.land.t) * (1 - ease(LAND_S, LAND_S + RISE_S, this.land.t));
    return Math.max(r, up, land);
  }
}
/** 微蹲到底（站著跳） */
export const READY_DIP = READY.dip;

// ---- 平面虛線人的姿勢（公尺，面向 -Z、腳底是 0；左右只列左邊，右邊 x 反過來）
type Pose = Record<Joint, V3>;
const STAND: Pose = { head: [0, 1.56, 0], neck: [0, 1.4, 0], shoulder: [-0.2, 1.38, 0], elbow: [-0.25, 1.1, 0], hand: [-0.27, 0.84, 0], hip: [-0.11, 0.95, 0], knee: [-0.11, 0.5, 0], heel: [-0.11, 0.04, 0.03], toe: [-0.11, 0.04, -0.14] };
/** 蹲著、坐在椅子上（座面 0.45 公尺） */
const LOW: Record<'crouch' | 'chair', Pose> = {
  crouch: { head: [0, 0.97, -0.08], neck: [0, 0.82, -0.05], shoulder: [-0.2, 0.8, -0.05], elbow: [-0.24, 0.6, -0.22], hand: [-0.2, 0.48, -0.36], hip: [-0.12, 0.46, 0.12], knee: [-0.14, 0.56, -0.3], heel: [-0.12, 0.04, -0.02], toe: [-0.12, 0.04, -0.18] },
  chair: { head: [0, 1.2, 0.02], neck: [0, 1.05, 0.03], shoulder: [-0.2, 1.03, 0.03], elbow: [-0.24, 0.76, -0.05], hand: [-0.2, 0.56, -0.26], hip: [-0.11, 0.52, 0.06], knee: [-0.11, 0.53, -0.4], heel: [-0.11, 0.04, -0.46], toe: [-0.11, 0.04, -0.61] },
};
/** 爬：手掌、膝蓋著地，背平平的，抬頭看前面 */
const CRAWL: Pose = { head: [0, 0.68, -0.44], neck: [0, 0.58, -0.3], shoulder: [-0.18, 0.56, -0.27], elbow: [-0.21, 0.3, -0.25], hand: [-0.19, 0.04, -0.33], hip: [-0.11, 0.49, 0.16], knee: [-0.13, 0.06, 0.13], heel: [-0.12, 0.11, 0.57], toe: [-0.12, 0.04, 0.7] };
/** 準備跳：膝蓋彎、身體往前、手往後擺 */
const BEND: Pose = { head: [0, 1.28, -0.17], neck: [0, 1.13, -0.11], shoulder: [-0.2, 1.11, -0.1], elbow: [-0.27, 0.92, 0.1], hand: [-0.26, 0.78, 0.31], hip: [-0.11, 0.7, 0.16], knee: [-0.12, 0.46, -0.2], heel: [-0.11, 0.04, 0.03], toe: [-0.11, 0.04, -0.14] };
/** 原地跳在空中：手往前上擺、腳尖朝下 */
const AIR: Pose = { head: [0, 1.57, -0.02], neck: [0, 1.41, 0], shoulder: [-0.2, 1.4, -0.01], elbow: [-0.31, 1.3, -0.23], hand: [-0.31, 1.47, -0.42], hip: [-0.11, 0.96, 0.02], knee: [-0.12, 0.56, -0.18], heel: [-0.11, 0.16, 0.04], toe: [-0.11, 0.05, -0.08] };
/** 跑著跳在空中：一隻腳往前跨、一隻往後伸，手跟腳相反（前腳那一邊、後腳那一邊） */
const LEAP: [Pose, Pose] = [
  { head: [0, 1.56, -0.12], neck: [0, 1.4, -0.08], shoulder: [-0.2, 1.38, -0.05], elbow: [-0.28, 1.18, 0.14], hand: [-0.25, 0.98, 0.0], hip: [-0.11, 0.95, -0.02], knee: [-0.12, 0.83, -0.45], heel: [-0.12, 0.42, -0.6], toe: [-0.12, 0.44, -0.77] },
  { head: [0, 1.56, -0.12], neck: [0, 1.4, -0.08], shoulder: [-0.2, 1.38, -0.11], elbow: [-0.26, 1.2, -0.32], hand: [-0.2, 1.38, -0.5], hip: [-0.11, 0.95, 0.03], knee: [-0.12, 0.57, 0.26], heel: [-0.12, 0.4, 0.67], toe: [-0.12, 0.24, 0.72] },
];

/** 爬 101（2026-12-22）：面向牆（-Z），手往上抓、膝蓋彎、腳尖踩著牆；左手跟右腳一起往上 */
const CLIMB: Pose = { head: [0, 1.5, -0.12], neck: [0, 1.36, -0.1], shoulder: [-0.2, 1.34, -0.12], elbow: [-0.3, 1.52, -0.28], hand: [-0.24, 1.8, -0.36], hip: [-0.12, 0.92, -0.12], knee: [-0.2, 0.72, -0.38], heel: [-0.16, 0.42, -0.28], toe: [-0.16, 0.4, -0.4] };

/** 牽著牽繩的右手（列左邊的，右邊 x 反過來） */
const HOLD: Partial<Record<Joint, V3>> = { elbow: [-0.26, 1.1, 0.03], hand: [-0.25, 1, -0.27] };
/** 坐在飛船上、小法坐旁邊：靠牠那一邊的手伸到座位外面拿著牽繩 */
const REIN: Partial<Record<Joint, V3>> = { elbow: [-0.34, 0.82, 0.04], hand: [-0.42, 0.7, -0.14] };

/** 現在的樣子：每個都是 0（沒有）～1（完全是） */
export interface Motion {
  /** 蹲下、坐下：哪一種、蹲到哪裡 */
  kind: 'crouch' | 'chair';
  low: number;
  /** 從蹲著變成爬 */
  crawl: number;
  /** 走到一步的哪裡（弧度）、擺多大（停下來慢慢收）、跑得多快 */
  phase: number;
  swing: number;
  run: number;
  /** 膝蓋彎（準備跳、落地）、在空中、在空中是跑著跳的、哪一腳在前 */
  bend: number;
  air: number;
  leap: number;
  lead: 1 | -1;
  /** 貼在牆上爬（phase 照爬了多遠走） */
  climb?: number;
  /** 右手牽著小法的牽繩：手抬到身體前面（2026-12-29） */
  hold?: number;
  /** 坐著、哪一邊的手伸出去拿著牽繩（1 左、-1 右） */
  rein?: 1 | -1;
}
const mix = (a: V3, b: V3, k: number): V3 => (k <= 0 ? a : [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);
/** 一個關節現在在哪（side 1 左、-1 右） */
export function jointAt(m: Motion, j: Joint, side: 1 | -1): V3 {
  const [s, c] = [Math.sin(m.phase) * m.swing * side, Math.cos(m.phase) * m.swing * side];
  let p = mix(STAND[j], LOW[m.kind][j], m.low);
  // 走路：左腳往前時左手往後；跑起來步子大一點、往前收的那隻腳抬起來
  const up = 1 - m.low;
  const big = 1 + 0.45 * m.run;
  const lift = Math.max(0, -c) * m.run;
  const step: Partial<Record<Joint, [number, number]>> = {
    elbow: [0.05 * m.run, -s * 0.1 * big],
    hand: [0.16 * m.run, -s * 0.2 * big - 0.1 * m.run * m.swing],
    knee: [lift * 0.12, s * 0.18 * big - lift * 0.16],
    heel: [lift * 0.3, s * 0.32 * big],
    toe: [lift * 0.2, s * 0.32 * big],
  };
  const w = step[j];
  if (w) p = [p[0], p[1] + w[0] * m.swing * up, p[2] + w[1] * up];
  if (m.crawl > 0) {
    // 爬：一隻手跟另一邊的膝蓋一起往前，往前的時候離地一點點
    const q = [...CRAWL[j]] as V3;
    if (j === 'hand') [q[1], q[2]] = [q[1] + Math.max(0, c) * 0.07, q[2] - s * 0.13];
    if (j === 'elbow') [q[1], q[2]] = [q[1] + Math.max(0, c) * 0.05, q[2] - s * 0.07];
    if (j === 'knee' || j === 'heel' || j === 'toe') [q[1], q[2]] = [q[1] + Math.max(0, -c) * 0.04, q[2] + s * 0.11];
    p = mix(p, q, m.crawl);
  }
  if (m.rein === side) p = REIN[j] ?? p;
  const held = side === -1 && m.hold ? HOLD[j] : undefined;
  if (held) p = mix(p, held, 0.85 * m.hold! * up * (1 - m.crawl));
  p = mix(p, BEND[j], m.bend * up);
  if (m.air > 0) p = mix(p, mix(AIR[j], LEAP[side === m.lead ? 0 : 1][j], m.leap), m.air * up);
  if (m.climb) {
    // 一隻手往上抓的時候另一邊的腳也往上踩
    const q = [...CLIMB[j]] as V3;
    const a = Math.sin(m.phase) * side;
    if (j === 'hand') q[1] += a * 0.2;
    if (j === 'elbow') q[1] += a * 0.1;
    if (j === 'knee' || j === 'heel' || j === 'toe') q[1] -= a * 0.15;
    p = mix(p, q, m.climb);
  }
  return [p[0] * side, p[1], p[2]];
}
/** 平面的線條：頭是兩個交叉的圓、身體和手腳是線（一段兩個點，接在一起的六個數字） */
export function bodySegments(m: Motion): number[] {
  const out: number[] = [];
  const line = (pts: V3[]): void => pts.slice(1).forEach((p, i) => void out.push(...pts[i], ...p));
  // 身體中間的（頭、脖子、屁股）左右一樣；跑著跳時兩邊差一點點，取中間
  const mid = (j: Joint): V3 => {
    const [a, b] = [jointAt(m, j, 1), jointAt(m, j, -1)];
    return [0, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  };
  const [h, neck, hip] = [mid('head'), mid('neck'), mid('hip')];
  // 頭：從哪個方向看都是圓的
  for (const plane of [0, 1])
    line(
      Array.from({ length: 17 }, (_, i): V3 => {
        const a = (i / 16) * Math.PI * 2;
        return plane ? [h[0], h[1] + Math.sin(a) * 0.13, h[2] + Math.cos(a) * 0.13] : [h[0] + Math.cos(a) * 0.13, h[1] + Math.sin(a) * 0.13, h[2]];
      }),
    );
  line([neck, hip]);
  for (const side of [1, -1] as const) {
    line([neck, ...(['shoulder', 'elbow', 'hand'] as const).map((j) => jointAt(m, j, side))]);
    line([hip, ...(['hip', 'knee', 'heel', 'toe'] as const).map((j) => jointAt(m, j, side))]);
  }
  return out;
}
