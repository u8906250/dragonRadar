/**
 * 汪星作品裡的生物（2026-12-17 使用者說要有機的生命體：軟的身體、會動）：一隻是一份資料（骨架、眼睛、身上長的東西、走多遠），不是程式。
 * 這裡是純函式（不用 three.js）：格式的檢查、骨架、長出一整張沒有接縫的皮、在地盤裡怎麼走、每一刻的姿勢；woof-creature3d.ts 畫出來，worker 檢查用同一份。
 *
 * 座標跟作品一樣：[往右, 往前, 往上] 公尺，從零件的 at 算（腳踩的地面是 0）。
 * 骨架是一顆顆球連成的樹，球和它連的那一顆中間自己長出圓圓的肉，全部融成一張皮。
 * 走到哪、在做什麼只看現在幾點（大家看到的一樣、不用存）；抬頭看你只有你自己看得到。
 */
import type { BuildPart, V3 } from './woof-build';
import { hash, type Pt } from './woof-land';

export const BONE_ROLES = {
  body: '身體：會呼吸（預設；接在別的後面的照前一顆的）',
  head: '脖子、頭：有人靠近會轉過去看、吃草時低頭',
  leg: '腳：第一顆是接在身體上的大腿根（跟著身體），再來是膝蓋（可以不要），最後一顆是腳掌；走路自己會踩步',
  tail: '尾巴、觸手：會搖',
  ear: '耳朵：第一顆接在頭上，後面的會動',
  wing: '翅膀、鰭：第一顆接在身體上，後面的會慢慢拍',
} as const;
export type BoneRole = keyof typeof BONE_ROLES;
export interface CreatureBone {
  /** 名字（英文），接在哪一顆後面（第一顆不用寫） */
  n: string;
  to?: string;
  p: V3;
  r: number;
  role?: BoneRole;
  color?: string;
  /** 另一邊也長一顆（左右相反）；接在左右都有的後面的自己就會有 */
  mirror?: boolean;
}
export interface Creature {
  bones: CreatureBone[];
  /** 眼睛：自己貼到皮上、左右各一隻（at 的右是 0 就一隻），會眨眼、睡覺閉起來 */
  eyes?: { to: string; at: V3; r: number; color?: string };
  /** 長在身上的零件（角、鼻子、背上的花和小樹）：跟著 to 那一顆動，at 從生物的腳底中間算 */
  on?: Array<BuildPart & { to: string; mirror?: boolean }>;
  belly?: string;
  patches?: { color: string; size?: number };
  /** 身上的毛、青苔多長（公尺） */
  fuzz?: number;
  /** 手腳跟身體融在一起多少（0～1，預設 0.5） */
  blend?: number;
  /** 晚上自己會亮多少（0～1） */
  glow?: number;
  /** 離 at 最遠走多遠（公尺，0 是待在原地）、一秒走幾公尺（沒寫照腳多長）、什麼時候睡 */
  roam?: number;
  speed?: number;
  sleep?: 'night' | 'day' | 'never';
}
/** 2026-12-21 使用者說作品除了國館、別人的作品、不能做人，其他不需要限制：放寬（原本骨頭 40、60，身上 40 個，地盤 12、大小 12 公尺） */
export const CREATURE_LIMITS = { bones: 80, nodes: 120, on: 120, roam: 60, size: 40, fuzz: 0.3 } as const;
/** 皮大概幾個三角形（格子的大小照這個算）、毛最多幾根 */
export const SKIN_TRIS = 9000;
export const FUZZ_MAX = 6000;

// ---- 檢查
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const vec3 = (v: unknown): V3 | null => (Array.isArray(v) && v.length === 3 && v.every(isNum) ? (v.map(r3) as V3) : null);
const COLOR = /^#[0-9a-f]{6}$/i;
const NAME = /^[a-z][a-z0-9_-]{0,20}$/i;
const KEYS = new Set(['bones', 'eyes', 'on', 'belly', 'patches', 'fuzz', 'blend', 'glow', 'roam', 'speed', 'sleep']);
/** 檢查 life：對的整理好，不對的丟出說明；part 檢查一個普通的零件（woof-build.ts 給的） */
export function parseCreature(raw: unknown, part: (raw: unknown) => BuildPart | string): Creature | string {
  if (!isObj(raw)) return 'a creature needs life {bones: [...]}';
  const odd = Object.keys(raw).filter((k) => !KEYS.has(k));
  if (odd.length) return `life: unknown field ${odd.join(', ')} (fields: ${[...KEYS].join(', ')})`;
  if (!Array.isArray(raw.bones) || raw.bones.length < 2 || raw.bones.length > CREATURE_LIMITS.bones) return `life.bones must be a list of 2–${CREATURE_LIMITS.bones} bones`;
  const bones: CreatureBone[] = [];
  const names = new Set<string>();
  for (const [i, x] of raw.bones.entries()) {
    const at = `life.bones[${i}]`;
    if (!isObj(x) || typeof x.n !== 'string' || !NAME.test(x.n)) return `${at}: n must be a short name (a-z, 0-9, _)`;
    if (names.has(x.n)) return `${at}: there is already a bone called ${x.n}`;
    if (i === 0 ? x.to !== undefined : typeof x.to !== 'string' || !names.has(x.to)) return i === 0 ? `${at}: the first bone has no "to"` : `${at}: to must be the name of an earlier bone`;
    const p = vec3(x.p);
    if (!p || p.some((v) => Math.abs(v) > CREATURE_LIMITS.size)) return `${at}: p must be [right, forward, up] in metres from the creature's feet`;
    if (!isNum(x.r) || x.r < 0.01 || x.r > 4) return `${at}: r must be 0.01–4`;
    const b: CreatureBone = { n: x.n, ...(i ? { to: x.to as string } : {}), p, r: r3(x.r) };
    if (x.role !== undefined) {
      if (typeof x.role !== 'string' || !Object.prototype.hasOwnProperty.call(BONE_ROLES, x.role)) return `${at}: role must be one of ${Object.keys(BONE_ROLES).join(', ')}`;
      if (i === 0 && x.role !== 'body') return `${at}: the first bone is the body`;
      b.role = x.role as BoneRole;
    }
    if (x.color !== undefined) {
      if (typeof x.color !== 'string' || !COLOR.test(x.color)) return `${at}: color must be #rrggbb`;
      b.color = x.color.toLowerCase();
    }
    if (typeof x.mirror === 'boolean') b.mirror = x.mirror;
    names.add(x.n);
    bones.push(b);
  }
  const c: Creature = { bones };
  const nodes = skeletonOf(c).nodes;
  if (nodes.length > CREATURE_LIMITS.nodes) return `life.bones: ${nodes.length} bones with the mirrored ones, max ${CREATURE_LIMITS.nodes}`;
  const lone = nodes.findIndex((q, i) => q.role === 'leg' && q.first === i && !nodes.some((w) => w.parent === i));
  if (lone >= 0) return `life.bones: leg ${nodes[lone].name} needs at least two bones: where it joins the body, (a knee,) and the foot`;
  const low = Math.min(...nodes.map((q) => q.p[2] - q.r));
  if (low < -0.15) return `life.bones: the creature reaches ${(-low).toFixed(2)} m below its feet; p[2] - r should be about 0 for feet`;
  if (raw.eyes !== undefined) {
    const e = raw.eyes;
    const at = isObj(e) ? vec3(e.at) : null;
    if (!isObj(e) || typeof e.to !== 'string' || !names.has(e.to) || !at || !isNum(e.r) || e.r < 0.005 || e.r > 1) return 'life.eyes needs to (a bone), at [right, forward, up] and r 0.005–1';
    c.eyes = { to: e.to, at: [Math.abs(at[0]), at[1], at[2]], r: r3(e.r) };
    if (e.color !== undefined) {
      if (typeof e.color !== 'string' || !COLOR.test(e.color)) return 'life.eyes: color must be #rrggbb';
      c.eyes.color = e.color.toLowerCase();
    }
  }
  if (raw.on !== undefined) {
    if (!Array.isArray(raw.on) || raw.on.length > CREATURE_LIMITS.on) return `life.on must be a list of up to ${CREATURE_LIMITS.on} parts`;
    c.on = [];
    for (const [i, x] of raw.on.entries()) {
      if (!isObj(x) || typeof x.to !== 'string' || !names.has(x.to)) return `life.on[${i}]: to must be the name of a bone`;
      if (x.s === 'creature') return `life.on[${i}]: a creature cannot carry another creature`;
      const { to, mirror, ...rest } = x;
      const p = part(rest);
      if (typeof p === 'string') return `life.on[${i}]: ${p}`;
      c.on.push({ ...p, to: to as string, ...(mirror === true ? { mirror: true } : {}) });
    }
  }
  if (raw.belly !== undefined) {
    if (typeof raw.belly !== 'string' || !COLOR.test(raw.belly)) return 'life.belly must be #rrggbb';
    c.belly = raw.belly.toLowerCase();
  }
  if (raw.patches !== undefined) {
    const p = raw.patches;
    if (!isObj(p) || typeof p.color !== 'string' || !COLOR.test(p.color) || (p.size !== undefined && (!isNum(p.size) || p.size < 0.03 || p.size > 5))) return 'life.patches needs color #rrggbb and maybe size 0.03–5';
    c.patches = { color: p.color.toLowerCase(), ...(isNum(p.size) ? { size: r3(p.size) } : {}) };
  }
  const ranges = { fuzz: [0, CREATURE_LIMITS.fuzz], blend: [0, 1], glow: [0, 1], roam: [0, CREATURE_LIMITS.roam], speed: [0.03, 2.5] } as const;
  for (const [k, [lo, hi]] of Object.entries(ranges)) {
    const v = raw[k];
    if (v === undefined) continue;
    if (!isNum(v) || v < lo || v > hi) return `life.${k} must be ${lo}–${hi}`;
    c[k as keyof typeof ranges] = r3(v);
  }
  if (raw.sleep !== undefined) {
    if (raw.sleep !== 'night' && raw.sleep !== 'day' && raw.sleep !== 'never') return 'life.sleep must be night, day or never';
    c.sleep = raw.sleep;
  }
  return c;
}

