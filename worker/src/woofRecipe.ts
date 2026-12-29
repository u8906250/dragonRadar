/**
 * 汪星作品的配方（2026-12-16，3D 裡的建造小幫手用的）：建造者寫短短的配方，這裡展開成零件（格式、檢查在 web/src/woof-build.ts）。
 * sections 是一段一段的零件（畫出來的），templates 是樣板（用 { use: 名字 } 放在哪裡才畫）；改的時候只送要換的那幾段。純函式
 */
import { BUILD_LIMITS, SIZE_DEFAULT, type BuildPart, type V3 } from '../../web/src/woof-build';
import { hash } from '../../web/src/woof-land';

type Item = Record<string, unknown>;
export interface Recipe {
  templates: Record<string, Item[]>;
  sections: Record<string, Item[]>;
}
/** 一份配方最多多長（字）、樣板裡面用樣板最多幾層 */
export const RECIPE_MAX = 60_000;
const DEPTH_MAX = 4;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const NAME = /^[a-z][a-z0-9_-]{0,30}$/i;

/** 舊的配方換掉送來的那幾段（null 是拿掉那一段）；不對的說哪裡不對 */
export function mergeRecipe(old: Recipe | null, raw: { templates?: unknown; sections?: unknown }): Recipe | { errors: string[] } {
  const out: Recipe = { templates: { ...old?.templates }, sections: { ...old?.sections } };
  const errors: string[] = [];
  for (const kind of ['templates', 'sections'] as const) {
    const given = raw[kind];
    if (given === undefined || given === null) continue;
    if (!isObj(given)) {
      errors.push(`${kind} must be an object of named lists`);
      continue;
    }
    for (const [k, v] of Object.entries(given)) {
      if (!NAME.test(k)) errors.push(`${kind}.${k}: names are short words (a-z, 0-9, _)`);
      else if (v === null) delete out[kind][k];
      else if (!Array.isArray(v) || !v.every(isObj)) errors.push(`${kind}.${k}: must be a list of parts`);
      else out[kind][k] = v;
    }
  }
  if (errors.length) return { errors };
  if (!Object.keys(out.sections).length) return { errors: ['sections is empty: nothing would be drawn (templates are only drawn where a section uses them)'] };
  const size = JSON.stringify(out).length;
  return size > RECIPE_MAX ? { errors: [`the recipe is too long: ${size} characters, max ${RECIPE_MAX}`] } : out;
}

const PART_KEYS = new Set(['s', 'at', 'size', 'mat', 'color', 'turn', 'pitch', 'roll', 'sides', 'top', 'curve', 'lift', 'open', 'thick', 'pts', 'faces', 'smooth', 'ring', 'rep', 'solid', 'sit', 'pool', 'pilot', 'stay', 'life', 'scatter']);
const USE_KEYS = new Set(['use', 'at', 'turn', 'scale', 'mat', 'color', 'stay', 'ring', 'rep', 'scatter']);

/** 樣板放在哪裡：移到 at、轉 turn 度、放大 scale 倍；樣板裡沒寫材質、顏色的零件用這裡的 */
interface Frame {
  at: V3;
  turn: number;
  scale: number;
  mat?: unknown;
  color?: unknown;
  /** 可以駕駛的作品：樣板裡的零件都留在原地 */
  stay?: boolean;
}
const D = Math.PI / 180;
const spin = (turn: number, [x, y, z]: number[]): V3 => {
  const [c, s] = [Math.cos(turn * D), Math.sin(turn * D)];
  return [x * c + y * s, -x * s + y * c, z];
};
const vec3 = (v: unknown): V3 | null => (Array.isArray(v) && v.length === 3 && v.every(isNum) ? (v as V3) : null);

class Bad extends Error {}

/** 隨機散布：w×d 的橢圓裡放 n 個，彼此盡量離 gap 公尺，方向亂轉、大小差 vary；同一段每次都一樣 */
function scatter(raw: unknown, key: string): Array<{ d: [number, number]; turn: number; scale: number }> {
  const g = isObj(raw) ? raw : {};
  const wide = BUILD_LIMITS.radius * 2;
  const area = Array.isArray(g.area) && g.area.length === 2 && g.area.every((v) => isNum(v) && v > 0 && v <= wide) ? (g.area as number[]) : null;
  if (!isNum(g.n) || g.n < 1 || g.n > BUILD_LIMITS.repeat || !area) throw new Bad(`scatter needs n 1–${BUILD_LIMITS.repeat} and area [width, depth] (an ellipse, up to ${wide} m)`);
  const vary = isNum(g.vary) ? Math.max(0, Math.min(0.6, g.vary)) : 0.2;
  const gap = isNum(g.gap) ? Math.max(0, g.gap) : 0;
  let seed = isNum(g.seed) ? g.seed : 1;
  for (const c of key) seed = (seed * 31 + c.charCodeAt(0)) % 100_003;
  let i = 0;
  const rnd = (): number => hash(seed + 0.618 * ++i);
  const out: Array<{ d: [number, number]; turn: number; scale: number }> = [];
  for (let k = 0; k < Math.round(g.n); k++) {
    let best: [number, number] = [0, 0];
    let room = -1;
    // 試幾個位置，拿離別人夠遠的（都不夠遠就拿最遠的）
    for (let t = 0; t < 12 && room < gap; t++) {
      const [a, r] = [rnd() * 2 * Math.PI, Math.sqrt(rnd())];
      const p: [number, number] = [(Math.cos(a) * r * area[0]) / 2, (Math.sin(a) * r * area[1]) / 2];
      const near = out.reduce((m, q) => Math.min(m, Math.hypot(q.d[0] - p[0], q.d[1] - p[1])), Infinity);
      if (near > room) [best, room] = [p, near];
    }
    out.push({ d: best, turn: Math.round(rnd() * 360), scale: 1 + (rnd() * 2 - 1) * vary });
  }
  return out;
}

