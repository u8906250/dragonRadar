/**
 * 餵了雞肉乾的小法跟著你走（2026-12-17 使用者說「雞肉乾可以拿去餵小法 餵食後 小法會跟你走 可以離開國館 直到你離開 小法才會回到國館」）。
 * 只算牠在哪、面向哪、在做什麼（公尺，[東, 北]；不碰畫面，測得到），姿勢照 dogs.ts 的 dogPose，畫在 park3d.ts。
 * - 先跑到你面前吃完雞肉乾；
 * - 自由探索（2026-12-18 使用者說「小法跟隨後 可以在附近範圍自由探索 直到我移動超過範圍才跟上」）：在你 ROAM_M 公尺內自己逛，
 *   跑去聞附近的東西（汽車、機車、路燈、樹…）、聞聞地上、停下來張望，偶爾回來坐在你面前看你，你站很久了牠找地方趴著休息；
 *   你在走的時候往你要去的方向逛（聞前面的東西、先跑到前面張望）；你走到離牠超過 ROAM_M 公尺，牠才跑過來跟上（在你斜前方），跟上了又去逛；
 * - 直直過不去的（牆、河、作品）照你走過的路跟上來；真的跟丟了（你瞬間移動、跳下去）從你旁邊出現；
 * - 好奇、愛探險（同一天使用者說帶出去要多一點對外界好奇、探險的個性）；
 * - 點牠（同一天使用者說加）：趴著的常常翻肚給你摸，其他時候有時候跑過來站起來把前腳搭在你腳上；
 * - 看到生物會有興趣（同一天使用者說「探索新世界的能力 例如看到動物會有興趣」，蝴蝶、螢火蟲不用）：
 *   作品裡的生物：先豎耳朵盯著看，慢慢靠近、保持一點距離伸長脖子聞，邀玩（前腳趴低、屁股翹高、尾巴猛搖），在旁邊繞一圈再走開；
 *   建造小幫手：跑過去聞一聞、坐下來搖尾巴打招呼；同一隻玩過一陣子才會再去，玩越多次越沒那麼好奇；
 * - 扣上牽繩（2026-12-29 使用者說「使用後 小法只能在在牽繩範圍走動」）：只在離你 LEASH_M 公尺內逛、聞東西，你走牠就跟著走，拉到底會被輕輕帶著走；
 *   看到遠的生物站著盯著看、不衝過去；解開就回到自由探索；
 * - 記得最近逛過哪裡（CELL_M 公尺一格，park3d.ts 存起來）：比較想去沒去過的地方；到了沒去過的地方比較興奮，跑得多、逛得快
 */
import { dogPose, isMoving, PAWS_AT, PAWS_MS, PEE_BACK_M, PEE_GAP_MS, PEE_MS, PEE_SIDE_M, speedOf, XIAOFA_PEE, type DogDo, type DogSeg, type SpotKind } from './dogs';
import type { DogPose } from './dog';

type Pt = [number, number];

/** 一小步從 a 走到 b（腳現在在 z 高；NaN：直接放在 b，不管高低）：走得過去回傳 b 的地面多高，過不去（牆、水、太高）是 null */
export type PalStep = (a: Pt, b: Pt, z: number) => number | null;
/** at 附近 r 公尺內會想過去聞的東西（公尺，[東, 北]）、是什麼（路燈、樹聞完有時候抬腳尿尿） */
export type PalThings = (at: Pt, r: number) => Array<{ at: Pt; kind: SpotKind }>;
/** 附近的生物：作品裡的生物（beast）、建造小幫手（helper）；id 每一格都一樣（認得是同一隻） */
export interface PalCritter {
  id: string;
  kind: 'beast' | 'helper';
  at: Pt;
  /** 頭多高（汪星的高度，公尺） */
  z: number;
  /** 身體多大（半徑，公尺） */
  r: number;
  /**
   * 長長的身體（作品裡的生物）：從尾巴到鼻子這一段（汪星的位置）、身體從這一段往外多寬；沒有就當成半徑 r 的圓。
   * 2026-12-18 使用者說小法對苔蘚獸（身長 5 公尺）沒什麼興趣：當成圓的話要走去的地方在牠的頭、尾巴裡面，走不過去就不看了
   */
  body?: { tail: Pt; nose: Pt; w: number };
}
export type PalLife = (at: Pt, r: number) => PalCritter[];
export interface PalYou {
  at: Pt;
  /** 腳底多高 */
  z: number;
  /** 看哪裡（弧度，0 是北、順時針） */
  yaw: number;
  /** 走多快（公尺／秒，[東, 北]） */
  vel: Pt;
}

/** 跳上飛船、跳下來多久（毫秒） */
export const HOP_MS = 600;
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
/** 看得到多遠的生物、走過來幾公尺內會馬上注意到；同一隻玩過多久才會再去（秒）；第一次看到被吸引的機會（玩過 n 次變成 1/(n+1)） */
const SEE_M = 16;
const NOTICE_M = 7;
const MET_S = { beast: 90, helper: 150 };
const LURE = { beast: 0.85, helper: 0.9 };
/** 扣上牽繩：離你最遠幾公尺（使用者給的那條繩子長 110～190 公分，加上手往前伸） */
export const LEASH_M = 2.05;
/** 逛過的地方：一格幾公尺、最多記幾格（舊的忘掉） */
export const CELL_M = 8;
const SEEN_MAX = 600;
export const cellOf = (p: Pt): string => `${Math.floor(p[0] / CELL_M)},${Math.floor(p[1] / CELL_M)}`;