// ---- 骨架
export interface Node {
  name: string;
  p: V3;
  r: number;
  parent: number;
  role: BoneRole;
  color?: string;
  /** 右邊 1、左邊 -1、中間 0 */
  side: number;
  /** 這一條（腳、尾巴、脖子…）的第一顆；自己是這一條的第幾顆（從 0） */
  first: number;
  order: number;
}
interface Leg {
  hip: number;
  /** 中間彎的那一顆（沒有膝蓋的是 -1）、腳掌 */
  knee: number;
  foot: number;
  /** 走路時第幾個踩（0～1） */
  phase: number;
}
export interface Skeleton {
  nodes: Node[];
  legs: Leg[];
  /** 腿多長、身體前後多長、身體左右多寬、最遠離中心多遠、多高 */
  legLen: number;
  len: number;
  half: number;
  back: number;
  front: number;
  reach: number;
  height: number;
  /** 身體最低的地方離地多高；趴下時降多少（整個肚子貼到地上） */
  clear: number;
  drop: number;
  /** 沒有腳、身體又離地：飄著的 */
  floats: boolean;
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export function skeletonOf(c: Pick<Creature, 'bones'>): Skeleton {
  const nodes: Node[] = [];
  const at = new Map<string, number>();
  const twin = new Map<string, number>();
  for (const b of c.bones) {
    const add = (name: string, p: V3, parent: number, other: boolean): number => {
      const up = nodes[parent];
      const role = b.role ?? up?.role ?? 'body';
      const same = !!up && up.role === role;
      const i = nodes.push({ name, p, r: b.r, parent, role, color: b.color, side: Math.abs(p[0]) < 0.01 ? 0 : Math.sign(p[0]), first: nodes.length, order: 0 }) - 1;
      if (same) [nodes[i].first, nodes[i].order] = [up.first, up.order + 1];
      (other ? twin : at).set(b.n, i);
      return i;
    };
    const up = b.to === undefined ? -1 : at.get(b.to)!;
    const upTwin = b.to === undefined ? undefined : twin.get(b.to);
    add(b.n, b.p, up, false);
    if (b.mirror ?? upTwin !== undefined) add(`${b.n}'`, [-b.p[0], b.p[1], b.p[2]], upTwin ?? up, true);
  }
  const trunk = nodes.filter((q) => q.role === 'body');
  const back = Math.min(...trunk.map((q) => q.p[1] - q.r));
  const front = Math.max(...trunk.map((q) => q.p[1] + q.r));
  // 腳：從大腿根往下，最深的那一顆是腳掌
  const legs: Leg[] = [];
  nodes.forEach((q, i) => {
    if (q.role !== 'leg' || q.first !== i) return;
    let foot = i;
    nodes.forEach((w, j) => {
      if (w.role === 'leg' && w.first === i && (w.order > nodes[foot].order || (w.order === nodes[foot].order && w.p[2] < nodes[foot].p[2]))) foot = j;
    });
    if (foot === i) return;
    let knee = foot;
    while (nodes[knee].parent !== i) knee = nodes[knee].parent;
    legs.push({ hip: i, knee: knee === foot ? -1 : knee, foot, phase: 0 });
  });
  // 踩步的順序：同一邊從後面往前一個接一個，左右差半步（狗走路的樣子；六隻腳、八隻腳也行）
  const rows = [...new Set(legs.map((l) => Math.round(nodes[l.hip].p[1] * 10)))].sort((a, b) => a - b);
  for (const l of legs) l.phase = (0.25 * rows.indexOf(Math.round(nodes[l.hip].p[1] * 10)) + (nodes[l.hip].side < 0 ? 0.5 : 0)) % 1;
  const clear = Math.max(0, Math.min(...trunk.map((q) => q.p[2] - q.r)));
  const floats = !legs.length && clear > 0.08;
  // 飄著的睡覺時沉下來，垂著的觸手剛好碰到地
  const sink = floats ? Math.max(0, Math.min(...nodes.map((q) => q.p[2] - q.r)) * 0.9) : clear + (trunk.reduce((s, q) => s + q.p[2] - q.r, 0) / trunk.length - clear) * 0.8;
  return {
    nodes,
    legs,
    legLen: legs.length ? legs.reduce((s, l) => s + nodes[l.hip].p[2] - nodes[l.foot].p[2] + nodes[l.foot].r, 0) / legs.length : 0,
    len: front - back,
    half: Math.max(...trunk.map((q) => Math.abs(q.p[0]) + q.r)),
    back,
    front,
    reach: Math.max(...nodes.map((q) => Math.hypot(q.p[0], q.p[1]) + q.r)),
    height: Math.max(...nodes.map((q) => q.p[2] + q.r)),
    clear,
    drop: clear ? sink : 0,
    floats,
  };
}
/** 站著的時候的範圍（從腳底中間算） */
export function creatureBox(c: Pick<Creature, 'bones'>): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const q of skeletonOf(c).nodes)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], q.p[k] - q.r);
      hi[k] = Math.max(hi[k], q.p[k] + q.r);
    }
  return [lo, hi];
}
/** 地盤：從 at 算，身體碰得到的最遠 */
export const territory = (c: Creature): number => (c.roam ?? 0) + skeletonOf(c).reach;