/** 一個樣板用在哪幾個地方（ring、rep、scatter 展開；算法跟 woof-build.ts 的 expandParts 一樣） */
function framesOf(it: Item, key: string): Frame[] {
  const at = it.at === undefined ? ([0, 0, 0] as V3) : vec3(it.at);
  if (!at) throw new Bad('at must be [right, forward, up] in metres');
  const turn = it.turn === undefined ? 0 : it.turn;
  const scale = it.scale === undefined ? 1 : it.scale;
  if (!isNum(turn)) throw new Bad('turn must be a number of degrees');
  if (!isNum(scale) || scale < 0.05 || scale > 20) throw new Bad('scale must be 0.05–20');
  const base: Frame = { at, turn, scale, mat: it.mat, color: it.color, ...(it.stay === true ? { stay: true } : {}) };
  let list: Frame[] = [base];
  if (it.scatter !== undefined) {
    if (it.ring !== undefined || it.rep !== undefined) throw new Bad('scatter cannot be combined with ring or rep');
    return scatter(it.scatter, key).map((s) => ({ ...base, at: [at[0] + s.d[0], at[1] + s.d[1], at[2]], turn: turn + s.turn, scale: scale * s.scale }));
  }
  if (it.ring !== undefined) {
    const g = isObj(it.ring) ? it.ring : {};
    if (!isNum(g.n) || g.n < 1 || g.n > BUILD_LIMITS.repeat || !isNum(g.r) || g.r < 0 || g.r > BUILD_LIMITS.radius) throw new Bad(`ring needs n 1–${BUILD_LIMITS.repeat} and r 0–${BUILD_LIMITS.radius}`);
    const [n, r, from, arc] = [Math.round(g.n), g.r, isNum(g.from) ? g.from : 0, isNum(g.arc) ? g.arc : 360];
    list = Array.from({ length: n }, (_, k) => {
      const a = from + (Math.abs(arc) >= 360 ? (arc * k) / n : n > 1 ? (arc * k) / (n - 1) : 0);
      return { ...base, at: [at[0] + Math.sin(a * D) * r, at[1] + Math.cos(a * D) * r, at[2]] as V3, turn: turn + (g.face === false ? 0 : a) };
    });
  }
  if (it.rep !== undefined) {
    const g = isObj(it.rep) ? it.rep : {};
    const d = vec3(g.d);
    if (!isNum(g.n) || g.n < 1 || g.n > BUILD_LIMITS.repeat || !d) throw new Bad(`rep needs n 1–${BUILD_LIMITS.repeat} and d [right, forward, up]`);
    const more = isNum(g.turn) ? g.turn : 0;
    list = Array.from({ length: Math.round(g.n) }, (_, k) => k).flatMap((k) => list.map((f) => ({ ...f, at: [f.at[0] + d[0] * k, f.at[1] + d[1] * k, f.at[2] + d[2] * k] as V3, turn: f.turn + more * k })));
  }
  return list;
}

/** 生物放大 k 倍：骨架、眼睛、身上長的東西、毛、走多遠都放大（不對的照原樣，檢查的時候會說） */
function growLife(life: Item, k: number): Item {
  const num = (v: unknown): unknown => (isNum(v) ? v * k : v);
  const vec = (v: unknown): unknown => (Array.isArray(v) ? v.map(num) : v);
  const out: Item = { ...life };
  if (Array.isArray(life.bones)) out.bones = life.bones.map((b) => (isObj(b) ? { ...b, p: vec(b.p), r: num(b.r) } : b));
  if (isObj(life.eyes)) out.eyes = { ...life.eyes, at: vec(life.eyes.at), r: num(life.eyes.r) };
  if (Array.isArray(life.on)) out.on = life.on.map((x) => (isObj(x) ? putIn({ at: [0, 0, 0], turn: 0, scale: k }, x) : x));
  if (isObj(life.patches) && life.patches.size !== undefined) out.patches = { ...life.patches, size: num(life.patches.size) };
  for (const key of ['fuzz', 'roam']) if (life[key] !== undefined) out[key] = num(life[key]);
  return out;
}