const DEG = Math.PI / 180;
const wrap = (d: number): number => ((((d % 360) + 540) % 360) - 180);
const len = (v: Pt): number => Math.hypot(v[0], v[1]);
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const headOf = (v: Pt): number => Math.atan2(v[0], v[1]) / DEG;
const dirOf = (deg: number): Pt => [Math.sin(deg * DEG), Math.cos(deg * DEG)];
/** 抬腳尿尿的路燈、樹幹大概多粗（半徑，公尺；估的） */
const PEE_THICK = 0.15;
/** 生物身體中間那一段上離 p 最近的一點、身體從那裡往外多寬（圓的：中心、半徑） */
function coreOf(c: PalCritter, p: Pt): [Pt, number] {
  if (!c.body) return [c.at, c.r];
  const { nose, w } = c.body;
  // 兩頭各縮進身體一半寬：圓頭剛好到尾巴、鼻子
  const full = sub(nose, c.body.tail);
  const L = len(full);
  const k = L > 2 * w ? w / L : 0.5;
  const tail: Pt = [c.body.tail[0] + full[0] * k, c.body.tail[1] + full[1] * k];
  const d: Pt = [full[0] * (1 - 2 * k), full[1] * (1 - 2 * k)];
  const L2 = d[0] * d[0] + d[1] * d[1];
  const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((p[0] - tail[0]) * d[0] + (p[1] - tail[1]) * d[1]) / L2)) : 0;
  return [[tail[0] + d[0] * t, tail[1] + d[1] * t], w];
}
/** p 離生物的身體多遠（公尺，到身體表面） */
const gapOf = (c: PalCritter, p: Pt): number => {
  const [q, w] = coreOf(c, p);
  return len(sub(p, q)) - w;
};
/** 從身體往 from 那邊、離身體 gap 公尺的地方 */
function besideOf(c: PalCritter, from: Pt, gap: number): Pt {
  const [q, w] = coreOf(c, from);
  const d = sub(from, q);
  const n = len(d) || 1;
  return [q[0] + (d[0] / n) * (w + gap), q[1] + (d[1] / n) * (w + gap)];
}
const approach = (a: number, b: number, d: number): number => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));