// ---- 皮：每一段（一顆球到它接的那一顆）是兩頭粗細不同的圓棍，融在一起
/** 離兩頭粗細不同的圓棍表面多遠（裡面是負的） */
function roundCone(x: number, y: number, z: number, a: V3, b: V3, r1: number, r2: number): number {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const l2 = bx * bx + by * by + bz * bz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  if (l2 < 1e-9 || a2 <= 0) {
    const [qx, qy, qz] = [x - b[0], y - b[1], z - b[2]];
    return Math.min(Math.sqrt(px * px + py * py + pz * pz) - r1, Math.sqrt(qx * qx + qy * qy + qz * qz) - r2);
  }
  const il2 = 1 / l2;
  const h = px * bx + py * by + pz * bz;
  const k = h - l2;
  const qx = px * l2 - bx * h;
  const qy = py * l2 - by * h;
  const qz = pz * l2 - bz * h;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = h * h * l2;
  const z2 = k * k * l2;
  const s = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(k) * a2 * z2 > s) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(h) * a2 * y2 < s) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + h * rr) * il2 - r1;
}
/** 兩個融在一起（k 公尺內慢慢接起來） */
const melt = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0);
  return Math.min(a, b) - (k > 0 ? (h * h) / (4 * k) : 0);
};
interface Seg {
  a: V3;
  b: V3;
  ra: number;
  rb: number;
  /** 跟前面的融多少 */
  k: number;
}
/** 每一顆球的那一段；min 是最細（格子畫得出來的） */
function segsOf(nodes: Node[], blend: number, min = 0): Seg[] {
  return nodes.map((q) => {
    const up = nodes[q.parent];
    const rb = Math.max(min, q.r);
    if (!up) return { a: q.p, b: q.p, ra: rb, rb, k: 0 };
    // 腳、耳朵、尾巴接到身體的地方：從身體裡面長出來，不要比自己粗太多
    const branch = up.role !== q.role;
    const ra = Math.max(min, branch ? Math.min(up.r, q.r * 1.15) : up.r);
    const thin = Math.min(up.r, q.r);
    return { a: up.p, b: q.p, ra, rb, k: thin * blend * (branch ? 1.5 : 0.35) };
  });
}
const segAt = (s: Seg, x: number, y: number, z: number): number => roundCone(x, y, z, s.a, s.b, s.ra, s.rb);
/** 離皮多遠（裡面是負的） */
export function skinDist(c: Creature, p: V3, sk = skeletonOf(c)): number {
  const segs = segsOf(sk.nodes, c.blend ?? 0.5);
  return segs.reduce((d, s) => melt(d, segAt(s, ...p), s.k), 1e3);
}
/** 把一點沿著最近的方向移到皮上；回傳那一點、皮朝外的方向 */
export function ontoSkin(c: Creature, p: V3, sk = skeletonOf(c)): { p: V3; n: V3 } {
  const E = 0.004;
  let q: V3 = [...p];
  let n: V3 = [0, 0, 1];
  for (let i = 0; i < 12; i++) {
    const d = skinDist(c, q, sk);
    n = [0, 1, 2].map((k) => skinDist(c, q.map((v, j) => v + (j === k ? E : 0)) as V3, sk) - d) as V3;
    const l = len3(n) || 1;
    n = n.map((v) => v / l) as V3;
    if (Math.abs(d) < 0.001) break;
    q = q.map((v, k) => v - n[k] * d * 0.9) as V3;
  }
  return { p: q, n };
}