/** 把一個零件放進樣板的位置（轉、放大、移動） */
function putIn(f: Frame, it: Item): Item {
  const { at, turn, scale: k } = f;
  if (!at.some(Boolean) && !turn && k === 1 && f.mat === undefined && f.color === undefined && !f.stay) return it;
  const out: Item = { ...it, ...(f.stay ? { stay: true } : {}) };
  const p = vec3(it.at);
  if (!p) throw new Bad('at must be [right, forward, up] in metres');
  const q = spin(turn, p);
  out.at = [at[0] + q[0] * k, at[1] + q[1] * k, at[2] + q[2] * k];
  const ring = isObj(it.ring) ? it.ring : null;
  if (ring) out.ring = { ...ring, r: isNum(ring.r) ? ring.r * k : ring.r, from: (isNum(ring.from) ? ring.from : 0) + turn };
  // 圍成一圈、朝外的：方向跟著圈轉，自己不用再轉
  if (!ring || ring.face === false) out.turn = (isNum(it.turn) ? it.turn : 0) + turn;
  const rep = isObj(it.rep) ? it.rep : null;
  const d = rep && vec3(rep.d);
  if (rep && d) out.rep = { ...rep, d: spin(turn, d).map((v) => v * k) };
  if (k !== 1) {
    const size = it.size ?? SIZE_DEFAULT[it.s as BuildPart['s']];
    if (Array.isArray(size)) out.size = size.map((v) => (isNum(v) ? v * k : v));
    if (Array.isArray(it.open)) out.open = it.open.map((v) => (isNum(v) ? v * k : v));
    if (Array.isArray(it.pts)) out.pts = it.pts.map((t) => (Array.isArray(t) ? t.map((v) => (isNum(v) ? v * k : v)) : t));
    for (const key of ['thick', 'lift']) if (isNum(it[key])) out[key] = (it[key] as number) * k;
    if (isObj(it.life)) out.life = growLife(it.life, k);
  }
  // 樣板裡材質、顏色都沒寫的零件才用這裡的
  if (it.mat === undefined && it.color === undefined) {
    // 生物沒有材質，只換顏色
    if (f.mat !== undefined && it.s !== 'creature') out.mat = f.mat;
    if (f.color !== undefined) out.color = f.color;
  }
  return out;
}

/** 配方 → 零件；from 是每個零件從配方的哪裡來的（錯誤、浮在空中的說得出是哪一段） */
export function compileRecipe(r: Recipe): { parts: Item[]; from: string[] } | { errors: string[] } {
  const parts: Item[] = [];
  const from: string[] = [];
  const errors: string[] = [];
  const emit = (it: Item, stack: Frame[], where: string, root: string, depth: number): void => {
    if (parts.length > BUILD_LIMITS.parts) throw new RangeError(`too many parts: more than ${BUILD_LIMITS.parts}`);
    const isUse = own(it, 'use');
    const odd = Object.keys(it).filter((k) => !(isUse ? USE_KEYS : PART_KEYS).has(k));
    if (odd.length) throw new Bad(`unknown field ${odd.join(', ')} (fields: ${[...(isUse ? USE_KEYS : PART_KEYS)].join(', ')})`);
    if (isUse) {
      const name = it.use;
      if (typeof name !== 'string' || !own(r.templates, name)) throw new Bad(`no template called ${JSON.stringify(name)}`);
      if (depth >= DEPTH_MAX) throw new Bad(`templates are nested more than ${DEPTH_MAX} deep`);
      for (const f of framesOf(it, where)) r.templates[name].forEach((x, i) => one(x, [f, ...stack], `templates.${name}[${i}]`, root, depth + 1));
      return;
    }
    const put = (x: Item): void => {
      parts.push(stack.reduce((a, f) => putIn(f, a), x));
      from.push(where === root ? root : `${where} (used by ${root})`);
    };
    if (it.scatter === undefined) return put(it);
    if (it.ring !== undefined || it.rep !== undefined) throw new Bad('scatter cannot be combined with ring or rep');
    const { scatter: g, ...rest } = it;
    const at = vec3(it.at);
    if (!at) throw new Bad('at must be [right, forward, up] in metres');
    for (const s of scatter(g, where)) put(putIn({ at: [at[0] + s.d[0], at[1] + s.d[1], at[2]], turn: s.turn, scale: s.scale }, { ...rest, at: [0, 0, 0] }));
  };
  const one = (it: Item, stack: Frame[], where: string, root: string, depth: number): void => {
    try {
      emit(it, stack, where, root, depth);
    } catch (e) {
      if (!(e instanceof Bad)) throw e;
      const m = `${where}: ${e.message}`;
      if (!errors.includes(m)) errors.push(m);
    }
  };
  try {
    for (const [name, list] of Object.entries(r.sections)) list.forEach((it, i) => one(it, [], `${name}[${i}]`, `${name}[${i}]`, 0));
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    errors.unshift(`${e.message} (use ring and rep on single parts, fewer scattered templates)`);
  }
  return errors.length ? { errors: errors.slice(0, 12) } : { parts, from };
}