/** come 跑過來吃、eat 吃、go 跟著你、stay 你停下來牠坐著看你、nose 自己跑去聞東西（或衝到前面張望）、hug 跑過來搭腳、play 去看生物 */
type Mode = 'come' | 'eat' | 'go' | 'stay' | 'nose' | 'hug' | 'play';
/** 看生物：盯著看、慢慢靠近、伸長脖子聞、邀玩、繞一圈、跑過去、坐下來打招呼、最後再看一眼 */
type FunStep = 'watch' | 'creep' | 'nose' | 'bow' | 'circle' | 'run' | 'greet' | 'after';
interface Fun {
  c: PalCritter;
  step: FunStep;
  /** 這一步多久了、要多久（秒）；靠近了幾次（牠走開了再靠過去） */
  t: number;
  dur: number;
  n: number;
  /** 繞圈：還要經過哪些角度（度，從生物看出去）、離身體多遠 */
  ring: number[];
  ringGap: number;
  /** 靠過去要走到哪（隔一下才重找走得到的地方）、哪時候找的（秒） */
  spot: Pt | null;
  spotAt: number;
  /** 上次轉身（秒），不要一直轉 */
  turned: number;
}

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
  private target: { at: Pt; face: Pt | null; ms: number; how: DogDo; pace: number; more?: Partial<DogSeg>; kind?: SpotKind } | null = null;
  /** 上次抬腳尿尿是什麼時候（牠自己的時鐘，秒） */
  private peedAt = -Infinity;
  /** 抬腳尿尿轉身時從哪裡挪到哪裡（start 是那一段的開始，換別的動作就不挪了） */
  private shuffle: { start: number; a: Pt; b: Pt } | null = null;
  /** 走到逛的地方了（在聞、張望、趴著） */
  private there = false;
  /** 最近聞過的東西（不會一直聞同一個） */
  private sniffed: Pt[] = [];
  /** 正在看的生物；每一隻上次去看是什麼時候、看過幾次；跑了幾秒（牠自己的時鐘）；再過幾秒看一下附近有沒有生物走過來 */
  private fun: Fun | null = null;
  private met = new Map<string, { at: number; n: number }>();
  private clock = 0;
  private lookIn = 1;
  /** 盯著生物看：頭往左轉幾度、抬頭幾度（palPose 用；沒有在看是 null） */
  gaze: { look: number; up: number } | null = null;
  /** 頭轉過去看牠多少（0～1，慢慢轉過去、轉回來） */
  aimK = 0;
  /**
   * 你跟著牠走（2026-12-18 使用者說「他跟著我的時候 我也能選擇跟著他」）：牠帶路，自己往前逛（不回來坐在你面前、你走過來不讓開、
   * 不用待在你附近），偶爾回頭看你有沒有跟上
   */
  lead = false;
  /** 牽繩：on 扣上了；要扣還離你太遠的時候先叫回來（calling），走到繩子長度內才扣上 */
  leash = false;
  calling = false;
  /** 逛過的地方（新的在後面）、現在在哪一格 */
  private seen = new Set<string>();
  private cell = '';
  /** 到了沒去過的地方有多興奮（0～1）；附近沒去過的有多少（半秒算一次） */
  excite = 0;
  private fresh = 0;
  private freshIn = 0;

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

  /** 正在看哪一隻生物、看到哪一步（沒有是 null） */
  get playing(): string | null {
    return this.fun ? `${this.fun.c.id}:${this.fun.step}` : null;
  }
    /** 記得的地方（park3d.ts 存起來、下次餵了放回來） */
  memory(): string[] {
    return [...this.seen];
  }
  remember(keys: readonly string[]): void {
    for (const k of keys.slice(-SEEN_MAX)) this.seen.add(k);
  }
  /** 走到一格：記下來（最近的放最後、太多忘掉最舊的） */
  private mark(p: Pt): void {
    const k = cellOf(p);
    if (k === this.cell) return;
    this.cell = k;
    this.seen.delete(k);
    this.seen.add(k);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value!);
  }
  /** 沒去過的地方 */
  novel = (p: Pt): boolean => !this.seen.has(cellOf(p));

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
  private reappear(you: PalYou, step: PalStep, near?: Pt[]): boolean {
    const deg = you.yaw / DEG;
    const tries: Pt[] = near ?? (this.leash
      ? [[-1.5, 0.6], [-1.5, -0.6], [0, 1.2], [0, -1.2], [1.4, 0.6], [1.4, -0.6], [-0.9, 0]]
      : [[-2.2, 0.8], [-2.2, -0.8], [-1.4, 0], [0, 1.2], [0, -1.2], [1.4, 0.6], [1.4, -0.6]]);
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

  /** 牽著上飛船：放下手邊的事跳上去（坐哪裡由 ride 每一格給） */
  board(): void {
    this.follow();
    [this.mode, this.waiting, this.v, this.stuck, this.trail] = ['stay', false, 0, 0, []];
    this.act('run');
  }
  /** 在飛船上這一格：at、z、heading（度）是座位現在在哪、面向哪；跳上來以後坐好 */
  ride(dt: number, at: Pt, z: number, heading: number): void {
    [this.at, this.z, this.heading, this.turn] = [at, z, heading, null];
    this.lastYou = [at[0], at[1]];
    this.advance(dt, 1);
    if (this.seg.do === 'run' && this.e >= HOP_MS) this.act('sit');
  }
  /** 你下船了：牠跳下來站在你旁邊（先試你前面看得到的地方），再跟著你 */
  alight(you: PalYou, step: PalStep): void {
    if (!this.reappear(you, step, [[1.1, 0.7], [1.1, -0.7], [0.3, 1.1], [0.3, -1.1], [-1, 0.8], [-1, -0.8], [0.8, 0], [-0.9, 0]])) [this.at, this.z] = [[you.at[0], you.at[1]], you.z];
    this.lastYou = [you.at[0], you.at[1]];
    this.act('stand');
    this.follow();
  }

  /** 扣得上牽繩嗎（還在跑過來吃、正在吃的不行） */
  get clippable(): boolean {
    return this.mode !== 'come' && this.mode !== 'eat';
  }
  /** 扣上、解開牽繩：離你比繩子遠的先叫回來 */
  clip(on: boolean, you: PalYou): void {
    if (!on) {
      [this.leash, this.calling] = [false, false];
      return;
    }
    if (this.leash || !this.clippable) return;
    if (len(sub(you.at, this.at)) <= LEASH_M && Math.abs(you.z - this.z) < 1.5) this.leash = true;
    else {
      this.calling = true;
      this.follow();
    }
  }

  /** 一格（dt 秒） */
  step(dt: number, you: PalYou, step: PalStep, things?: PalThings, life?: PalLife): void {
    this.move(dt, you, step, things, life);
    if (this.calling && this.clippable && len(sub(you.at, this.at)) <= LEASH_M && Math.abs(you.z - this.z) < 1.5) [this.leash, this.calling] = [true, false];
    if (this.leash) this.tug(you, step);
  }
  /** 牽繩拉到底了：跟著你移動（擋住的話往旁邊滑一點；離太遠、過不來就從你旁邊出現） */
  private tug(you: PalYou, step: PalStep): void {
    const off = sub(this.at, you.at);
    const n = len(off);
    if (n <= LEASH_M) return;
    const a0 = headOf(off);
    for (const a of [0, 12, -12, 28, -28, 50, -50, 75, -75]) {
      const u = dirOf(a0 + a);
      const p: Pt = [you.at[0] + u[0] * LEASH_M, you.at[1] + u[1] * LEASH_M];
      const h = this.clear(this.at, p, this.z, step);
      if (h === null) continue;
      [this.at, this.z] = [p, h];
      return;
    }
    if (n > LEASH_M + 1.2 && this.reappear(you, step) && this.clippable) this.follow();
  }

  private move(dt: number, you: PalYou, step: PalStep, things?: PalThings, life?: PalLife): void {
    this.lastStep = step;
    this.clock += dt;
    // 記下走過哪裡；附近（3×3 格）沒去過的越多越興奮（慢慢變）
    if (this.mode !== 'come' && this.mode !== 'eat') this.mark(this.at);
    this.freshIn -= dt;
    if (this.freshIn <= 0) {
      this.freshIn = 0.5;
      const [i, j] = [Math.floor(this.at[0] / CELL_M), Math.floor(this.at[1] / CELL_M)];
      let n = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!this.seen.has(`${i + a},${j + b}`)) n++;
      this.fresh = n / 9;
    }
    this.excite += (this.fresh - this.excite) * (1 - Math.exp(-dt / 3));
    const aiming = this.mode === 'play' && !!this.gaze && !isMoving(this.seg.do) && !this.turn;
    this.aimK += ((aiming ? 1 : 0) - this.aimK) * (1 - Math.exp(-dt / 0.25));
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
    if ((gone > 8 || far > LOST_M || this.stuck > STUCK_S) && this.reappear(you, step) && (this.mode === 'stay' || this.mode === 'nose' || this.mode === 'hug' || this.mode === 'play')) this.follow();
    this.sinceYou += dt;
    // 自由探索：你離牠超過 ROAM_M 公尺才跟上來（在高台旁邊等你的照舊等）
    // 扣著牽繩：拉直了就起來跟著走（在高台旁邊等你的也是）；帶路的走在前面，拉直了等你跟上
    const tied = this.leash || this.calling;
    if (far > (tied ? LEASH_M - 0.06 : ROAM_M) && !this.lead && (this.mode === 'nose' || this.mode === 'play' || (this.mode === 'stay' && (!this.waiting || (this.leash && s > 0.4))))) this.follow();

    if (this.mode === 'eat') {
      this.advance(dt, 1);
      const t = (this.seg.turn ? this.seg.turn[0] + this.seg.turn[1] : 0) + EAT_MS;
      if (this.e >= t) {
        this.mode = 'stay';
        this.sit(you, true);
      }
      return;
    }
    if (this.mode === 'play') return this.play(dt, you, s, step, things, life);
    // 在聞、在張望、坐著看你、你站著牠走回來的時候：生物走到附近，馬上注意到
    this.lookIn -= dt;
    if (life && this.lookIn <= 0) {
      this.lookIn = 1;
      const free = (this.mode === 'nose' && this.there) || (this.mode === 'stay' && !this.waiting && this.seg.do !== 'belly') || (this.mode === 'go' && (s < 0.4 || this.lead));
      if (free && this.lure(you, life, NOTICE_M)) return;
    }
    // 坐在你面前看你一下、你在走的時候跟上來了：過幾秒自己去逛（翻肚的、在高台旁邊等你的不去）
    if ((this.mode === 'go' && ((s > 0.4 && far < 4.5) || this.lead)) || (this.mode === 'stay' && !this.waiting && this.seg.do !== 'belly')) {
      // 帶路的不用走回你這裡：馬上挑下一件事；坐著看你一下就出發
      if (this.lead) this.curious = Math.min(this.curious, this.mode === 'go' ? 0.4 : 1.2);
      this.curious -= dt;
      if (this.curious <= 0) {
        this.curious = 2 + this.rand() * 2;
        if (this.roam(you, s, step, things, life)) return;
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
      // 抬腳尿尿：轉身的時候順便挪一點，轉好了它剛好在後腳旁邊
      if (this.shuffle && this.shuffle.start === this.seg.start) {
        const t = this.seg.turn;
        const k = t ? Math.min(1, Math.max(0, (this.e - t[0]) / t[1])) : 1;
        const { a, b } = this.shuffle;
        this.at = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        if (k >= 1) this.shuffle = null;
      }
      // 聞完、看完、休息夠了、你走過來了（讓開）：挑下一件事（沒得挑就回來看看你）；聞完路燈、樹有時候先抬腳尿尿
      const coming = !this.lead && this.coming(you, far);
      if (this.e >= (this.seg.rise ?? 0) + this.target.ms || coming) {
        if (!coming && this.pee(step)) return;
        if (!this.roam(you, s, step, things, life)) this.follow();
      }
      return;
    }
    if (this.mode === 'stay') {
      this.advance(dt, 1);
      const moved = this.anchor ? len(sub(you.at, this.anchor)) : 0;
      // 你往牠走過來：早一點起來讓開
      const toward = !this.lead && this.coming(you, far, 3);
      if (moved > (toward ? 0.2 : this.waiting ? 0.9 : 1.5) || far < 0.55) {
        // 你走開了：邊逛邊跟（往你要去的方向）；在高台旁邊等你的、太近的直接跟上來
        if (this.waiting || far < 0.55 || !this.roam(you, s, step, things, life)) this.follow();
      } else if (this.waiting && this.seg.do === 'sit' && this.e > SIT_MS) this.act('lie', { rest: this.seg.start % 2 === 0 });
      else if (this.seg.do === 'belly' && this.e >= this.seg.ms) this.sit(you);
      return;
    }
    this.travel(dt, you, s, step);
  }

  /**
   * 聞完路燈、樹：照 XIAOFA_PEE 的機率（剛尿過 PEE_GAP_MS 內不尿）往左或往右轉約 90 度，讓它在身體旁邊，抬起那一邊的後腳尿一下
   * （2026-12-21 使用者說的）；尿完照樣挑下一件事
   */
  private pee(step: PalStep): boolean {
    const t = this.target;
    // 不會尿的東西不抽亂數（其他動作照舊）
    const chance = (t?.kind && XIAOFA_PEE[t.kind]) || 0;
    if (!t || t.how !== 'sniff' || !t.face || chance <= 0 || this.clock - this.peedAt < PEE_GAP_MS / 1000 || this.rand() >= chance) return false;
    const side = this.rand() < 0.5 ? 1 : -1;
    const h1 = headOf(sub(t.face, this.at)) + side * (80 + this.rand() * 15);
    // 它在左邊（side 1）就站到它右邊，身體中間在它前面一點（它在後腳旁邊）；挪過去走不到就原地轉
    // （路燈、樹幹多粗不知道，估 PEE_THICK）
    const [f, r] = [dirOf(h1), dirOf(h1 + 90 * side)];
    const gap = PEE_SIDE_M + PEE_THICK;
    const c: Pt = [t.face[0] + f[0] * PEE_BACK_M + r[0] * gap, t.face[1] + f[1] * PEE_BACK_M + r[1] * gap];
    const from = this.at;
    this.act('pee', { pee: side }, h1);
    this.shuffle = len(sub(c, from)) < 1.5 && this.inLeash(c) && this.clear(from, c, this.z, step) !== null ? { start: this.seg.start, a: from, b: c } : null;
    this.seg.ms = (this.seg.turn ? this.seg.turn[0] + this.seg.turn[1] : (this.seg.rise ?? 0)) + PEE_MS;
    this.target = { ...t, how: 'pee', ms: this.seg.ms - (this.seg.rise ?? 0), kind: undefined };
    this.peedAt = this.clock;
    return true;
  }

  /** 沒扣牽繩，或 p 在牽繩範圍裡（照你上一格站的地方） */
  private inLeash = (p: Pt): boolean => !this.leash || !this.lastYou || len(sub(p, this.lastYou)) <= LEASH_M - 0.08;

  /** 你往牠走過來了（far 公尺內） */
  private coming(you: PalYou, far: number, within = 1.6): boolean {
    const v = len(you.vel);
    return v > 0.5 && far < within && far > 1e-3 && (you.vel[0] * (this.at[0] - you.at[0]) + you.vel[1] * (this.at[1] - you.at[1])) / (v * far) > 0.7;
  }

  /** 跟上來（在你斜前方，你停著的話到你面前坐下） */
  private follow(): void {
    [this.mode, this.target, this.goal, this.planIn] = ['go', null, null, 0];
    // 看生物看到一半被叫回來（你走遠了、瞬間移動）：還想去，過一下子就可以再去
    const m = this.fun && this.met.get(this.fun.c.id);
    if (m && this.fun && this.fun.step !== 'after') m.at = Math.min(m.at, this.clock - MET_S[this.fun.c.kind] + 30);
    [this.fun, this.gaze] = [null, null];
    this.curious = GO_S[0] + this.rand() * (GO_S[1] - GO_S[0]);
  }

  /** 附近 r 公尺內有沒有想去看的生物（剛看過的不去，看越多次越沒那麼好奇；這次沒興趣的過一陣子再說）：有就開始盯著看 */
  private lure(you: PalYou, life: PalLife, r: number): boolean {
    // 牽繩快拉直了：先跟上你再說
    if ((this.leash && len(sub(you.at, this.at)) > LEASH_M - 0.15) || this.calling) return false;
    const list = life(this.at, r)
      .filter((c) => gapOf(c, this.at) < r && (this.lead || gapOf(c, you.at) < ROAM_PICK_M + 2))
      .sort((a, b) => gapOf(a, this.at) - gapOf(b, this.at));
    for (const c of list) {
      const m = this.met.get(c.id);
      if (m && this.clock - m.at < MET_S[c.kind]) continue;
      const n = m?.n ?? 0;
      if (this.rand() > LURE[c.kind] / (n + 1)) {
        this.met.set(c.id, { at: this.clock - MET_S[c.kind] + 25, n });
        continue;
      }
      this.met.set(c.id, { at: this.clock, n: n + 1 });
      this.fun = { c, step: 'watch', t: 0, dur: c.kind === 'helper' ? 0.7 + this.rand() * 0.5 : 2 + this.rand() * 1.2, n: 0, ring: [], ringGap: 0, spot: null, spotAt: -1, turned: this.clock };
      [this.mode, this.target, this.goal, this.planIn, this.there, this.v] = ['play', null, null, 0, false, 0];
      this.act('gaze', { happy: c.kind === 'helper' }, headOf(sub(coreOf(c, this.at)[0], this.at)));
      this.aim(c);
      return true;
    }
    return false;
  }

  /** 盯著牠：頭要轉幾度、抬頭幾度（看牠的頭；長身體的聞的時候看身上離牠最近的地方） */
  private aim(c: PalCritter, sniff = false): void {
    const body = sniff && c.body;
    const d = sub(body ? coreOf(c, this.at)[0] : (c.body?.nose ?? c.at), this.at);
    const rel = wrap(headOf(d) - this.heading);
    const up = body
      ? Math.atan2(0.15, Math.max(0.4, len(d) - c.body!.w)) / DEG
      : Math.atan2(c.z - (this.z + 0.32), Math.max(0.4, len(d) - (c.body ? 0.2 : c.r * 0.5))) / DEG;
    this.gaze = { look: Math.max(-80, Math.min(80, -rel)), up: Math.max(-15, Math.min(40, up)) };
  }

  /**
   * 看生物，一步一步：作品裡的生物 盯著看 → 慢慢靠近 → 保持一點距離伸長脖子聞 → 邀玩 → 繞一圈 → 再看一眼；
   * 建造小幫手 盯著看一下 → 跑過去 → 聞一聞 → 坐下來搖尾巴；看完回去逛
   */
  private play(dt: number, you: PalYou, s: number, step: PalStep, things?: PalThings, life?: PalLife): void {
    const f = this.fun;
    const c = f && life?.(this.at, SEE_M + 8).find((q) => q.id === f.c.id);
    // 不見了（拆掉、太遠了）、一下子跳很遠：不看了
    if (!f || !c || len(sub(c.at, f.c.at)) > 3) return this.done(you, s, step, things, life);
    const speed = len(sub(c.at, f.c.at)) / Math.max(dt, 1e-3);
    f.c = c;
    f.t += dt;
    const d = sub(coreOf(c, this.at)[0], this.at);
    const gap = gapOf(c, this.at);
    const face = headOf(d);
    this.aim(c, f.step === 'nose');
    const next = (to: FunStep, dur: number): void => void ([f.step, f.t, f.dur] = [to, 0, dur]);
    // 站著（盯著看、聞、邀玩、打招呼）的時候牠走到旁邊去了：轉過去（不要一直轉）
    const keep = (how: DogDo, more: Partial<DogSeg>): void => {
      this.advance(dt, 1);
      // 牠走過來太近了：往後退一點
      if (gap < 0.55 && gap > -1) {
        const u: Pt = [-d[0] / (len(d) || 1), -d[1] / (len(d) || 1)];
        const q: Pt = [this.at[0] + u[0] * 0.7 * dt, this.at[1] + u[1] * 0.7 * dt];
        const h = step(this.at, q, this.z);
        if (h !== null) [this.at, this.z] = [q, h];
      }
      if (!this.turn && Math.abs(wrap(face - this.heading)) > 60 && this.clock - f.turned > 1.5) {
        f.turned = this.clock;
        this.act(how, more, face);
      }
    };
    const helper = c.kind === 'helper';
    // 站著看、聞、玩的時候你走過來了：讓開，回去逛
    if (!this.lead && f.step !== 'creep' && f.step !== 'run' && f.step !== 'circle' && this.coming(you, len(sub(you.at, this.at)))) return this.done(you, s, step, things, life);
    switch (f.step) {
      case 'watch':
        keep('gaze', { happy: helper });
        if (f.t < f.dur) return;
        if (helper) return this.toward(f, 'run', c, 0.55, 2.6, step);
        if (gap < 1.3) {
          this.act('sniff', { reach: true }, face);
          return next('nose', 2.2 + this.rand());
        }
        return this.toward(f, 'creep', c, 0.9, this.creep(gap, speed), step);
      case 'creep':
      case 'run':
      case 'circle': {
        let at: Pt | null = null;
        if (f.step === 'circle') {
          // 現在要經過的那一點（跟著牠現在在哪），快到了換下一點
          while (f.ring.length && !at) {
            const q = this.ringAt(c, f.ring[0], f.ringGap);
            if (len(sub(q, this.at)) < 0.7) f.ring.shift();
            else at = q;
          }
          if (!at) return this.lastLook(f, face);
          // 牠走過來、身體擦到繞圈的路：先往外閃開一點再繞
          if (gap < 0.5) at = besideOf(c, this.at, 1.2);
        } else {
          // 夠近了就停下來聞（牠在走的話不用剛好走到那一點）
          if (gap < (f.step === 'run' ? 0.75 : 1.2) && this.clock - f.turned > 0.3) {
            f.turned = this.clock;
            this.act('sniff', { reach: true, happy: helper }, face);
            this.v = 0;
            return next('nose', helper ? 1.5 + this.rand() * 0.7 : 2.2 + this.rand());
          }
          // 走得到的地方（隔一下重找；牠的身體、旁邊的東西擋住就換一邊），都走不到就不看了
          if (!f.spot || this.clock - f.spotAt > 0.3) [f.spot, f.spotAt] = [this.reach(c, f.step === 'run' ? 0.55 : 0.9, step), this.clock];
          if (!f.spot) return this.done(you, s, step, things, life);
          at = f.spot;
        }
        if (this.target) {
          [this.target.at, this.target.face, this.goal] = [at, f.step === 'circle' ? c.at : coreOf(c, at)[0], at];
          if (f.step === 'creep') this.target.pace = this.creep(gap, speed);
        }
        this.travel(dt, you, s, step);
        // 走不過去（隔著牆、水）：不看了，回來跟著你
        if (this.mode !== 'play') return void ([this.fun, this.gaze] = [null, null]);
        if (this.there) {
          this.there = false;
          if (f.step === 'circle') return this.lastLook(f, face);
          return next('nose', helper ? 1.5 + this.rand() * 0.7 : 2.2 + this.rand());
        }
        if (f.t > 14) return f.step === 'circle' ? this.lastLook(f, face) : this.done(you, s, step, things, life);
        return;
      }
      case 'nose':
        keep('sniff', { reach: true, happy: helper });
        // 牠走開了：再靠過去（最多兩次）
        if (gap > 2.4 && f.n < 2) {
          f.n++;
          return this.toward(f, helper ? 'run' : 'creep', c, helper ? 0.55 : 0.9, helper ? 2.6 : this.creep(gap, speed), step);
        }
        if (f.t < f.dur) return;
        if (helper) {
          this.act('sit', { pet: true }, face);
          return next('greet', 2 + this.rand() * 1.2);
        }
        this.act('bow', { tail: 0 }, face);
        return next('bow', 2.4 + this.rand() * 1.2);
      case 'bow':
      case 'greet':
        keep(f.step === 'bow' ? 'bow' : 'sit', f.step === 'bow' ? { tail: 0 } : { pet: true });
        if (f.t < f.dur) return;
        if (f.step === 'greet' || !this.circle(f, c, step)) return this.lastLook(f, face);
        return;
      case 'after':
        keep('gaze', { happy: true });
        if (f.t >= f.dur) this.done(you, s, step, things, life);
        return;
    }
  }
  /** 靠近生物多快：遠的小跑步過去，剩 3 公尺慢慢走（牠在走的話跟得上） */
  private creep = (gap: number, speed: number): number => (gap > 3 ? 1.2 : Math.min(1.6, 0.45 + Math.max(0, speed - 0.2) * 1.2));
  /** 走到牠旁邊（離身體 gap 公尺、在小法這一邊；走不過去的換一邊）；都走不到就不看了 */
  private toward(f: Fun, to: FunStep, c: PalCritter, gap: number, pace: number, step: PalStep): void {
    const at = this.reach(c, gap, step);
    if (!at) {
      [f.step, f.spot] = [to, null];
      return;
    }
    this.target = { at, face: coreOf(c, at)[0], ms: 0, how: 'sniff', pace, more: { reach: true, happy: c.kind === 'helper' } };
    [this.goal, this.planIn, this.there] = [null, 0, false];
    [f.step, f.t, f.dur, f.spot, f.spotAt] = [to, 0, 10, at, this.clock];
  }
  /** 牠旁邊、離身體 gap 公尺、直直走得到的地方：先找小法這一邊，再往兩邊轉著找 */
  private reach(c: PalCritter, gap: number, step: PalStep): Pt | null {
    const a0 = headOf(sub(this.at, coreOf(c, this.at)[0]));
    for (const k of [0, 40, -40, 80, -80, 120, -120, 160, -160]) {
      const p = k ? this.ringAt(c, a0 + k, gap, len(sub(this.at, c.at))) : besideOf(c, this.at, gap);
      if (this.inLeash(p) && this.clear(this.at, p, this.z, step) !== null) return p;
    }
    return null;
  }
  /** 從牠身體往 deg 度那邊、離身體 gap 公尺的地方（長身體的繞著身體走，像跑道） */
  private ringAt(c: PalCritter, deg: number, gap: number, far = 3): Pt {
    const u = dirOf(deg);
    const [q] = coreOf(c, c.at);
    return besideOf(c, [q[0] + u[0] * Math.max(far, 0.5), q[1] + u[1] * Math.max(far, 0.5)], gap);
  }
  /** 在牠旁邊繞一圈（從牠看出去每 60 度一點、大約 300 度，走得到的才走）：回傳有沒有要繞 */
  private circle(f: Fun, c: PalCritter, step: PalStep): boolean {
    const GAP = 1.5;
    const a0 = headOf(sub(this.at, c.at));
    const way = this.rand() < 0.5 ? 1 : -1;
    const ring: number[] = [];
    let from = this.at;
    for (let k = 1; k <= 5; k++) {
      const a = a0 + way * 60 * k;
      const q = this.ringAt(c, a, GAP);
      if (!this.inLeash(q) || this.clear(from, q, this.z, step) === null) break;
      ring.push(a);
      from = q;
    }
    if (ring.length < 2) return false;
    [f.ring, f.ringGap, f.step, f.t, f.dur] = [ring, GAP, 'circle', 0, 10];
    this.target = { at: this.at, face: c.at, ms: 0, how: 'gaze', pace: 2, more: { happy: true } };
    [this.goal, this.planIn, this.there] = [null, 0, false];
    return true;
  }
  /** 最後再看牠一眼 */
  private lastLook(f: Fun, face: number): void {
    this.act('gaze', { happy: true }, face);
    [f.step, f.t, f.dur] = ['after', 0, 1 + this.rand() * 0.6];
  }
  /** 看完了：記下來（過一陣子才會再去看同一隻），回去逛（沒得逛就回來看你） */
  private done(you: PalYou, s: number, step: PalStep, things?: PalThings, life?: PalLife): void {
    const m = this.fun && this.met.get(this.fun.c.id);
    if (m && this.fun) {
      m.at = this.clock;
      // 牽繩太短過不去、只能遠遠看的：沒看過癮，過 15 秒還會想再看
      if (this.leash && (this.fun.step === 'watch' || this.fun.step === 'creep' || this.fun.step === 'run')) [m.at, m.n] = [this.clock - MET_S[this.fun.c.kind] + 15, Math.max(0, m.n - 1)];
    }
    [this.fun, this.target, this.mode] = [null, null, 'nose'];
    if (!this.roam(you, s, step, things, life)) this.follow();
  }

  /**
   * 自由探索：挑下一件事（你在走的話只挑你前面的）。你站很久了偶爾找地方趴著休息；好一陣子沒回來看你就回來坐在你面前；
   * 不然去聞附近的東西（離牠 SNIFF_R、離你 ROAM_PICK_M 公尺內走得到的），沒有的話走到附近一個地方聞聞地上、或停下來張望
   */
  private roam(you: PalYou, s: number, step: PalStep, things?: PalThings, life?: PalLife): boolean {
    // 帶路的照自己的步調逛（你在走是在跟著牠）
    const lead = this.lead;
    const walking = !lead && s > 0.4;
    if (life && this.lure(you, life, SEE_M)) return true;
    const hot = this.excite;
    const pick = (how: DogDo, at: Pt, face: Pt | null, ms: number, pace: number): boolean => {
      this.target = { at, face, ms, how, pace };
      [this.mode, this.goal, this.planIn, this.there] = ['nose', null, 0, false];
      return true;
    };
    const f: Pt = walking ? [you.vel[0] / s, you.vel[1] / s] : [0, 0];
    // 你在走：跑得比你快一點；你停著：慢慢走或小跑步
    const pace = walking ? Math.max(2.4, s * 1.8) : lead ? 0.75 + this.rand() * 0.8 + hot * (0.4 + this.rand() * 0.8) : 0.55 + this.rand() * 1.05 + hot * (0.6 + this.rand() * 1.4);
    // 你在走：照牠走到那裡的時候你會走到哪裡算（不然到了你已經走過去了）
    const youAt = (p: Pt): Pt => {
      const t = len(sub(p, this.at)) / pace;
      return walking ? [you.at[0] + you.vel[0] * t, you.at[1] + you.vel[1] * t] : you.at;
    };
    // 帶路的：往前走（離開你那邊），不要折回你身上
    const away = sub(this.at, you.at);
    const awayN = len(away);
    const ahead = (p: Pt): boolean => {
      if (lead) return awayN < 0.5 || ((p[0] - this.at[0]) * away[0] + (p[1] - this.at[1]) * away[1]) / awayN > -0.5;
      const y = youAt(p);
      return !walking || (p[0] - y[0]) * f[0] + (p[1] - y[1]) * f[1] > 1;
    };
    const tied = this.leash || this.calling;
    // 扣著牽繩：站的地方要在牽繩範圍裡（聞的東西可以再遠一點點，頭伸過去）
    const within = LEASH_M - 0.12;
    const inRange = (p: Pt, more = 0): boolean => len(sub(p, tied ? youAt(p) : lead ? this.at : youAt(p))) < (tied ? (lead ? 6 : within + more) : ROAM_PICK_M);
    // 你在走的時候聞短一點
    const sniffMs = (): number => (walking ? 0.4 : 1) * (1 - 0.3 * hot) * (SNIFF_MS[0] + this.rand() * (SNIFF_MS[1] - SNIFF_MS[0]));
    if (!walking) {
      const r = this.rand();
      // 你站越久越想趴著
      if (this.still > REST_AFTER_S && r < Math.min(0.45, 0.15 + (this.still - REST_AFTER_S) / 150) * (1 - hot) * (lead ? 0.4 : 1)) return pick('lie', this.at, null, REST_MS[0] + this.rand() * (REST_MS[1] - REST_MS[0]), 0);
      // 帶路的：偶爾回頭看你有沒有跟上
      if (lead) {
        if (r > 0.86) {
          this.sinceYou = 0;
          return pick('idle', this.at, you.at, 1200 + this.rand() * 900, 0);
        }
      } else if (len(sub(you.at, this.at)) > (tied ? 1.2 : 3.5) && (r > 0.85 || this.sinceYou > CHECK_S)) {
        this.follow();
        return true;
      }
    }
    // 有時候不找東西，隨便走走（聞聞地上、張望）
    const wander = !walking && this.rand() < 0.35;
    const list = (wander ? [] : (things?.(this.at, SNIFF_R) ?? []))
      .filter(({ at: p }) => len(sub(p, this.at)) > 0.9 && inRange(p, 0.5) && ahead(p) && !this.sniffed.some((q) => len(sub(p, q)) < 1.2))
      // 沒去過的地方的東西比較想去
      .map(({ at: p, kind }) => ({ p, kind, k: len(sub(p, this.at)) * (0.6 + this.rand()) * (this.novel(p) ? 0.5 : 1) }))
      .sort((a, b) => a.k - b.k)
      .slice(0, 6);
    for (const { p, kind } of list) {
      const at = this.approach(p, step);
      if (!at || (tied && (!inRange(at) || (!lead && !walking && this.across(at, you))))) continue;
      this.sniffed = [...this.sniffed.slice(-3), p];
      pick('sniff', at, p, sniffMs(), pace);
      this.target!.kind = kind;
      return true;
    }
    // 走到附近一個地方（你在走的話到你前面 4～9 公尺）：先挑沒去過的地方，都去過了才隨便挑
    // 扣著牽繩：你在走就走在你旁邊、前面，不另外找地方；停下來的時候在牽繩範圍裡走走
    if (tied && walking) return false;
    let spare: Pt | null = null;
    for (let i = 0; i < 10; i++) {
      let p: Pt;
      if (tied && !lead) {
        const [a, d] = [this.rand() * 360, 0.85 + this.rand() * (within - 0.9)];
        p = [you.at[0] + Math.sin(a * DEG) * d, you.at[1] + Math.cos(a * DEG) * d];
        if (this.across(p, you)) continue;
      } else if (walking) {
        const [fw, side] = [4 + this.rand() * 5, (this.rand() - 0.5) * 6];
        const q: Pt = [you.at[0] + f[0] * fw + f[1] * side, you.at[1] + f[1] * fw - f[0] * side];
        // 牠走過去的時候你也往前走了：q 跟著往前挪（算兩次就夠準）
        p = q;
        for (let k = 0; k < 2; k++) {
          const y = youAt(p);
          p = [q[0] + y[0] - you.at[0], q[1] + y[1] - you.at[1]];
        }
      } else {
        const [a, d] = [this.rand() * 360, lead ? 3 + this.rand() * (6 + 3 * hot) : 2 + this.rand() * (5 + 2 * hot)];
        p = [this.at[0] + Math.sin(a * DEG) * d, this.at[1] + Math.cos(a * DEG) * d];
      }
      if (len(sub(p, this.at)) < (tied && !lead ? 0.6 : 1.5) || !inRange(p) || this.clear(this.at, p, this.z, step) === null) continue;
      if (!this.novel(p) && i < 9) {
        spare ??= p;
        continue;
      }
      return this.wander(p, walking, pace, sniffMs, pick);
    }
    return spare ? this.wander(spare, walking, pace, sniffMs, pick) : false;
  }
  /** 直直走到 p 會不會從你身上走過去 */
  private across(p: Pt, you: PalYou): boolean {
    const to = sub(p, this.at);
    const m = len(to) || 1;
    const t = Math.max(0, Math.min(1, ((you.at[0] - this.at[0]) * to[0] + (you.at[1] - this.at[1]) * to[1]) / (m * m)));
    return len(sub([this.at[0] + to[0] * t, this.at[1] + to[1] * t], you.at)) < 0.6;
  }
  /** 走到 p：聞聞地上（朝走過去的方向低頭）、或停下來往隨便一個方向張望 */
  private wander(p: Pt, walking: boolean, pace: number, sniffMs: () => number, pick: (how: DogDo, at: Pt, face: Pt | null, ms: number, pace: number) => boolean): boolean {
    const u = sub(p, this.at);
    const n = len(u);
    if (this.rand() < 0.5) return pick('sniff', p, [p[0] + (u[0] / n) * 0.5, p[1] + (u[1] / n) * 0.5], sniffMs(), pace);
    // 你在走的話回頭看你、等你走過來一下
    if (walking) return pick('idle', p, null, 900 + this.rand() * 1200, pace);
    const g = dirOf(this.rand() * 360);
    return pick('idle', p, [p[0] + g[0], p[1] + g[1]], 2000 + this.rand() * 2500, pace);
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
  /** 坐下來看你（被點了的那種坐：轉過來、抬頭、開心地搖尾巴）；坐幾秒再去逛（fed：剛吃完） */
  private sit(you: PalYou, fed = false): void {
    this.anchor = [you.at[0], you.at[1]];
    this.sinceYou = 0;
    // 興奮的時候坐不住（剛吃完的照樣坐著看你一下）
    this.curious = (STAY_S[0] + this.rand() * (STAY_S[1] - STAY_S[0])) * (fed ? 1 : 1 - 0.5 * this.excite);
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
    if (this.mode === 'nose' || this.mode === 'play') {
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
    const seek = (this.mode === 'nose' || this.mode === 'hug' || this.mode === 'play') && this.target ? this.target : null;
    const walking = !come && !seek && this.still < 0.35;
    this.planIn -= dt;
    if (this.planIn <= 0 || !this.goal) {
      this.planIn = 0.2;
      if (seek) {
        this.goal = seek.at;
        this.direct = this.clear(this.at, seek.at, this.z, step) !== null;
        this.noWay = false;
        // 看生物的時候走不過去（牠走過來擋住了）：換一邊（play 會重找）、繞圈的跳過這一點
        if (!this.direct && this.mode === 'play' && this.fun) {
          if (this.fun.step === 'circle') this.fun.ring.shift();
          else this.fun.spot = null;
        } else if (!this.direct) {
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
        this.act(seek.how, seek.more ?? (seek.how === 'lie' ? { rest: this.rand() < 0.35 } : {}), headOf(sub(seek.face ?? you.at, this.at)));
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
    const top = (this.mode === 'nose' || this.mode === 'play') && this.target ? this.target.pace : Math.max(3.4, s * 1.35 + 1);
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
    // 牽繩快拉直了：往外的部分慢下來（最多跟你走的一樣快）
    if (this.leash && near > LEASH_M - 0.35) {
      const u: Pt = [off[0] / near, off[1] / near];
      const out = want[0] * u[0] + want[1] * u[1];
      const most = Math.max(0, you.vel[0] * u[0] + you.vel[1] * u[1]) + Math.max(0, LEASH_M - 0.03 - near) * 4;
      if (out > most) want = [want[0] - u[0] * (out - most), want[1] - u[1] * (out - most)];
    }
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
    // 扣著牽繩：走在你旁邊前面一點，停下來坐在牽繩範圍裡
    const want = this.spot(
      you,
      deg,
      this.leash || this.calling
        ? walking
          ? [[1.45, 0.8 * k], [1.45, -0.8 * k], [0.8, 0.9 * k], [0.8, -0.9 * k], [-0.2, 0.9 * k], [-0.2, -0.9 * k], [-1.1, 0.3 * k]]
          : [[1.65, 0.35 * k], [1.65, -0.35 * k], [1.4, 0.5 * k], [1.4, -0.5 * k], [0.8, 0.9 * k], [0.8, -0.9 * k], [0, 1.1 * k], [0, -1.1 * k], [-1.2, 0]]
        : walking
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
  let q = dogPose(p.seg, p.e, p.turn ? wrap(p.turn[1] - p.turn[0]) : 0);
  // 盯著生物：頭轉過去、抬頭看牠（邀玩的時候本來就抬頭，牠很高才再抬；坐著的抬少一點）
  if (p.gaze && p.aimK > 0.001) {
    const k = p.aimK;
    const g = p.gaze;
    const up = p.seg.do === 'bow' ? Math.max(0, g.up - 8) : p.seg.do === 'sit' ? 0.7 * g.up : g.up;
    q = { ...q, nod: Math.max(-60, q.nod - up * k), look: q.look + (g.look - q.look) * k };
  }
  if (p.eaten === null) return q;
  const k = Math.min(1, q.nod / 53);
  return { ...q, lean: q.lean * 0.5, nod: k * (24 + 7 * Math.sin((2 * Math.PI * p.e) / 360)), tongue: false };
};
