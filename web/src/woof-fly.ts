/**
 * 汪星可以駕駛的作品怎麼飛（2026-12-29 使用者問小幫手能不能蓋「可以飛的」、「如果是我想駕駛的可以嗎」，看了評估說「請幫我做」）：
 * 往前推加速、放開慢慢停、停在半空不會掉；上升、下降、轉彎；碰到房子、別的作品沿著滑開或停住，不會壞；最高離地 CEILING_M，
 * 國館上空可以飛過去，但不能降落（PARK_TOP_M 以下進不去）。純函式（不用 three.js），畫面在 park3d.ts、woof-build3d.ts。
 *
 * 位置是中間轉動的那一點（Craft.c）在汪星的公尺座標，z 是作品的地面（up = 0）在多高，h 是往前飛的方向（弧度，0 北、順時針）
 */
import type { Craft } from './woof-build';
import type { Pt } from './woof-land';

export interface FlyPose {
  at: Pt;
  z: number;
  h: number;
}
export interface Fly extends FlyPose {
  /** 往前（倒退是負的）、往上多快（公尺／秒），轉多快（弧度／秒，往右是正的） */
  v: number;
  up: number;
  turn: number;
}
/** 飛的那裡有什麼 */
export interface Sky {
  /** 地面、水面多高 */
  ground(p: Pt): number;
  /** 這一點上下實心的地方（房子、別的作品）：[底, 頂] */
  solids(p: Pt): Array<[number, number]>;
  /** 國館裡面 */
  park(p: Pt): boolean;
  /** 飛得到的範圍裡面（汪星的台北市和旁邊一點的海） */
  inside(p: Pt): boolean;
}
/** 離地最高、國館上空最低（國館的地面是 0，屋頂 30 公尺）、最快上升下降、倒退最快、按住 Shift 最快（公尺、公尺／秒） */
export const CEILING_M = 300;
export const PARK_TOP_M = 42;
export const CLIMB = 9;
const BACK = 6;
export const FLY_FAST = 120 / 3.6;
/** 轉彎：停著、最快的時候每秒最多幾弧度 */
const TURN = [1.05, 0.6] as const;
/** 往前飛的時候離底下的東西至少留多高 */
const SKIM_M = 2;
/** 比底部高不到這麼多的算踩在上面，不算撞到 */
const LEDGE_M = 0.45;