export interface Skin {
  /** 每一點：位置、朝外的方向、顏色（線性）；跟著哪四顆骨頭、各多少 */
  pos: Float32Array;
  nrm: Float32Array;
  col: Float32Array;
  bone: Uint16Array;
  weight: Float32Array;
  idx: Uint32Array;
  /** 格子多大（公尺） */
  cell: number;
}
/** #rrggbb → 線性的顏色 */
export const linear = (hex: string): V3 =>
  [1, 3, 5].map((k) => {
    const v = parseInt(hex.slice(k, k + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as V3;
/** 平滑的亂數（0～1）：身上的斑紋用 */
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const f = (v: number): number => v * v * (3 - 2 * v);
  const [u, v, w] = [f(x - i), f(y - j), f(z - k)];
  const at = (a: number, b: number, c: number): number => hash((i + a) * 127.1 + (j + b) * 311.7 + (k + c) * 74.7);
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v), mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w);
}
const ease = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * 長出皮（surface nets）：把融在一起的形狀切成小格子，表面穿過的每一格放一點、旁邊的連起來，再貼回真正的表面。
 * 一整張、沒有接縫；每一點記住跟著哪幾顆骨頭動
 */
export function skinOf(c: Creature, color: string, tris = SKIN_TRIS): Skin {
  const { nodes } = skeletonOf(c);
  const blend = c.blend ?? 0.5;
  // 皮大概多大 → 格子多大
  const area = nodes.reduce((s, q) => s + (q.parent < 0 ? 4 * Math.PI * q.r * q.r * 0.5 : Math.PI * (q.r + Math.min(nodes[q.parent].r, q.r * 1.5)) * len3(sub(q.p, nodes[q.parent].p))), 0);
  const box = creatureBox(c);
  const h = Math.max(Math.sqrt((2 * area) / tris), Math.max(...box[1].map((v, k) => v - box[0][k])) / 150, 0.004);
  const segs = segsOf(nodes, blend, h * 0.9);
  const lo = box[0].map((v) => v - h * 4 - 0.02) as V3;
  const dim = box[1].map((v, k) => Math.ceil((v + h * 4 + 0.02 - lo[k]) / h) + 1) as V3;
  const [nx, ny, nz] = dim;
  const field = new Float32Array(nx * ny * nz).fill(1e3);
  for (const s of segs) {
    const pad = Math.max(s.ra, s.rb) + s.k + h * 2.5;
    const [a, b] = [0, 1, 2].reduce<[number[], number[]]>(
      ([x, y], k) => [
        [...x, Math.max(0, Math.floor((Math.min(s.a[k], s.b[k]) - pad - lo[k]) / h))],
        [...y, Math.min(dim[k] - 1, Math.ceil((Math.max(s.a[k], s.b[k]) + pad - lo[k]) / h))],
      ],
      [[], []],
    );
    for (let z = a[2]; z <= b[2]; z++)
      for (let y = a[1]; y <= b[1]; y++)
        for (let x = a[0], i = (z * ny + y) * nx + x; x <= b[0]; x++, i++) field[i] = melt(field[i], segAt(s, lo[0] + x * h, lo[1] + y * h, lo[2] + z * h), s.k);
  }
  // 每一格一點：穿過的邊的中間
  const vert = new Int32Array(nx * ny * nz).fill(-1);
  const pts: number[] = [];
  const CORNER = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  for (let z = 0; z + 1 < nz; z++)
    for (let y = 0; y + 1 < ny; y++)
      for (let x = 0, i = (z * ny + y) * nx; x + 1 < nx; x++, i++) {
        let mask = 0;
        for (let k = 0; k < 8; k++) if (field[i + CORNER[k]] < 0) mask |= 1 << k;
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (let q = 0; q < 24; q += 2) {
          const a = EDGES[q];
          const b = EDGES[q + 1];
          const fa = field[i + CORNER[a]];
          const fb = field[i + CORNER[b]];
          if (fa < 0 === fb < 0) continue;
          const t = fa / (fa - fb);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          n++;
        }
        vert[i] = pts.length / 3;
        pts.push(lo[0] + (x + sx / n) * h, lo[1] + (y + sy / n) * h, lo[2] + (z + sz / n) * h);
      }
  const idx: number[] = [];
  const [X, Y, Z] = [1, nx, nx * ny];
  const quad = (a: number, b: number, d: number, e: number, flip: boolean): void => void (flip ? idx.push(a, d, b, b, d, e) : idx.push(a, b, d, b, e, d));
  for (let z = 1; z + 1 < nz; z++)
    for (let y = 1; y + 1 < ny; y++)
      for (let x = 1, i = (z * ny + y) * nx + 1; x + 1 < nx; x++, i++) {
        const inside = field[i] < 0;
        if (inside !== field[i + X] < 0) quad(vert[i - Y - Z], vert[i - Z], vert[i - Y], vert[i], !inside);
        if (inside !== field[i + Y] < 0) quad(vert[i - X - Z], vert[i - Z], vert[i - X], vert[i], inside);
        if (inside !== field[i + Z] < 0) quad(vert[i - X - Y], vert[i - Y], vert[i - X], vert[i], !inside);
      }

  // 貼回真正的表面、算朝外的方向、顏色、跟著哪幾顆骨頭
  const N = pts.length / 3;
  const [pos, nrm, col] = [new Float32Array(N * 3), new Float32Array(N * 3), new Float32Array(N * 3)];
  const B = nodes.length;
  let w = new Float32Array(N * B);
  const base = linear(color);
  const tint = nodes.map((q) => (q.color ? linear(q.color) : base));
  // 沒寫顏色的接在有顏色的後面：照前一顆的（同一條才會）
  nodes.forEach((q, i) => {
    if (!q.color && q.parent >= 0 && nodes[q.parent].role === q.role) tint[i] = tint[q.parent];
  });
  const blendFrom = nodes.map((q, i) => (q.color && q.parent >= 0 && nodes[q.parent].role === q.role && tint[q.parent].some((v, k) => v !== tint[i][k]) ? q.parent : -1));
  const belly = c.belly ? linear(c.belly) : null;
  const spot = c.patches ? linear(c.patches.color) : null;
  const spotM = c.patches?.size ?? 0.35;
  const kMax = Math.max(0, ...segs.map((s) => s.k));
  const d = new Float64Array(B);
  // 連在一起的骨頭才會一起拉皮（兩隻腳靠得近也不會黏在一起動）
  const near = (i: number, j: number): boolean => i === j || nodes[i].parent === j || nodes[j].parent === i || (nodes[i].parent === nodes[j].parent && !(nodes[i].role === 'leg' && nodes[j].role === 'leg'));
  const E = h * 0.08;
  const live: Seg[] = [];
  const f = (a: number, b: number, e: number): number => {
    let r = 1e3;
    for (let i = 0; i < live.length; i++) r = melt(r, segAt(live[i], a, b, e), live[i].k);
    return r;
  };
  const links = nodes.map((_, i) => nodes.map((_q, j) => near(i, j)));
  for (let v = 0; v < N; v++) {
    let x = pts[v * 3];
    let y = pts[v * 3 + 1];
    let z = pts[v * 3 + 2];
    let min = Infinity;
    for (let i = 0; i < B; i++) min = Math.min(min, (d[i] = segAt(segs[i], x, y, z)));
    live.length = 0;
    for (let i = 0; i < B; i++) if (d[i] < min + kMax + h * 3) live.push(segs[i]);
    let gx = 0;
    let gy = 0;
    let gz = 1;
    for (let it = 0; it < 3; it++) {
      const f0 = f(x, y, z);
      gx = f(x + E, y, z) - f0;
      gy = f(x, y + E, z) - f0;
      gz = f(x, y, z + E) - f0;
      const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
      gx /= l;
      gy /= l;
      gz /= l;
      if (it === 2) break;
      // 一次最多移半格，格子之間的順序才不會亂
      const s = Math.max(-h * 0.5, Math.min(h * 0.5, f0));
      x -= gx * s;
      y -= gy * s;
      z -= gz * s;
    }
    pos[v * 3] = x;
    pos[v * 3 + 1] = y;
    pos[v * 3 + 2] = z;
    nrm[v * 3] = gx;
    nrm[v * 3 + 1] = gy;
    nrm[v * 3 + 2] = gz;
    let best = 0;
    for (let i = 0; i < B; i++) {
      d[i] = segAt(segs[i], x, y, z);
      if (d[i] < d[best]) best = i;
    }
    let sum = 0;
    let mr = 0;
    let mg = 0;
    let mb = 0;
    let cs = 0;
    for (let i = 0; i < B; i++) {
      const far = d[i] - d[best];
      if (far > kMax + h * 4) continue;
      const soft = Math.min(segs[i].rb, segs[best].rb, i === best ? Infinity : Math.max(segs[i].ra, h));
      const u = Math.max(0, 1 - far / Math.max(h, soft * 0.9));
      if (u > 0 && links[i][best]) sum += w[v * B + i] = u * u;
      const g = Math.exp(-Math.max(0, far) / Math.max(h * 0.8, soft * 0.22));
      cs += g;
      // 同一條上顏色不一樣的：從前一顆的顏色慢慢換成自己的
      const from = blendFrom[i];
      let own = 1;
      if (from >= 0) {
        const { a, b, ra } = segs[i];
        const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const l = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
        const t = ((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / l;
        const start = Math.min(ra * 0.55, l * 0.6);
        own = ease(start, start + (l - start) * 0.85, t);
      }
      const o = from < 0 ? tint[i] : tint[from];
      mr += (o[0] + (tint[i][0] - o[0]) * own) * g;
      mg += (o[1] + (tint[i][1] - o[1]) * own) * g;
      mb += (o[2] + (tint[i][2] - o[2]) * own) * g;
    }
    for (let i = 0; i < B; i++) w[v * B + i] /= sum;
    const role = nodes[best].role;
    const under = belly && role !== 'leg' && role !== 'ear' ? ease(0.1, 0.75, -gz) : 0;
    const dap = spot ? ease(0.52, 0.62, 0.65 * noise(x / spotM + 7, y / spotM, z / spotM) + 0.35 * noise(x / spotM * 2.3, y / spotM * 2.3 + 5, z / spotM * 2.3)) * (1 - under) : 0;
    // 深淺差一點點、底下暗一點（不會像塑膠）
    const shade = (0.95 + 0.1 * noise(x / h / 2.5, y / h / 2.5, z / h / 2.5)) * (0.86 + 0.14 * ease(-1, 0.1, gz));
    for (let k = 0; k < 3; k++) {
      let q = (k === 0 ? mr : k === 1 ? mg : mb) / cs;
      if (spot) q += (spot[k] - q) * dap;
      if (belly) q += (belly[k] - q) * under;
      col[v * 3 + k] = q * shade;
    }
  }
  // 跟旁邊的點平均幾次，動的時候皮才順
  const deg = new Float32Array(N);
  for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) deg[idx[i + k]] += 2;
  for (let it = 0; it < 4; it++) {
    const to = new Float32Array(N * B);
    for (let i = 0; i < idx.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const [a, b, e] = [idx[i + k] * B, idx[i + ((k + 1) % 3)] * B, idx[i + ((k + 2) % 3)] * B];
        for (let j = 0; j < B; j++) to[a + j] += w[b + j] + w[e + j];
      }
    for (let v = 0; v < N; v++) for (let j = 0; j < B; j++) to[v * B + j] = deg[v] ? 0.5 * w[v * B + j] + (0.5 * to[v * B + j]) / deg[v] : w[v * B + j];
    w = to;
  }
  const bone = new Uint16Array(N * 4);
  const weight = new Float32Array(N * 4);
  for (let v = 0; v < N; v++) {
    const top = [0, 0, 0, 0];
    const tw = [0, 0, 0, 0];
    for (let j = 0; j < B; j++) {
      let q = w[v * B + j];
      let b = j;
      for (let k = 0; k < 4 && q > 0; k++) if (q > tw[k]) [tw[k], q, top[k], b] = [q, tw[k], b, top[k]];
    }
    const s = tw[0] + tw[1] + tw[2] + tw[3];
    for (let k = 0; k < 4; k++) [bone[v * 4 + k], weight[v * 4 + k]] = [top[k], tw[k] / s];
  }
  return { pos, nrm, col, bone, weight, idx: new Uint32Array(idx), cell: h };
}

// ---- 在地盤裡走：一圈走回家的路（幾個彎、幾個停下來的地方），只看現在幾點
export type Doing = 'look' | 'graze' | 'rest';
export interface Tour {
  /** 一圈的路：每一點的 [右, 前]、面向（弧度，順時針，連續的）、走了多遠；頭尾接得起來 */
  pts: Pt[];
  yaw: number[];
  s: number[];
  /** 全長（0 是待在原地） */
  length: number;
  /** 一圈的時間表（秒）：走（s0 → s1）或停下來 */
  plan: Array<{ t: number; dt: number; s0: number; s1: number; doing: Doing | null }>;
  period: number;
}
/** 起來的時間（秒，台北的一天裡）、醒多久 */
export const HOURS = { night: [6 * 3600, 16 * 3600], day: [18 * 3600, 12 * 3600], never: [0, 24 * 3600] } as const;
/** 開始走、停下來要多久（秒） */
const RAMP = 1.4;
const TAU = Math.PI * 2;
/** 走路多快（公尺／秒） */
export const paceOf = (c: Creature, sk: Skeleton): number => c.speed ?? Math.max(0.12, Math.min(1.1, sk.legs.length ? 0.55 * Math.sqrt(sk.legLen) : 0.28 * Math.sqrt(sk.len)));
/** 一步循環走多遠（公尺） */
export const strideOf = (sk: Skeleton, tour?: Tour): number => {
  const s = sk.legs.length ? Math.max(0.12, 1.5 * sk.legLen) : Math.max(0.6, sk.len);
  // 一圈剛好是整數步，頭尾才接得起來
  return tour?.length ? tour.length / Math.max(1, Math.round(tour.length / s)) : s;
};
/** 踩在地上的時間佔多少 */
const STANCE = 0.64;

/** 排出一圈路：free 是身體中間走到那裡行不行（作品裡的石頭、樹、水不能踩）；排不出來就待在原地 */
export function tourOf(c: Creature, sk: Skeleton, seed: number, free: (x: number, y: number) => boolean): Tour {
  const roam = c.roam ?? 0;
  const speed = paceOf(c, sk);
  let n = 0;
  const rnd = (): number => hash(seed * 91.7 + 0.618 * ++n);
  let best: { pts: Pt[]; score: number } | null = null;
  const tight = Math.max(0.35, sk.len * 0.45);
  for (let t = 0; t < (roam >= 0.5 ? 400 : 0); t++) {
    const size = t < 260 ? 1 : 0.6;
    const way: Pt[] = [[0, 0]];
    if (t % 4) {
      // 從家往前，右邊（左邊）歪歪地繞一圈回來，多半再繞另一邊，像一個 8
      const first = rnd() < 0.5 ? 1 : -1;
      for (const side of rnd() < 0.75 ? [first, -first] : [first]) {
        const [w, tall, count] = [roam * size * (0.28 + 0.17 * rnd()), 0.75 + 0.6 * rnd(), 5];
        if (side !== first) way.push([0, 0]);
        for (let k = 1; k < count; k++) {
          const [a, r] = [((k + (rnd() - 0.5) * 0.5) / count) * TAU, 0.8 + 0.4 * rnd()];
          way.push([side * w * (1 - Math.cos(a) * r), w * tall * Math.sin(a) * r]);
        }
      }
    } else {
      // 幾個亂數的地方，彎彎的連成一圈
      for (let k = 3 + Math.floor(rnd() * 4); k > 0; k--) {
        const [a, r] = [rnd() * TAU, Math.sqrt(rnd()) * roam * 0.92 * size];
        way.push([Math.sin(a) * r, Math.cos(a) * r]);
      }
    }
    const m = way.length;
    const tan = way.map((_, i): Pt => [(way[(i + 1) % m][0] - way[(i + m - 1) % m][0]) / 2, (way[(i + 1) % m][1] - way[(i + m - 1) % m][1]) / 2]);
    // 經過家的時候都面向前面
    way.forEach((q, i) => q[0] === 0 && q[1] === 0 && (tan[i] = [0, Math.max(0.6, Math.hypot(...tan[i]))]));
    const pts: Pt[] = [];
    const K = 24;
    for (let i = 0; i < m; i++)
      for (let k = 0; k < K; k++) {
        const u = k / K;
        const [p, q, a, b] = [way[i], way[(i + 1) % m], tan[i], tan[(i + 1) % m]];
        const [h0, h1, h2, h3] = [2 * u ** 3 - 3 * u * u + 1, u ** 3 - 2 * u * u + u, -2 * u ** 3 + 3 * u * u, u ** 3 - u * u];
        pts.push([h0 * p[0] + h1 * a[0] + h2 * q[0] + h3 * b[0], h0 * p[1] + h1 * a[1] + h2 * q[1] + h3 * b[1]]);
      }
    let [length, bend, sharp, ok] = [0, 0, 0, true];
    for (let i = 0; i < pts.length && ok; i++) {
      const [p, q, w] = [pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]];
      const l = Math.hypot(w[0] - q[0], w[1] - q[1]);
      const [a, b] = [Math.atan2(q[0] - p[0], q[1] - p[1]), Math.atan2(w[0] - q[0], w[1] - q[1])];
      const turn = Math.abs(((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI);
      // 轉太急：身體轉不過來
      if (turn > 0.9) ok = false;
      bend += Math.max(0, turn - l / tight);
      sharp = Math.max(sharp, (turn * tight) / Math.max(l, 0.02));
      length += l;
      if (Math.hypot(...q) > roam) ok = false;
      const [dx, dy] = [Math.sin(b), Math.cos(b)];
      for (const s of [sk.back * 0.8, 0, sk.front * 0.8]) if (!free(q[0] + dx * s, q[1] + dy * s)) ok = false;
    }
    if (!ok || length < roam) continue;
    const score = Math.min(length, roam * 7) - bend * roam * 2 - Math.max(0, sharp - 1.8) * roam * 2;
    if (!best || score > best.score) best = { pts, score };
  }
  const tour: Tour = { pts: [[0, 0]], yaw: [0], s: [0], length: 0, plan: [], period: 0 };
  if (best) {
    const loop = [...best.pts, best.pts[0]];
    const way = loop.map((p, i): number => {
      const [a, b] = [loop[(i + loop.length - 2) % (loop.length - 1)], loop[(i + 1) % (loop.length - 1)]];
      const q = i === loop.length - 1 ? loop[loop.length - 2] : a;
      return i === 0 || i === loop.length - 1 ? Math.atan2(loop[1][0] - loop[loop.length - 2][0], loop[1][1] - loop[loop.length - 2][1]) : Math.atan2(b[0] - q[0], b[1] - q[1]);
    });
    for (let i = 1; i < way.length; i++) way[i] += Math.round((way[i - 1] - way[i]) / TAU) * TAU;
    const s = [0];
    for (let i = 1; i < loop.length; i++) s.push(s[i - 1] + Math.hypot(loop[i][0] - loop[i - 1][0], loop[i][1] - loop[i - 1][1]));
    Object.assign(tour, { pts: loop, yaw: way, s, length: s[s.length - 1] });
  }
  // 時間表：家裡先看看，走一段停一下；停下來看看、低頭吃草、趴一下
  const stops = best ? Math.max(2, Math.min(6, Math.round(tour.length / Math.max(3, roam)))) : 3;
  const cuts = [0];
  for (let k = 1; k < stops; k++) cuts.push(tour.length * ((k + (rnd() - 0.5) * 0.5) / stops));
  cuts.push(tour.length);
  let t = 0;
  for (let k = 0; k < stops; k++) {
    const a = rnd();
    const doing: Doing = !sk.legs.length ? 'look' : k === 0 || a < 0.35 ? 'look' : a < 0.7 ? 'graze' : 'rest';
    const stay = doing === 'look' ? 7 + rnd() * 9 : doing === 'graze' ? 12 + rnd() * 14 : 28 + rnd() * 30;
    tour.plan.push({ t, dt: stay, s0: cuts[k], s1: cuts[k], doing });
    t += stay;
    const far = cuts[k + 1] - cuts[k];
    if (far > 0.01) {
      // 頭尾慢慢起步、停下來
      const dt = Math.max(RAMP * 2, far / speed + RAMP);
      tour.plan.push({ t, dt, s0: cuts[k], s1: cuts[k + 1], doing: null });
      t += dt;
    }
  }
  // 一圈的時間剛好分得完醒著的時間：該睡的時候剛好在家
  const span = HOURS[c.sleep ?? 'night'][1];
  const rounds = Math.max(1, Math.round(span / t));
  const more = span / rounds / t;
  for (const p of tour.plan) [p.t, p.dt] = [p.t * more, p.dt * more];
  tour.period = span / rounds;
  return tour;
}
/** 路上 s 公尺的地方：在哪、面向哪（弧度） */
export function along(tour: Tour, s: number): { p: Pt; yaw: number } {
  const L = tour.length;
  if (!L) return { p: tour.pts[0], yaw: tour.yaw[0] };
  const lap = Math.floor(s / L);
  const x = s - lap * L;
  let [a, b] = [0, tour.s.length - 1];
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (tour.s[m] <= x) a = m;
    else b = m;
  }
  const u = (x - tour.s[a]) / (tour.s[b] - tour.s[a] || 1);
  const full = tour.yaw[tour.yaw.length - 1] - tour.yaw[0];
  return { p: [tour.pts[a][0] + (tour.pts[b][0] - tour.pts[a][0]) * u, tour.pts[a][1] + (tour.pts[b][1] - tour.pts[a][1]) * u], yaw: tour.yaw[a] + (tour.yaw[b] - tour.yaw[a]) * u + lap * full };
}
/** 現在在做什麼 */
export interface Now {
  /** 走到哪（公尺）、腳步多大（0 停著、1 走著） */
  s: number;
  go: number;
  /** 趴下來、低頭吃草、東張西望多少（0～1），睡著多少 */
  lie: number;
  graze: number;
  idle: number;
  sleep: number;
}
/** 現在（毫秒）走到哪、在做什麼；台北的時間 */
export function nowOf(c: Creature, tour: Tour, ms: number): Now {
  const day = (((ms / 1000 + 8 * 3600) % 86_400) + 86_400) % 86_400;
  const [wake, span] = HOURS[c.sleep ?? 'night'];
  const up = (((day - wake) % 86_400) + 86_400) % 86_400;
  const none: Now = { s: 0, go: 0, lie: 0, graze: 0, idle: 0, sleep: 0 };
  if (up >= span) {
    // 躺下去、爬起來都在睡覺的時間裡
    const k = ease(0, 7, up - span) * ease(0, 7, 86_400 - up);
    return { ...none, lie: k, sleep: ease(0.6, 1, k) };
  }
  const t = up % tour.period;
  const p = tour.plan.find((q) => t < q.t + q.dt) ?? tour.plan[tour.plan.length - 1];
  const x = t - p.t;
  if (p.doing) {
    const env = (r: number): number => ease(0, r, x) * ease(0, r, p.dt - x);
    return { ...none, s: p.s0, lie: p.doing === 'rest' ? env(4) : 0, graze: p.doing === 'graze' ? env(2) : 0, idle: p.doing === 'look' ? env(1.5) : 0 };
  }
  // 起步、停下來：速度慢慢上去、慢慢下來（走的距離剛好是 s1 - s0）
  const r = Math.min(RAMP, p.dt / 2);
  const v = (p.s1 - p.s0) / (p.dt - r);
  const run = (q: number): number => (q < r ? (v * q * q) / (2 * r) : v * (q - r / 2));
  const s = x > p.dt - r ? p.s1 - run(p.dt - x) : p.s0 + run(x);
  return { ...none, s, go: ease(0, r, Math.min(x, p.dt - x)) };
}

// ---- 姿勢：每一顆骨頭的轉、移（3×4，從站著的樣子算；生物自己的座標）
export type Mat = number[];
const ID: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const mul = (a: Mat, b: Mat): Mat => {
  const o: Mat = new Array<number>(12);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    o[9 + i] = a[i * 3] * b[9] + a[i * 3 + 1] * b[10] + a[i * 3 + 2] * b[11] + a[9 + i];
  }
  return o;
};
export const applyMat = (m: Mat, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2] + m[9], m[3] * v[0] + m[4] * v[1] + m[5] * v[2] + m[10], m[6] * v[0] + m[7] * v[1] + m[8] * v[2] + m[11]];
/** 繞著通過 o 的軸轉 a 弧度（右手） */
function spin(o: V3, axis: V3, a: number): Mat {
  const l = len3(axis);
  if (!l || !a) return ID;
  const [x, y, z] = axis.map((v) => v / l);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const k = 1 - c;
  return around(o, [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]);
}
/** 3×3 的轉法繞著 o 做，再把 o 移到 to */
const around = (o: V3, r: number[], to: V3 = o): Mat => [...r, to[0] - (r[0] * o[0] + r[1] * o[1] + r[2] * o[2]), to[1] - (r[3] * o[0] + r[4] * o[1] + r[5] * o[2]), to[2] - (r[6] * o[0] + r[7] * o[1] + r[8] * o[2])];
/** 從 a 指向 b 的一段搬到 a2 指向 b2：轉過去、拉長縮短（粗細不變） */
function swing(a: V3, b: V3, a2: V3, b2: V3): Mat {
  const [u, v] = [sub(b, a), sub(b2, a2)];
  const [lu, lv] = [len3(u) || 1e-6, len3(v) || 1e-6];
  const [e, f] = [u.map((x) => x / lu) as V3, v.map((x) => x / lv) as V3];
  const w: V3 = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
  const c = e[0] * f[0] + e[1] * f[1] + e[2] * f[2];
  // 剛好反過來的繞著左右的軸翻
  const r = c < -0.9999 ? spin([0, 0, 0], [1, 0, 0], Math.PI) : spin([0, 0, 0], w, Math.atan2(len3(w), c));
  const k = lv / lu - 1;
  const st = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) + k * e[i] * e[j]));
  return around(a, mul([...r.slice(0, 9), 0, 0, 0], [...st, 0, 0, 0]).slice(0, 9), a2);
}

/** 每一顆骨頭照這些擺；lead 是頭往前面的彎看（弧度，順時針） */
export interface Stance {
  /** 秒：呼吸、搖尾巴 */
  t: number;
  now: Now;
  /** 一步循環走多遠（strideOf） */
  stride?: number;
  lead?: number;
  /** 看你：往右幾弧度、往上幾弧度、多認真（0～1）；高興（點了牠）多少 */
  look?: { yaw: number; up: number; k: number };
  happy?: number;
  /** 腳掌要踩在哪（生物自己的座標，地面的高度）；沒給就站著 */
  feet?: V3[];
  /** 前面比後面高幾弧度 */
  slope?: number;
}
/** 低頭低到碰到地面要轉多少、趴著時頭和尾巴放到地上要轉多少（長好以後算一次） */
export interface Reach {
  graze: number;
  head: number;
  tail: number;
}
const CHIN = 0.75;
const chain = (sk: Skeleton, role: BoneRole): number[] => sk.nodes.flatMap((q, i) => (q.role === role ? [i] : []));
/** 頭、脖子一共轉 down：第一顆轉最多；趴著的時候臉（第二顆）抬回來一點，才不會臉朝地 */
function headTurn(sk: Skeleton, i: number, down: number, chin: number): number {
  const q = sk.nodes[i];
  const deep = Math.max(...sk.nodes.filter((w) => w.first === q.first).map((w) => w.order));
  if (!deep) return down * (1 - chin * 0.5);
  return q.order === 0 ? down * 0.75 : (down * 0.25) / deep - (q.order === 1 ? down * chin : 0);
}
export function reachOf(sk: Skeleton): Reach {
  /** 轉多少時最低的那一顆剛好碰到地面（z 是身體降了多少） */
  const solve = (role: BoneRole, drop: number, turn: (i: number, a: number) => number, max: number, ahead: number): number => {
    const list = chain(sk, role);
    if (!list.length) return 0;
    const low = (a: number): number => {
      const m = new Map<number, Mat>();
      let z = Infinity;
      for (const i of list) {
        const q = sk.nodes[i];
        const up = m.get(q.parent) ?? ID;
        const g = mul(up, spin(sk.nodes[q.parent].p, [ahead, 0, 0], -turn(i, a)));
        m.set(i, g);
        z = Math.min(z, applyMat(g, q.p)[2] - q.r);
      }
      return z - drop;
    };
    let best = 0;
    for (let k = 0; k <= 60; k++) {
      const a = (k / 60) * max;
      if (low(a) < 0.01) break;
      best = a;
    }
    // 一開始就在地下：往上抬
    if (low(0) < -0.01) for (let k = 1; k <= 40 && low(best) < 0; k++) best = -(k / 40) * 1.2;
    return best;
  };
  const tails = Math.max(1, ...chain(sk, 'tail').map((i) => sk.nodes[i].order + 1));
  return {
    graze: solve('head', 0, (i, a) => headTurn(sk, i, a, 0), 1.35, 1),
    head: solve('head', sk.drop, (i, a) => headTurn(sk, i, a, CHIN), 1.2, 1),
    tail: sk.floats ? 0 : solve('tail', sk.drop, (_, a) => a / tails, 1.2, -1),
  };
}
/** 給建造者看的提醒：身上長的東西有沒有離開皮、整個埋在裡面；眼睛離皮多遠（會自己貼上去） */
export function creatureNotes(c: Creature): string[] {
  const sk = skeletonOf(c);
  const out: string[] = [];
  const m = (v: number): string => `${Math.round(v * 100) / 100} m`;
  c.on?.forEach((p, i) => {
    const d = skinDist(c, p.at, sk);
    const big = Math.max(...(p.size ?? [0.3, 0.3, 0.3]), ...(p.pts ?? []).flat().map(Math.abs));
    if (d > 0.04 && !p.pts) out.push(`life.on[${i}] (${p.s}) starts ${m(d)} outside the skin`);
    else if (d < -big) out.push(`life.on[${i}] (${p.s}) is buried ${m(-d)} inside the body`);
  });
  if (c.eyes) {
    const d = skinDist(c, c.eyes.at, sk);
    if (Math.abs(d) > Math.max(0.05, c.eyes.r * 2)) out.push(`life.eyes were ${m(Math.abs(d))} ${d > 0 ? 'outside' : 'inside'} the skin and were moved onto it`);
  }
  return out;
}
/** 眨眼：每幾秒一下（0 開、1 閉） */
export const blink = (t: number): number => {
  const k = Math.floor(t / 3.7);
  const at = 0.4 + hash(k * 17 + 3) * 2.8;
  const x = t - k * 3.7 - at;
  return x > 0 && x < 0.18 ? Math.sin((x / 0.18) * Math.PI) : 0;
};
/** 每一顆骨頭的轉、移；skin 是皮用的（身體多了呼吸的脹縮） */
export function poseOf(sk: Skeleton, rc: Reach, st: Stance): { rigid: Mat[]; skin: Mat[]; shut: number } {
  const { nodes } = sk;
  const { t, now } = st;
  const { lie, go } = now;
  const look = st.look ?? { yaw: 0, up: 0, k: 0 };
  const happy = st.happy ?? 0;
  const awake = 1 - now.sleep;
  const step = (now.s / (st.stride ?? strideOf(sk))) * TAU;
  // 呼吸：大的慢、睡著深一點
  const breath = Math.sin((t * TAU) / Math.max(2.6, Math.min(7, 2.4 + sk.len * 0.7)));
  const swell = 0.018 + 0.016 * Math.max(now.sleep, lie * 0.5);
  const bob = sk.legs.length ? -0.025 * sk.legLen * go * Math.cos(step * 2) : sk.floats ? (0.05 * sk.len + 0.03) * Math.sin(t * 0.9) * (1 - lie) : 0;
  const root = mul(
    [...ID.slice(0, 9), 0, 0, bob - sk.drop * lie + breath * swell * 0.25 * sk.half],
    mul(spin([0, 0, 0], [1, 0, 0], (st.slope ?? 0) * (1 - 0.3 * lie)), spin([0, 0, sk.clear], [0, 1, 0], (sk.legs.length ? 0.025 : sk.floats ? 0.05 : 0) * Math.sin(sk.floats ? t * 0.7 : step) * (sk.floats ? 1 : go))),
  );
  // 頭：往前面的彎看、東張西望、看你、低頭吃草、趴著放到地上（有人看牠就抬起來一點）
  const gaze = look.k * (1 - 0.35 * now.sleep);
  const wander = (0.5 * Math.sin(t * 0.43) + 0.3 * Math.sin(t * 0.91 + 2)) * now.idle + 0.06 * Math.sin(t * 0.6) * awake;
  const yaw = look.yaw * gaze + (1 - gaze) * (wander + Math.max(-0.7, Math.min(0.7, (st.lead ?? 0) * 0.8)) * go);
  const down = (1 - gaze * 0.85) * (rc.graze * now.graze * (0.93 + 0.07 * Math.sin(t * 2.3)) + rc.head * lie) - look.up * gaze * (1 - lie * 0.4);
  const nod = 0.03 * go * Math.sin(step * 2 + 0.8) + 0.012 * breath;
  const rigid: Mat[] = [];
  const skin: Mat[] = [];
  const wave = sk.legs.length ? 0 : 1;
  nodes.forEach((q, i) => {
    if (q.parent < 0) {
      rigid.push(root);
      return;
    }
    const up = rigid[q.parent];
    const J = nodes[q.parent].p;
    const deep = q.order;
    let m = up;
    if (q.role === 'body') {
      // 沒有腳的：身體一節節地扭（飄著的也上下一點）
      if (wave) m = mul(up, mul(spin(J, [0, 0, 1], 0.13 * go * Math.sin((now.s / Math.max(0.5, sk.len)) * TAU * 1.2 - i * 0.9)), spin(J, [1, 0, 0], sk.floats ? 0.05 * Math.sin(t * 0.9 - i * 0.8) * (1 - lie) : 0)));
    } else if (q.role === 'head') {
      const n = Math.max(...nodes.filter((w) => w.first === q.first).map((w) => w.order)) + 1;
      const chin = CHIN * lie * (1 - gaze);
      m = mul(up, mul(spin(J, [0, 0, 1], -yaw / n), spin(J, [1, 0, 0], -(headTurn(sk, i, down, chin) + nod / n))));
    } else if (q.role === 'tail') {
      // 搖：越後面越晚、越大；睡著捲到旁邊放在地上
      const d = sub(q.p, J);
      const flat: V3 = [0, d[2], -d[1]];
      const axis: V3 = len3(flat) < 1e-4 ? [0, 0, 1] : flat;
      const late = deep * 0.75 + (q.side ? q.side * 0.6 : 0);
      const a = awake * (1 - 0.6 * lie) * (0.13 + 0.05 * deep) * Math.sin(t * 1.7 - late) + happy * 0.3 * Math.sin(t * 11 - late) + (q.side ? 0 : 0.28 * lie) - (st.lead ?? 0) * 0.15 * go;
      const tails = Math.max(1, ...nodes.filter((w) => w.first === q.first).map((w) => w.order + 1));
      m = mul(up, mul(spin(J, axis, -a), spin(J, [1, 0, 0], (rc.tail * lie) / tails - happy * 0.12)));
    } else if (q.role === 'ear' && deep > 0) {
      const k = Math.floor(t / 2.9);
      const x = (t - k * 2.9) / 0.5;
      const twitch = hash(k * 7 + q.first * 3) < 0.35 && x < 1 ? Math.sin(x * Math.PI * 3) * 0.22 * (1 - x) : 0;
      m = mul(up, spin(J, [0, 1, 0], -(q.side || 1) * (twitch + 0.07 * go * Math.sin(step * 2 - 0.6) + 0.04 * breath)));
    } else if (q.role === 'wing' && deep > 0) {
      const big = (wave ? 0.12 + 0.3 * go : 0.05) * (1 - 0.8 * lie) + happy * 0.25;
      m = mul(up, spin(J, [0, 1, 0], -(q.side || 1) * (big * Math.sin(t * (wave ? 2.2 : 1.6) - deep * 0.7) - 0.25 * lie)));
    }
    rigid.push(m);
  });
  // 腳：腳掌踩在該踩的地方，膝蓋照長度彎（降得低就往外、往前攤）
  sk.legs.forEach((l, k) => {
    const [H, F] = [nodes[l.hip].p, nodes[l.foot].p];
    const h2 = applyMat(rigid[l.hip], H);
    const rest: V3 = [F[0], F[1], 0];
    const at = st.feet?.[k] ?? rest;
    const len = len3(sub(F, H));
    // 趴著：直直站的（狗）腳往前伸，往旁邊撐的（蟲）往旁邊攤
    const wide = Math.min(1, (2.5 * Math.abs(F[0] - H[0])) / len);
    const to: V3 = [at[0] + nodes[l.hip].side * (0.12 + 0.2 * wide) * len * lie, at[1] + 0.55 * (1 - wide) * len * lie, at[2] + F[2]];
    const limb = nodes.flatMap((w, i) => (w.role === 'leg' && w.first === l.hip && i !== l.hip ? [i] : []));
    if (l.knee < 0) {
      for (const i of limb) rigid[i] = swing(H, F, h2, to);
      return;
    }
    const K = nodes[l.knee].p;
    let [a, b] = [len3(sub(K, H)), len3(sub(F, K))];
    const v = sub(to, h2);
    const dist = Math.max(1e-4, len3(v));
    const grow = Math.max(1, dist / (a + b) / 0.999);
    [a, b] = [a * grow, b * grow];
    const u = v.map((x) => x / dist) as V3;
    // 膝蓋往哪邊彎：照站著的樣子，直的腳前腳往後、後腳往前
    const f = sub(F, H);
    const fl = len3(f) || 1;
    const on = sub(K, H).reduce((s, x, j) => s + (x * f[j]) / fl, 0);
    let pole = sub(K, H).map((x, j) => x - (f[j] / fl) * on) as V3;
    if (len3(pole) < 0.03 * len) pole = [0, H[1] > (sk.back + sk.front) / 2 ? -1 : 1, 0];
    pole = pole.map((x, j) => x + lie * 0.5 * len3(pole) * (j === 0 ? nodes[l.hip].side : 0)) as V3;
    const pu = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2];
    pole = pole.map((x, j) => x - u[j] * pu) as V3;
    const pl = len3(pole) || 1;
    const x = Math.max(-a, Math.min(a, (dist * dist + a * a - b * b) / (2 * dist)));
    const y = Math.sqrt(Math.max(0, a * a - x * x));
    const k2 = [0, 1, 2].map((j) => h2[j] + u[j] * x + (pole[j] / pl) * y) as V3;
    // 趴著時膝蓋不要戳到地下
    k2[2] = Math.max(k2[2], nodes[l.knee].r * 0.9);
    const upper = swing(H, K, h2, k2);
    const lower = swing(K, F, k2, to);
    for (const i of limb) rigid[i] = i === l.knee ? upper : lower;
  });
  nodes.forEach((q, i) => {
    if (q.role !== 'body') {
      skin.push(rigid[i]);
      return;
    }
    const o = q.parent < 0 ? q.p : (q.p.map((v, k) => (v + nodes[q.parent].p[k]) / 2) as V3);
    const k = 1 + breath * swell;
    skin.push(mul(rigid[i], around(o, [k, 0, 0, 0, 1 + (k - 1) * 0.4, 0, 0, 0, k])));
  });
  return { rigid, skin, shut: Math.max(blink(t), now.sleep * (1 - 0.75 * look.k), lie * 0.5 * awake * (1 - look.k)) };
}
/** 走路時每一隻腳踩在哪（路的座標）、抬多高：踩著的時候釘在地上不滑，停下來時一隻隻收回站好的位置 */
export function feetOf(sk: Skeleton, tour: Tour, now: Now): Array<{ p: Pt; lift: number }> {
  const S = strideOf(sk, tour);
  const high = 0.2 * sk.legLen;
  const here = along(tour, now.s);
  const put = (w: { p: Pt; yaw: number }, f: V3): Pt => {
    const [c, s] = [Math.cos(w.yaw), Math.sin(w.yaw)];
    return [w.p[0] + f[0] * c + f[1] * s, w.p[1] - f[0] * s + f[1] * c];
  };
  return sk.legs.map((l) => {
    const F = sk.nodes[l.foot].p;
    const rest = put(here, F);
    if (!tour.length || now.go <= 0) return { p: rest, lift: 0 };
    const cyc = now.s / S + l.phase;
    const n = Math.floor(cyc);
    const c = cyc - n;
    const at = (k: number): Pt => put(along(tour, (k + STANCE / 2 - l.phase) * S), F);
    const u = c < STANCE ? 0 : (c - STANCE) / (1 - STANCE);
    const [a, b] = [at(n), u ? at(n + 1) : null];
    const e = u * u * (3 - 2 * u);
    const p: Pt = b ? [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e] : a;
    // 起步、停下來：照順序一隻一隻換過去
    const k = ease(l.phase * 0.25, l.phase * 0.25 + 0.4, now.go);
    const gap = Math.hypot(p[0] - rest[0], p[1] - rest[1]);
    return { p: [rest[0] + (p[0] - rest[0]) * k, rest[1] + (p[1] - rest[1]) * k], lift: Math.sin(u * Math.PI) * high * k + Math.sin(k * Math.PI) * Math.min(high * 0.5, gap * 0.4) * (u ? 0 : 1) };
  });
}