export const wrapAngle = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
/** 作品的座標（從 Craft.c 算）→ 汪星 */
export const craftPoint = (c: Craft, q: FlyPose, p: Pt): Pt => {
  // 模型要轉的角度：座位面向的方向轉到 h
  const a = q.h - (c.turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const [x, y] = [p[0] - c.c[0], p[1] - c.c[1]];
  return [q.at[0] + x * cos + y * sin, q.at[1] - x * sin + y * cos];
};
/** 汪星 → 作品的座標 */
export const craftLocal = (c: Craft, q: FlyPose, p: Pt): Pt => {
  const a = q.h - (c.turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const [e, n] = [p[0] - q.at[0], p[1] - q.at[1]];
  return [c.c[0] + e * cos - n * sin, c.c[1] + e * sin + n * cos];
};
/** 停在原地的樣子：作品的中心 c、朝 heading 度、地面高 base */
export const craftHome = (c: Craft, at: Pt, heading: number, base: number): FlyPose => {
  const a = (heading * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  return { at: [at[0] + c.c[0] * cos + c.c[1] * sin, at[1] - c.c[0] * sin + c.c[1] * cos], z: base, h: wrapAngle(a + (c.turn * Math.PI) / 180) };
};

/** 這裡底下最高的東西多高（地面、水面、屋頂、別的作品）；park：是國館擋著（不能再低，也不能降落） */
export function floorUnder(q: FlyPose, c: Craft, sky: Sky): { z: number; park: boolean } {
  let z = -Infinity;
  const low = q.z + c.lo;
  for (const b of c.probe) {
    const p = craftPoint(c, q, b);
    z = Math.max(z, sky.ground(p));
    for (const [, hi] of sky.solids(p)) if (hi <= low + LEDGE_M) z = Math.max(z, hi);
  }
  return sky.park(q.at) && z < PARK_TOP_M ? { z: PARK_TOP_M, park: true } : { z, park: false };
}
/** 這個位置撞到幾個地方（0 是沒撞到）：房子、別的作品、國館上空太低、飛出範圍 */
function bumps(q: FlyPose, c: Craft, sky: Sky): { n: number; why: Bump | null } {
  if (!sky.inside(q.at)) return { n: 100, why: 'edge' };
  const [low, top] = [q.z + c.lo, q.z + c.hi];
  if (sky.park(q.at) && low < PARK_TOP_M - LEDGE_M) return { n: 100, why: 'park' };
  let n = 0;
  for (const b of c.probe) if (sky.solids(craftPoint(c, q, b)).some(([lo, hi]) => hi > low + LEDGE_M && lo < top - 0.05)) n++;
  return { n, why: n ? 'wall' : null };
}
export type Bump = 'wall' | 'park' | 'edge';
export interface FlyStep extends Fly {
  /** 這一格撞到什麼（沒有是 null） */
  hit: Bump | null;
  /** 停在地上（或屋頂、別的作品上）；park：被國館擋著，不能降落 */
  down: boolean;
  park: boolean;
  /** 底部離底下多高、離地面（不算房子）多高 */
  gap: number;
  alt: number;
}

const toward = (v: number, to: number, step: number): number => (Math.abs(to - v) <= step ? to : v + Math.sign(to - v) * step);

/**
 * 飛的這一格：gas 往前 1、往後 -1（先煞車再慢慢倒退），turn 往右 1，lift 往上 1、往下 -1；max 最快多快（公尺／秒）。
 * 停在地上往前推會先自己升起來一點；快到地面自己放慢，不會摔下去。一格走太遠的切成幾次，不會穿過房子
 */
export function flyStep(f: Fly, c: Craft, ctl: { gas: number; turn: number; lift: number }, dt: number, max: number, sky: Sky): FlyStep {
  const n = Math.max(1, Math.min(8, Math.ceil((Math.max(Math.abs(f.v), max * 0.3) * dt) / 0.9)));
  let s = flyBit(f, c, ctl, dt / n, max, sky);
  let hit = s.hit;
  for (let i = 1; i < n; i++) {
    s = flyBit(s, c, ctl, dt / n, max, sky);
    hit ??= s.hit;
  }
  return { ...s, hit };
}
function flyBit(f: Fly, c: Craft, { gas, turn, lift }: { gas: number; turn: number; lift: number }, dt: number, max: number, sky: Sky): FlyStep {
  const under = floorUnder(f, c, sky);
  const gap0 = f.z + c.lo - under.z;
  // 前後
  const go = Math.abs(gas) > 0.05 ? gas : 0;
  const want = go > 0 ? max * go : go < 0 ? BACK * go : 0;
  const rate = go > 0 && f.v >= 0 && want > f.v ? 5 + max * 0.12 : go < 0 && f.v > 0 ? 14 : go !== 0 && Math.sign(want) !== Math.sign(f.v) ? 14 : 4.5;
  let v = toward(f.v, want, rate * dt);
  // 轉彎
  const lim = TURN[0] + (TURN[1] - TURN[0]) * Math.min(1, Math.abs(f.v) / FLY_FAST);
  const spin = toward(f.turn, (Math.abs(turn) > 0.05 ? turn : 0) * lim, 3.2 * dt);
  // 上下：在地上往前推先升起來；快到底下的東西、快到最高的時候慢下來
  const alt0 = f.z + c.lo - sky.ground(f.at);
  let rise = Math.abs(lift) > 0.05 ? lift * CLIMB : 0;
  if (!rise && (go > 0 || f.v > 1) && gap0 < SKIM_M) rise = 3.5;
  if (rise < 0) rise = Math.max(rise, -(0.8 + gap0 * 1.1));
  if (rise > 0) rise = Math.min(rise, Math.max(0, (CEILING_M - alt0) * 0.8));
  let up = toward(f.up, rise, (rise > f.up ? 12 : 16) * dt);
  if (up < 0) up = Math.max(up, -(0.8 + Math.max(0, gap0) * 1.1));
  const b0 = bumps(f, c, sky);
  let hit: Bump | null = null;
  const fits = (q: FlyPose): boolean => {
    const b = bumps(q, c, sky);
    // 本來就碰著的（旁邊的東西後來才載入、停在太擠的地方）：沒有更糟就可以，才出得來
    if (b.n === 0 || (b.why === b0.why && b.n <= b0.n && (b.why !== 'park' || q.z > f.z))) return true;
    hit ??= b.why;
    return false;
  };
  let q: FlyPose = { at: f.at, z: f.z, h: f.h };
  // 上下動（頭上有東西就停）
  if (up) {
    const p = { ...q, z: q.z + up * dt };
    if (up < 0 || fits(p)) q = p;
    else up = 0;
  }
  // 轉（旁邊有東西轉不過去就不轉）
  let turned = spin;
  if (spin) {
    const p = { ...q, h: wrapAngle(q.h + spin * dt) };
    if (fits(p)) q = p;
    else turned = 0;
  }
  // 往前：撞到就找旁邊滑得過去的方向（越斜走得越少），都不行就停下來
  if (v) {
    const move = (a: number, k: number): FlyPose => {
      const h = q.h + a;
      const p = { ...q, at: [q.at[0] + Math.sin(h) * v * k * dt, q.at[1] + Math.cos(h) * v * k * dt] as Pt };
      // 前面的地比較高：跟著升上去（坡、屋頂邊的矮牆）
      const g = floorUnder(p, c, sky);
      return g.park ? p : { ...p, z: Math.max(p.z, g.z - c.lo) };
    };
    const ahead = move(0, 1);
    if (fits(ahead)) q = ahead;
    else {
      let slid: FlyPose | null = null;
      for (const a of [0.3, 0.6, 0.9, 1.2, 1.45]) {
        for (const s of turned < 0 ? [-1, 1] : [1, -1]) {
          const p = move(a * s, Math.cos(a) * 0.95);
          if (fits(p)) {
            slid = p;
            // 斜斜擦過去慢一點，快正面撞上的一下子就慢下來
            v *= Math.max(0, 1 - (0.6 + 5 * (1 - Math.cos(a))) * dt);
            break;
          }
        }
        if (slid) break;
      }
      if (slid) q = slid;
      else v = 0;
    }
  }
  // 不會低過底下的東西
  const g = floorUnder(q, c, sky);
  let gap = q.z + c.lo - g.z;
  if (gap < 0.02 && !(g.park && gap < -LEDGE_M)) {
    q = { ...q, z: g.z - c.lo };
    gap = 0;
    if (up < 0) up = 0;
  }
  const down = gap < 0.05 && !g.park;
  // 停在地上：沒有推的時候不會在地上滑
  if (down && !go && up <= 0) v = toward(v, 0, 12 * dt);
  return { ...q, v, up, turn: turned, hit, down, park: g.park, gap, alt: q.z + c.lo - sky.ground(q.at) };
}

/** 飛的時候鏡頭在後面多遠：最近、最遠、一開始（公尺，照作品多大） */
export const flyCam = (c: Craft): [number, number, number] => {
  const r = Math.max(c.r, (c.hi - c.lo) / 2);
  return [r * 1.25 + 2, 60, r * 2 + 5];
};
/** 拉近拉遠：v 是滾輪累積到哪、d 這次拉多少；拉到最近再往前拉就坐到座位上看（cam 是 0） */
export function flyZoom(cam: readonly [number, number, number], v: number, d: number): { v: number; cam: number } {
  const n = Math.min(cam[1], Math.max(cam[0] - 2, v + d * (1 + v / 30)));
  return { v: n, cam: n < cam[0] - 1 ? 0 : Math.max(cam[0], n) };
}

/** 下來站哪裡：座位旁邊、作品外面 0.6 公尺起一圈圈找，站得住、跟作品底部差不多高（stand 回傳那裡的地面，站不住是 null） */
export function getOffSpot(q: FlyPose, c: Craft, stand: (p: Pt) => number | null): Pt | null {
  const seat = craftPoint(c, q, [c.seat[0], c.seat[1]]);
  const low = q.z + c.lo;
  let best: { p: Pt; d: number } | null = null;
  for (let r = 0.8; r <= c.r + 7; r += 0.6)
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const p: Pt = [q.at[0] + Math.sin(a) * r, q.at[1] + Math.cos(a) * r];
      const l = craftLocal(c, q, p);
      if (l[0] > c.box[0] - 0.6 && l[0] < c.box[2] + 0.6 && l[1] > c.box[1] - 0.6 && l[1] < c.box[3] + 0.6) continue;
      const d = Math.hypot(p[0] - seat[0], p[1] - seat[1]);
      if (best && d >= best.d) continue;
      const z = stand(p);
      if (z !== null && Math.abs(z - low) < 2.5) best = { p, d };
    }
  return best?.p ?? null;
}

/** 你走遠了，它自己飛回原來的地方：先升高、直直飛過去、再降下來；到了回傳 null */
export function homeStep(f: Fly, home: FlyPose, c: Craft, dt: number, ground: (p: Pt) => number): Fly | null {
  const d = Math.hypot(home.at[0] - f.at[0], home.at[1] - f.at[1]);
  if (d < 0.5) {
    const z = Math.max(home.z, f.z - Math.min(10, 0.6 + (f.z - home.z) * 0.9) * dt);
    if (z - home.z < 0.03) return null;
    return { at: home.at, z, h: f.h + wrapAngle(home.h - f.h) * Math.min(1, dt * 2.5), v: 0, up: -1, turn: 0 };
  }
  // 近的飛低一點就好
  const cruise = Math.max(ground(f.at), home.z) + Math.min(70, 6 + d * 0.5);
  const up = Math.max(-8, Math.min(11, (cruise - f.z) * 0.9));
  const face = Math.atan2(home.at[0] - f.at[0], home.at[1] - f.at[1]);
  const h = f.h + wrapAngle(face - f.h) * Math.min(1, dt * 1.8);
  // 升得夠高、轉過去了才往前
  const free = Math.min(1, Math.max(0, (f.z - Math.max(ground(f.at), home.z)) / Math.min(20, 3 + d * 0.2)));
  const v = Math.min(32, f.v + 10 * dt, 1.5 + d * 0.7) * Math.max(0.05, Math.cos(wrapAngle(face - h))) * free;
  const step = Math.min(d, Math.max(0.3, v) * dt);
  return { at: [f.at[0] + ((home.at[0] - f.at[0]) / d) * step, f.at[1] + ((home.at[1] - f.at[1]) / d) * step], z: f.z + up * dt, h: wrapAngle(h), v, up, turn: 0 };
}
