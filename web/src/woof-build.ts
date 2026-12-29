/**
 * 汪星的作品（2026-12-16 使用者說要讓 Claude 理解汪星 3D 的世界、有能力自己建構；只能蓋在國館外面）：一個作品是一份資料，不是程式。
 * 2026-12-21 使用者說「除了不能在國館裡面、不能蓋掉別人作品、不能做人之外，其他不需要什麼限制」：BUILD_LIMITS 放到只剩不讓網頁、資料庫撐不住的上限，
 * 加了自由形狀（mesh），一個作品可以有很多隻生物。
 * 2026-12-29 使用者說「請幫我做」可以駕駛的：有一個零件是駕駛座（pilot）的作品，人可以坐上去開著飛（怎麼飛在 woof-fly.ts）。
 * 這裡是純函式（不用 three.js）：格式、檢查、展開重複的零件、走得上去／擋路的地方；worker（src/woofbuilds.ts）和
 * 3D（woof-build3d.ts 畫出來）用同一份。
 *
 * 座標（公尺）：作品中心是 [0, 0, 0]（地面），[往右, 往前, 往上]；heading 是「前」朝哪（0 北、90 東，順時針）。
 * 零件的 at 是底部的中心，size 是 [寬（左右）, 深（前後）, 高]；turn 從上面看順時針轉幾度，pitch 前面往上抬幾度，roll 右邊往下傾幾度（都繞著 at）
 */
import { creatureBox, FUZZ_MAX, parseCreature, SKIN_TRIS, territory, type Creature } from './woof-creature';
import { inRing, type Pt } from './woof-land';

export type V3 = [number, number, number];

/** 形狀（說明也是給建造者看的） */
export const BUILD_SHAPES = {
  box: '長方體',
  cyl: '柱子：size 寬深是直徑；sides 幾個面（3～32，預設 16；4 是方的），top 上面是下面的幾倍（預設 1，0 是尖的）',
  ball: '橢球；sides 幾個面（預設 16，很多顆小的用 7 比較省）',
  dome: '半球（平的在下面），sides 同上',
  gable: '兩面斜的屋頂（屋脊左右走）',
  roof: '翹起來的攢尖屋頂：sides 幾個面（3～12，預設 4），curve 往內凹多少（0～1，預設 0.5），lift 角往上翹幾公尺（預設 0.3），top 上面平的是下面的幾倍（預設 0）',
  arch: '有拱門的牆：open 是 [洞寬, 洞高]，洞的上面是圓的',
  bow: '拱橋的橋面：往前後跨 size 的深、中間拱起 size 的高，thick 多厚（預設 0.25）；走得上去',
  prism: '任意形狀的平台：pts 是一圈 [右, 前]，size 只用高',
  lathe: '轉出來的形狀（花瓶、石燈籠、噴水池）：pts 是由下到上的 [半徑, 高]，size 不用',
  tube: '管子、繩子、扶手：pts 是經過的 [右, 前, 上]（從 at 算），size 的寬是粗細；smooth 是不是彎得順（預設順）；不擋路',
  tree: '樹：size 寬是樹冠多寬、高是整棵多高；color 是葉子的顏色（粉紅就是開花的樹）',
  pine: '尖尖的針葉樹，size 同上',
  bush: '矮灌木',
  flowers: '一片小花（size 寬深是範圍），color 是花的顏色；不擋路',
  reeds: '一片細長的草葉（水邊的蘆葦、芒草）；不擋路',
  creature: '活的生物：軟軟的身體是一整張皮，會呼吸、眨眼、搖尾巴、在地盤裡走、睡覺、抬頭看人；寫在 life',
  mesh: '自由形狀：pts 是頂點 [右, 前, 上]（從 at 算），faces 是一個個面，每一面是頂點的編號（從 0 開始，3 個以上、照順序繞一圈）；兩面都看得到；size 不用；不擋路也站不上去（要擋、要站在上面就在裡面放實心的零件）',
} as const;
export type BuildShape = keyof typeof BUILD_SHAPES;

/** 材質：預設的顏色（零件寫了 color 就照寫的） */
export const BUILD_MATS = {
  stone: '#b9b6ad',
  concrete: '#c9c6bf',
  plaster: '#efe9dc',
  wood: '#a9794f',
  brick: '#b5694d',
  tile: '#5d7076',
  thatch: '#c9a866',
  metal: '#7d858a',
  glass: '#bfe0e6',
  cloth: '#e9dcc3',
  paint: '#ffffff',
  leaf: '#6fa04a',
  grass: '#8dbb5e',
  soil: '#8a6a4c',
  sand: '#dccba0',
  /** 水面：走不上去 */
  water: '#7fb8c9',
  /** 晚上會亮 */
  light: '#ffe2a6',
} as const;
export type BuildMat = keyof typeof BUILD_MATS;

/** 一個零件（存的格式；沒寫的照預設） */
export interface BuildPart {
  s: BuildShape;
  at: V3;
  size?: V3;
  mat?: BuildMat;
  /** #rrggbb */
  color?: string;
  turn?: number;
  pitch?: number;
  roll?: number;
  sides?: number;
  top?: number;
  curve?: number;
  lift?: number;
  open?: [number, number];
  thick?: number;
  pts?: number[][];
  smooth?: boolean;
  /** 圍成一圈：n 個、半徑 r，從 from 度開始（0 是前面，順時針）轉 arc 度（預設 360）；face 預設 true：每一個的「前」都朝外 */
  ring?: { n: number; r: number; from?: number; arc?: number; face?: boolean };
  /** 排成一排：n 個，每一個比前一個多移 d、多轉 turn 度（跟 ring 一起用時整圈一起重複） */
  rep?: { n: number; d: V3; turn?: number };
  /** false：不擋路、也站不上去（布、藤蔓） */
  solid?: boolean;
  /** 可以坐（點了問要不要坐，面向這個零件的前面） */
  sit?: boolean;
  /** 駕駛座（一個作品最多一個）：整個作品可以開著飛，往前是這個零件的前面；stay：飛走的時候留在原地的零件（起降的平台、樓梯） */
  pilot?: boolean;
  stay?: boolean;
  /** mat 是 light 的：false 就只有自己亮，不照亮底下的地（很多盞擠在一起的時候用） */
  pool?: boolean;
  /** creature：骨架、眼睛、走多遠（woof-creature.ts） */
  life?: Creature;
  /** mesh：一個個面（pts 的編號） */
  faces?: number[][];
}
export interface BuildInput {
  /** 叫什麼、為什麼蓋（點作品看得到） */
  name: string;
  note: string;
  lat: number;
  lng: number;
  heading: number;
  parts: BuildPart[];
}
export interface WoofBuild extends BuildInput {
  id: number;
  version: number;
  /** 大家都看得到；false 只有管理者看得到 */
  public: boolean;
  /** 可以請建造小幫手改的：管理者看是他蓋的（有配方）、其他人看是自己請他蓋的 */
  mine?: boolean;
  /** 別人用順幣請他蓋的（只給管理者） */
  asked?: boolean;
  /**
   * 地球的市政提案（2026-12-22 使用者說在 3D 裡放小幫手解決市政問題）：解決哪一則市政問題（events.id）、管理員的決定（採用、不採用，還沒決定是 null）、
   * 要換掉那裡現在的東西（看這個提案時現在的不畫）；汪星的作品沒有這幾個
   */
  issue?: number;
  decision?: 'adopted' | 'rejected' | null;
  replaces?: boolean;
  /** 自己請市政小幫手提的：還可以請他改幾次（一般人一個提案 2 次） */
  editsLeft?: number;
  /** 大家的評分：平均幾顆星、幾個人評、你給幾顆（沒評是沒有） */
  stars?: number;
  votes?: number;
  myStars?: number;
}

/**
 * 上限（2026-12-21 使用者說除了國館、別人的作品、不能做人，其他不需要限制）：只留不讓網頁、資料庫撐不住的
 * （D1 一列最多約 2 MB；三角形太多手機畫不動；生物的皮每一格跟著骨頭動）
 */
export const BUILD_LIMITS = {
  name: 20,
  note: 200,
  /** 幾個零件、展開重複以後幾個 */
  parts: 6000,
  pieces: 20_000,
  /** 離中心最遠、最高、最深（公尺） */
  radius: 200,
  up: 600,
  down: 50,
  /** 畫出來的三角形（估的） */
  tris: 400_000,
  /** 存的資料多大 */
  bytes: 1_500_000,
  /** 幾隻生物 */
  creatures: 10,
  /** 一個零件的大小、一圈幾個點（prism、lathe、tube）、自由形狀幾個頂點幾個面、ring 和 rep 最多幾個 */
  size: 600,
  pts: 500,
  meshPts: 5000,
  meshFaces: 8000,
  repeat: 1000,
} as const;

/** 展開以後的一個零件：位置、方向、大小都算好了 */
export interface Piece {
  s: BuildShape;
  at: V3;
  size: V3;
  turn: number;
  pitch: number;
  roll: number;
  mat: BuildMat;
  color: string;
  sides: number;
  top: number;
  curve: number;
  lift: number;
  open: [number, number];
  thick: number;
  pts: number[][];
  faces: number[][];
  smooth: boolean;
  solid: boolean;
  sit: boolean;
  pool: boolean;
  pilot?: boolean;
  stay?: boolean;
  life?: Creature;
  /** 第幾個零件展開的 */
  part: number;
}

const D = Math.PI / 180;
/** 零件自己的座標 → 作品的座標（先 roll、再 pitch、再 turn、再移到 at） */
export function place(p: Pick<Piece, 'at' | 'turn' | 'pitch' | 'roll'>, v: V3): V3 {
  const r = turnVec(p, v);
  return [r[0] + p.at[0], r[1] + p.at[1], r[2] + p.at[2]];
}
function turnVec(p: Pick<Piece, 'turn' | 'pitch' | 'roll'>, [x, y, z]: V3): V3 {
  if (p.roll) {
    const [c, s] = [Math.cos(p.roll * D), Math.sin(p.roll * D)];
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (p.pitch) {
    const [c, s] = [Math.cos(p.pitch * D), Math.sin(p.pitch * D)];
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (p.turn) {
    const [c, s] = [Math.cos(p.turn * D), Math.sin(p.turn * D)];
    [x, y] = [x * c + y * s, -x * s + y * c];
  }
  return [x, y, z];
}
/** 作品的座標 → 往東、往北（離作品中心）；反過來 */
export const toWorld = (heading: number, x: number, y: number): Pt => {
  const [c, s] = [Math.cos(heading * D), Math.sin(heading * D)];
  return [x * c + y * s, -x * s + y * c];
};
export const toLocal = (heading: number, e: number, n: number): Pt => {
  const [c, s] = [Math.cos(heading * D), Math.sin(heading * D)];
  return [e * c - n * s, e * s + n * c];
};

/** 沒寫大小的零件多大 */
export const SIZE_DEFAULT: Partial<Record<BuildShape, V3>> = { tree: [4, 4, 6], pine: [3, 3, 7], bush: [1.2, 1.2, 0.8], flowers: [2, 2, 0.3], reeds: [1.5, 1, 1.2], tube: [0.08, 0.08, 0.08] };
const PLANTS = new Set<BuildShape>(['tree', 'pine', 'bush', 'flowers', 'reeds']);

function base(p: BuildPart, i: number): Piece {
  const mat = p.mat ?? (PLANTS.has(p.s) ? 'leaf' : p.s === 'creature' ? 'paint' : 'stone');
  const box = p.life && creatureBox(p.life);
  return {
    s: p.s,
    at: p.at,
    size: box ? (box[1].map((v, k) => v - box[0][k]) as V3) : (p.size ?? SIZE_DEFAULT[p.s] ?? [1, 1, 1]),
    turn: p.turn ?? 0,
    pitch: p.pitch ?? 0,
    roll: p.roll ?? 0,
    mat,
    color: p.color ?? (p.s === 'flowers' ? '#f3b8c8' : p.s === 'creature' ? '#c9b79c' : BUILD_MATS[mat]),
    sides: p.sides ?? (p.s === 'roof' ? 4 : 16),
    top: p.top ?? (p.s === 'roof' ? 0 : 1),
    curve: p.curve ?? 0.5,
    lift: p.lift ?? 0.3,
    open: p.open ?? [0, 0],
    thick: p.thick ?? 0.25,
    pts: p.pts ?? [],
    faces: p.faces ?? [],
    smooth: p.smooth !== false,
    solid: p.solid !== false && p.s !== 'tube' && p.s !== 'flowers' && p.s !== 'reeds' && p.s !== 'creature' && p.s !== 'mesh',
    sit: p.sit === true,
    pool: p.pool !== false,
    ...(p.pilot ? { pilot: true } : {}),
    ...(p.stay ? { stay: true } : {}),
    ...(p.life ? { life: p.life } : {}),
    part: i,
  };
}
/** 把 ring、rep 展開成一個個零件 */
export function expandParts(parts: BuildPart[]): Piece[] {
  const out: Piece[] = [];
  parts.forEach((p, i) => {
    const b = base(p, i);
    const ringed: Piece[] = [];
    if (p.ring) {
      const { n, r, from = 0, arc = 360, face = true } = p.ring;
      for (let k = 0; k < n; k++) {
        // 整圈的最後一個不跟第一個重疊；不是整圈的頭尾都有
        const a = from + (Math.abs(arc) >= 360 ? (arc * k) / n : n > 1 ? (arc * k) / (n - 1) : 0);
        ringed.push({ ...b, at: [b.at[0] + Math.sin(a * D) * r, b.at[1] + Math.cos(a * D) * r, b.at[2]], turn: b.turn + (face ? a : 0) });
      }
    } else ringed.push(b);
    const rep = p.rep;
    for (let k = 0; k < (rep?.n ?? 1); k++)
      for (const q of ringed) out.push(rep && k ? { ...q, at: [q.at[0] + rep.d[0] * k, q.at[1] + rep.d[1] * k, q.at[2] + rep.d[2] * k], turn: q.turn + (rep.turn ?? 0) * k } : q);
  });
  return out;
}

// ---- 多大：零件自己座標的範圍、轉好以後的範圍
/** 零件自己座標的 [最小, 最大] */
function localBox(p: Piece): [V3, V3] {
  const [w, d, h] = p.size;
  if (p.life) return creatureBox(p.life);
  if (p.s === 'prism' || p.s === 'lathe' || p.s === 'tube' || p.s === 'mesh') {
    const lo: V3 = [Infinity, Infinity, p.s === 'prism' ? 0 : Infinity];
    const hi: V3 = [-Infinity, -Infinity, p.s === 'prism' ? h : -Infinity];
    const put = (x: number, y: number, z: number, r = 0): void => {
      [lo[0], lo[1], lo[2]] = [Math.min(lo[0], x - r), Math.min(lo[1], y - r), Math.min(lo[2], z - (p.s === 'tube' ? r : 0))];
      [hi[0], hi[1], hi[2]] = [Math.max(hi[0], x + r), Math.max(hi[1], y + r), Math.max(hi[2], z + (p.s === 'tube' ? r : 0))];
    };
    for (const q of p.pts) {
      if (p.s === 'prism') put(q[0], q[1], 0);
      else if (p.s === 'lathe') put(0, 0, q[1], q[0]);
      else put(q[0], q[1], q[2], p.s === 'tube' ? w / 2 : 0);
    }
    return [lo, hi];
  }
  if (p.s === 'bow') return [[-w / 2, -d / 2, -p.thick], [w / 2, d / 2, h]];
  return [[-w / 2, -d / 2, 0], [w / 2, d / 2, h + (p.s === 'roof' ? p.lift * 0.2 : 0)]];
}
/** 轉好以後的範圍（作品的座標） */
export function pieceBox(p: Piece): [V3, V3] {
  const [a, b] = localBox(p);
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const x of [a[0], b[0]])
    for (const y of [a[1], b[1]])
      for (const z of [a[2], b[2]]) {
        const q = place(p, [x, y, z]);
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], q[k]);
          hi[k] = Math.max(hi[k], q[k]);
        }
      }
  return [lo, hi];
}
/** 作品佔的地（凸包，作品的座標；樹冠不算，只算樹幹旁邊一點；生物算整個地盤） */
export function footprint(pieces: Piece[]): Pt[] {
  const pts: Pt[] = [];
  for (const p of pieces) {
    if (p.s === 'tree' || p.s === 'pine') {
      for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) pts.push([p.at[0] + x, p.at[1] + y]);
      continue;
    }
    if (p.life) {
      const r = territory(p.life);
      for (let k = 0; k < 16; k++) pts.push([p.at[0] + Math.sin((k * Math.PI) / 8) * r, p.at[1] + Math.cos((k * Math.PI) / 8) * r]);
      continue;
    }
    const [a, b] = localBox(p);
    for (const x of [a[0], b[0]]) for (const y of [a[1], b[1]]) for (const z of [a[2], b[2]]) pts.push(place(p, [x, y, z]).slice(0, 2) as Pt);
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const half = (list: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.reverse())];
}
// ---- 可以駕駛的（2026-12-29）
/** 飛起來的部分最長最寬、最高幾公尺（太大會卡在房子中間） */
export const CRAFT_MAX = { long: 12, tall: 12 } as const;
/** 坐在座位上眼睛比座面高多少 */
export const PILOT_EYE = 0.75;
/** 開著飛的作品：座位、會動的零件多大（都是作品的座標） */
export interface Craft {
  /** 座面中間 [右, 前, 上]；往前是幾度 */
  seat: V3;
  turn: number;
  /** 飛起來的零件的範圍 [左, 後, 右, 前]、最低、最高 */
  box: [number, number, number, number];
  lo: number;
  hi: number;
  /** 轉動的中心、離中心最遠到哪 */
  c: Pt;
  r: number;
  /** 看底下多高、旁邊有沒有撞到用的點（外框和裡面，大約 2 公尺一點） */
  probe: Pt[];
}
/** 這個零件會跟著飛走 */
export const flies = (p: Piece): boolean => !p.stay && !p.life;
export function craftOf(pieces: Piece[]): Craft | null {
  const seat = pieces.find((p) => p.pilot);
  if (!seat) return null;
  const moving = pieces.filter(flies);
  const box: Craft['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  let [lo, hi] = [Infinity, -Infinity];
  for (const p of moving) {
    const [a, b] = pieceBox(p);
    [box[0], box[1], box[2], box[3]] = [Math.min(box[0], a[0]), Math.min(box[1], a[1]), Math.max(box[2], b[0]), Math.max(box[3], b[1])];
    [lo, hi] = [Math.min(lo, a[2]), Math.max(hi, b[2])];
  }
  const c: Pt = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const ring = footprint(moving);
  const probe: Pt[] = [];
  const STEP = 2;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP));
    // 很短的邊（圓的東西）：隔得夠遠才多看一點
    for (let k = 0; k < n; k++) {
      const q: Pt = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (!probe.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < STEP * 0.6)) probe.push(q);
    }
  });
  for (let x = box[0] + STEP / 2; x < box[2]; x += STEP) for (let y = box[1] + STEP / 2; y < box[3]; y += STEP) if (inRing([x, y], ring)) probe.push([x, y]);
  if (!probe.length) probe.push(c);
  const r = Math.max(...ring.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])), 0.5);
  return { seat: [seat.at[0], seat.at[1], seat.at[2] + seat.size[2]], turn: seat.turn, box, lo, hi, c, r, probe };
}
function craftErrors(pieces: Piece[]): string[] {
  const seats = pieces.filter((p) => p.pilot);
  if (!seats.length) return [];
  const at = `parts[${seats[0].part}]`;
  if (seats.length > 1) return [`${at}: a build has one pilot seat, this has ${seats.length} (no ring or rep on it)`];
  const alive = pieces.find((p) => p.life);
  if (alive) return [`parts[${alive.part}]: a build that people fly cannot have creatures`];
  const c = craftOf(pieces)!;
  const [w, d, h] = [c.box[2] - c.box[0], c.box[3] - c.box[1], c.hi - c.lo];
  const out: string[] = [];
  if (Math.max(w, d) > CRAFT_MAX.long + 0.05 || h > CRAFT_MAX.tall + 0.05)
    out.push(`the parts that fly are ${w.toFixed(1)} × ${d.toFixed(1)} m and ${h.toFixed(1)} m high, max ${CRAFT_MAX.long} × ${CRAFT_MAX.long} m and ${CRAFT_MAX.tall} m high (give parts that belong to the ground stay: true)`);
  if (c.lo < -0.3) {
    const low = pieces.find((p) => flies(p) && pieceBox(p)[0][2] < -0.3)!;
    out.push(`parts[${low.part}]: parts that fly must be above the ground (up ≥ 0), or stay: true`);
  }
  return out;
}
/** 坐在駕駛座往前看，被哪一個零件擋住（第幾個零件、前面幾公尺；看得出去是 null） */
export function pilotBlocked(pieces: Piece[]): { part: number; m: number } | null {
  const c = craftOf(pieces);
  if (!c) return null;
  const solids = new BuildSolids(pieces.filter((p) => flies(p) && !p.pilot && p.mat !== 'glass'));
  const eye = c.seat[2] + PILOT_EYE;
  const [dx, dy] = toWorld(c.turn, 0, 1);
  for (let m = 0.25; m <= 8; m += 0.1) {
    const hit = solids.at(c.seat[0] + dx * m, c.seat[1] + dy * m).find((s) => s.lo < eye + 0.06 && s.hi > eye - 0.06);
    if (hit) return { part: hit.piece.part, m: Math.round(m * 10) / 10 };
  }
  return null;
}
/**
 * 牽著的小法跟你搭飛船坐在哪（作品的座標 [右, 前, 上]，上是牠腳下多高；跟駕駛座面向同一邊）：
 * side：駕駛座旁邊平的、上面空的、看得到外面（沒有被船邊的板子擋住）的地方，近的先、右邊先，沒有是 null；
 * lap：你腿上（旁邊沒地方、你坐到駕駛座上看的時候）
 * （2026-12-29 使用者說「如果上小法牽繩搭飛行器 也能一起飛行」）
 */
export interface MateSpot {
  side: V3 | null;
  lap: V3;
}
/** 小法坐著佔多大：前後、左右各一半，頭上面要空多高，眼睛多高 */
const MATE = { long: 0.2, wide: 0.13, tall: 0.5, eye: 0.3 };
export function mateSpot(pieces: Piece[]): MateSpot | null {
  const c = craftOf(pieces);
  if (!c) return null;
  const solids = new BuildSolids(pieces.filter(flies));
  const top = c.seat[2];
  /** 座位的左右 x、前後 y */
  const spansAt = (x: number, y: number): Span[] => {
    const [dx, dy] = toWorld(c.turn, x, y);
    return solids.at(c.seat[0] + dx, c.seat[1] + dy);
  };
  /** 那裡站得到多高（太低、頭上有東西是 null） */
  const level = (x: number, y: number): number | null => {
    const spans = spansAt(x, y);
    const z = Math.max(-Infinity, ...spans.filter((s) => !s.water && s.hi < top + 0.25).map((s) => s.hi));
    return z < top - 0.8 || spans.some((s) => s.lo < z + MATE.tall && s.hi > z + 0.02) ? null : z;
  };
  const at = (x: number, y: number, z: number): V3 => {
    const [dx, dy] = toWorld(c.turn, x, y);
    return [c.seat[0] + dx, c.seat[1] + dy, z];
  };
  // 腿上：靠膝蓋那邊（坐在駕駛座上看得到牠的頭），前面有方向盤、板子就往後一點
  const lapUp = top + 0.13;
  const lapAt = [0.36, 0.3, 0.24].find((y) => [-0.1, 0, 0.1].every((x) => [0, 0.1, 0.2].every((m) => !spansAt(x, y + m).some((s) => s.lo < lapUp + 0.42 && s.hi > lapUp + 0.02)))) ?? 0.18;
  const lap = at(0, lapAt, lapUp);
  const tries: [number, number, number][] = [];
  for (let i = 0; i <= 6; i++) for (const side of [1, -1]) for (let y = -0.3; y < 0.55; y += 0.1) tries.push([side * (0.45 + i * 0.1), y, 0.45 + i * 0.1 + 0.6 * Math.abs(y - 0.15) + (side < 0 ? 0.01 : 0)]);
  for (const [x, y] of tries.sort((a, b) => a[2] - b[2])) {
    const z = level(x, y);
    if (z === null) continue;
    let ok = true;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) ok &&= Math.abs((level(x + a * MATE.wide, y + b * MATE.long) ?? Infinity) - z) < 0.06;
    // 往旁邊看得出去嗎
    for (let m = MATE.wide; m < 1.5; m += 0.05) ok &&= !spansAt(x + Math.sign(x) * m, y).some((s) => s.piece.mat !== 'glass' && s.lo < z + MATE.eye && s.hi > z + MATE.eye);
    if (!ok) continue;
    return { side: at(x, y, z), lap };
  }
  return { side: null, lap };
}
/** 作品佔的地，換到汪星的公尺座標（c：作品中心） */
export const worldFootprint = (b: Pick<BuildInput, 'heading'>, c: Pt, pieces: Piece[]): Pt[] =>
  footprint(pieces).map(([x, y]) => {
    const [e, n] = toWorld(b.heading, x, y);
    return [c[0] + e, c[1] + n];
  });

// ---- 畫出來大概幾個三角形（woof-build3d.ts 的畫法）
export function trisOf(p: Piece): number {
  switch (p.s) {
    case 'box':
      return 12;
    case 'cyl':
      return p.sides * 4;
    case 'ball':
      return p.sides * 2 * (ballRows(p.sides) - 1);
    case 'dome':
      return p.sides * ballRows(p.sides) + p.sides;
    case 'gable':
      return 8;
    case 'roof':
      return p.sides * 6 * 6 * 4 + p.sides * 12;
    case 'arch':
      return 90;
    case 'bow':
      return 16 * 8 + 4;
    case 'prism':
      return p.pts.length * 4;
    case 'lathe':
      return p.pts.length * 48;
    case 'tube':
      return p.smooth ? p.pts.length * 6 * 12 : p.pts.length * 28;
    case 'tree':
      return (treeBlobs(p) + 1) * 80 + 28;
    case 'pine':
      return 60;
    case 'bush':
      return 240;
    case 'flowers':
      return flowerCount(p) * 26;
    case 'reeds':
      return reedCount(p) * 2;
    case 'mesh':
      // 兩面都畫
      return p.faces.reduce((a, f) => a + (f.length - 2) * 2, 0);
    case 'creature': {
      const on = p.life?.on ?? [];
      return SKIN_TRIS * 1.2 + (p.life?.fuzz ? FUZZ_MAX : 0) + 400 + expandParts(on).reduce((a, q) => a + trisOf(q) * (on[q.part].mirror ? 2 : 1), 0);
    }
  }
}
/** 樹冠除了中間那一團，旁邊還有幾團 */
export const treeBlobs = (p: Piece): number => (p.size[0] > 6 ? 13 : 4);
/** 球從上到下分幾層 */
export const ballRows = (sides: number): number => Math.max(4, Math.round(sides * 0.75));
export const flowerCount = (p: Piece): number => Math.max(3, Math.min(120, Math.round(p.size[0] * p.size[1] * 9)));
export const reedCount = (p: Piece): number => Math.max(6, Math.min(240, Math.round(p.size[0] * p.size[1] * 60)));

// ---- 檢查送來的作品
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r2 = (v: number): number => Math.round(v * 100) / 100;
const clean = (v: unknown, max: number): string => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, max).join('') : '');
const COLOR = /^#[0-9a-f]{6}$/i;

/** 檢查一個零件：對的整理成存的格式，不對的說哪裡不對 */
function parsePart(x: unknown): BuildPart | string {
  const b = (x ?? {}) as Record<string, unknown>;
  const s = b.s as BuildShape;
  if (typeof s !== 'string' || !Object.prototype.hasOwnProperty.call(BUILD_SHAPES, s)) return `s must be one of ${Object.keys(BUILD_SHAPES).join(', ')}`;
  const vec = (v: unknown, n: number): number[] | null => (Array.isArray(v) && v.length === n && v.every(isNum) ? v.map(r2) : null);
  const at = vec(b.at, 3);
  if (!at) return 'at must be [right, forward, up] in metres';
  const p: BuildPart = { s, at: at as V3 };
  if (s === 'creature') {
    const odd = ['size', 'mat', 'pitch', 'roll', 'ring', 'rep', 'sit'].filter((k) => b[k] !== undefined);
    if (odd.length) return `a creature has no ${odd.join(', ')} (its shape is in life)`;
    const life = parseCreature(b.life, parsePart);
    if (typeof life === 'string') return life;
    p.life = life;
  } else if (b.life !== undefined) return 'life is only for s: "creature"';
  if (b.size !== undefined) {
    const size = vec(b.size, 3);
    if (!size || size.some((v) => v < 0.01 || v > BUILD_LIMITS.size)) return `size must be [width, depth, height], each 0.01–${BUILD_LIMITS.size}`;
    p.size = size as V3;
  } else if (!SIZE_DEFAULT[s] && s !== 'lathe' && s !== 'creature' && s !== 'mesh') return 'size is required';
  if (b.mat !== undefined) {
    if (typeof b.mat !== 'string' || !Object.prototype.hasOwnProperty.call(BUILD_MATS, b.mat)) return `mat must be one of ${Object.keys(BUILD_MATS).join(', ')}`;
    p.mat = b.mat as BuildMat;
  }
  if (b.color !== undefined) {
    if (typeof b.color !== 'string' || !COLOR.test(b.color)) return 'color must be #rrggbb';
    p.color = b.color.toLowerCase();
  }
  const ranges = { turn: [-3600, 3600], pitch: [-90, 90], roll: [-180, 180], sides: [3, 64], top: [0, 10], curve: [0, 1], lift: [0, 30], thick: [0.02, 50] } as const;
  for (const [k, [lo, hi]] of Object.entries(ranges)) {
    const v = b[k];
    if (v === undefined) continue;
    if (!isNum(v) || v < lo || v > hi) return `${k} must be ${lo}–${hi}`;
    p[k as keyof typeof ranges] = k === 'sides' ? Math.round(v) : r2(v);
  }
  if (s === 'roof' && (p.sides ?? 4) > 12) return 'roof sides must be 3–12';
  if (s === 'arch') {
    const open = vec(b.open, 2);
    if (!open || open[0] <= 0 || open[1] <= 0 || open[0] >= p.size![0] || open[1] >= p.size![2]) return 'open must be [width, height], smaller than the wall';
    p.open = open as [number, number];
  }
  if (s === 'prism' || s === 'lathe' || s === 'tube') {
    const n = s === 'tube' ? 3 : 2;
    const pts = Array.isArray(b.pts) ? b.pts.map((q) => vec(q, n)) : [];
    if (pts.length < (s === 'prism' ? 3 : 2) || pts.length > BUILD_LIMITS.pts || pts.some((q) => !q)) return `pts must be ${s === 'prism' ? '3' : '2'}–${BUILD_LIMITS.pts} points of ${n} numbers`;
    if (s === 'lathe' && pts.some((q, k) => q![0] < 0 || (k > 0 && q![1] < pts[k - 1]![1]))) return 'lathe pts must be [radius ≥ 0, height] from bottom to top';
    p.pts = pts as number[][];
  }
  if (s === 'mesh') {
    const pts = Array.isArray(b.pts) ? b.pts.map((q) => vec(q, 3)) : [];
    if (pts.length < 3 || pts.length > BUILD_LIMITS.meshPts || pts.some((q) => !q)) return `mesh pts must be 3–${BUILD_LIMITS.meshPts} points [right, forward, up]`;
    const faces = Array.isArray(b.faces) ? b.faces : [];
    if (!faces.length || faces.length > BUILD_LIMITS.meshFaces) return `mesh faces must be 1–${BUILD_LIMITS.meshFaces} faces`;
    const bad = faces.findIndex((f) => !Array.isArray(f) || f.length < 3 || f.length > 64 || f.some((k) => !Number.isInteger(k) || k < 0 || k >= pts.length));
    if (bad >= 0) return `mesh faces[${bad}] must be 3–64 point numbers (0–${pts.length - 1})`;
    p.pts = pts as number[][];
    p.faces = (faces as number[][]).map((f) => [...f]);
  } else if (b.faces !== undefined) return 'faces is only for s: "mesh"';
  if (b.smooth === false) p.smooth = false;
  if (b.solid === false) p.solid = false;
  if (b.sit === true) p.sit = true;
  if (b.pool === false) p.pool = false;
  if (b.stay === true) p.stay = true;
  if (b.pilot === true) {
    if (s !== 'box' && s !== 'cyl') return "pilot is only for a seat of s: \"box\" or \"cyl\"";
    if (p.pitch || p.roll || p.solid === false || p.stay) return 'the pilot seat must be level, solid and not stay';
    p.pilot = true;
  }
  if (b.ring !== undefined) {
    const g = (b.ring ?? {}) as Record<string, unknown>;
    if (!isNum(g.n) || g.n < 1 || g.n > BUILD_LIMITS.repeat || !isNum(g.r) || g.r < 0 || g.r > BUILD_LIMITS.radius) return `ring needs n 1–${BUILD_LIMITS.repeat} and r 0–${BUILD_LIMITS.radius}`;
    p.ring = { n: Math.round(g.n), r: r2(g.r) };
    if (isNum(g.from)) p.ring.from = r2(g.from);
    if (isNum(g.arc)) p.ring.arc = r2(g.arc);
    if (g.face === false) p.ring.face = false;
  }
  if (b.rep !== undefined) {
    const g = (b.rep ?? {}) as Record<string, unknown>;
    const d = vec(g.d, 3);
    if (!isNum(g.n) || g.n < 1 || g.n > BUILD_LIMITS.repeat || !d) return `rep needs n 1–${BUILD_LIMITS.repeat} and d [right, forward, up]`;
    p.rep = { n: Math.round(g.n), d: d as V3 };
    if (isNum(g.turn)) p.rep.turn = r2(g.turn);
  }
  return p;
}
/** 檢查一串零件：不對的每一個說明第幾個零件、哪裡不對（最多 12 個） */
export function parseParts(raw: unknown): { parts: BuildPart[] } | { errors: string[] } {
  if (!Array.isArray(raw) || !raw.length) return { errors: ['parts must be a non-empty array'] };
  if (raw.length > BUILD_LIMITS.parts) return { errors: [`too many parts: ${raw.length} > ${BUILD_LIMITS.parts}（重複的用 rep、ring）`] };
  const errors: string[] = [];
  const parts: BuildPart[] = [];
  raw.forEach((x: unknown, i) => {
    const p = parsePart(x);
    if (typeof p === 'string') errors.push(`parts[${i}]: ${p}`);
    else parts.push(p);
  });
  if (errors.length) return { errors: errors.slice(0, 12) };
  let n = 0;
  for (const p of parts) n += (p.ring?.n ?? 1) * (p.rep?.n ?? 1);
  const alive = parts.filter((p) => p.s === 'creature').length;
  if (alive > BUILD_LIMITS.creatures) return { errors: [`at most ${BUILD_LIMITS.creatures} creatures in a build, this has ${alive}`] };
  if (n > BUILD_LIMITS.pieces) return { errors: [`too many pieces after ring/rep: ${n} > ${BUILD_LIMITS.pieces}`] };
  const pieces = expandParts(parts);
  for (const p of pieces) {
    const [lo, hi] = pieceBox(p);
    const far = p.life ? Math.hypot(p.at[0], p.at[1]) + territory(p.life) : Math.max(Math.hypot(lo[0], lo[1]), Math.hypot(hi[0], hi[1]), Math.hypot(lo[0], hi[1]), Math.hypot(hi[0], lo[1]));
    if (far > BUILD_LIMITS.radius * 1.15) errors.push(`parts[${p.part}]: reaches ${far.toFixed(1)} m from the centre, max ${BUILD_LIMITS.radius}`);
    else if (hi[2] > BUILD_LIMITS.up) errors.push(`parts[${p.part}]: ${hi[2].toFixed(1)} m high, max ${BUILD_LIMITS.up}`);
    else if (lo[2] < -BUILD_LIMITS.down - 0.01) errors.push(`parts[${p.part}]: ${lo[2].toFixed(1)} m below ground, max ${BUILD_LIMITS.down}`);
    if (errors.length >= 12) break;
  }
  if (errors.length) return { errors: [...new Set(errors)] };
  const tris = pieces.reduce((a, p) => a + trisOf(p), 0);
  if (tris > BUILD_LIMITS.tris) return { errors: [`too heavy to draw: about ${tris} triangles, max ${BUILD_LIMITS.tris}`] };
  const bad = craftErrors(pieces);
  if (bad.length) return { errors: bad };
  if (JSON.stringify(parts).length > BUILD_LIMITS.bytes) return { errors: [`parts JSON is too big, max ${BUILD_LIMITS.bytes} characters`] };
  return { parts };
}
/** 檢查整個作品（位置合不合適另外看 woof-land.ts） */
export function parseBuild(raw: unknown): { build: BuildInput } | { errors: string[] } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const name = clean(b.name, BUILD_LIMITS.name);
  if (!name) errors.push('name is required');
  if (!isNum(b.lat) || !isNum(b.lng)) errors.push('lat and lng are required');
  if (b.heading !== undefined && !isNum(b.heading)) errors.push('heading must be a number');
  const parts = parseParts(b.parts);
  if ('errors' in parts) errors.push(...parts.errors);
  if (errors.length || 'errors' in parts) return { errors };
  const r7 = (v: number): number => Math.round(v * 1e7) / 1e7;
  const h = isNum(b.heading) ? b.heading : 0;
  return { build: { name, note: clean(b.note, BUILD_LIMITS.note), lat: r7(b.lat as number), lng: r7(b.lng as number), heading: r2(((h % 360) + 360) % 360), parts: parts.parts } };
}

/**
 * 提醒（不擋）：浮在半空中的零件——沒碰到地面，也沒碰到（差 8 公分內）碰得到地面的零件。建造者看不到畫面的時候靠這個發現
 */
export function floating(pieces: Piece[]): number[] {
  const GAP = 0.08;
  const bs = pieces.map(pieceBox);
  // 飄著的生物不算浮在半空
  const ok = bs.map(([lo], i) => lo[2] <= GAP || !!pieces[i].life);
  const queue = ok.flatMap((v, i) => (v ? [i] : []));
  const touch = (a: [V3, V3], b: [V3, V3]): boolean => [0, 1, 2].every((k) => a[0][k] <= b[1][k] + GAP && b[0][k] <= a[1][k] + GAP);
  while (queue.length) {
    const i = queue.pop()!;
    for (let j = 0; j < bs.length; j++)
      if (!ok[j] && touch(bs[i], bs[j])) {
        ok[j] = true;
        queue.push(j);
      }
  }
  return [...new Set(pieces.flatMap((p, i) => (ok[i] ? [] : [p.part])))];
}

// ---- 站得上去、擋路的地方
/** 這一點上下的一段實心：底、頂（公尺，作品的地面是 0） */
export interface Span {
  lo: number;
  hi: number;
  water: boolean;
  /** 哪一個實心的東西（同一個作品裡的編號） */
  id: number;
  piece: Piece;
}
/** 一個凸的實心：一組平面 n·v ≤ d；或一圈多邊形（prism） */
type Solid = { planes: Array<[V3, number]>; piece: Piece } | { ring: Pt[]; lo: number; hi: number; piece: Piece };

/** 從一圈點（由上面看逆時針）和上面一圈做出凸的柱體的平面 */
function frustum(bottom: V3[], topRing: V3[]): Array<[V3, number]> {
  const out: Array<[V3, number]> = [];
  const face = (a: V3, b: V3, c: V3): void => {
    const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    const m = n.map((x) => x / l) as V3;
    out.push([m, m[0] * a[0] + m[1] * a[1] + m[2] * a[2]]);
  };
  const n = bottom.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = [bottom[i], bottom[(i + 1) % n]];
    const [c, d] = [topRing[(i + 1) % n], topRing[i]];
    // 上面縮成一點時 c、d 是同一點
    face(a, b, Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]) > 1e-6 ? c : d);
  }
  out.push([[0, 0, -1], -Math.min(...bottom.map((q) => q[2]))]);
  out.push([[0, 0, 1], Math.max(...topRing.map((q) => q[2]))]);
  return out;
}
/** 一圈點：n 個面，寬 w、深 d 的橢圓（4 個面的是長方形） */
export function ngon(n: number, w: number, d: number): Pt[] {
  if (n === 4) return [[w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2]];
  // 前面是一個面（不是角），逆時針
  return Array.from({ length: n }, (_, k) => {
    const a = Math.PI / 2 - Math.PI / n + (k * 2 * Math.PI) / n;
    return [(Math.cos(a) * w) / 2, (Math.sin(a) * d) / 2];
  });
}
const up = (r: Pt[], z: number): V3[] => r.map(([x, y]) => [x, y, z]);
const boxAt = (x: number, y: number, z: number, w: number, d: number, h: number): Array<[V3, number]> => {
  const r = ngon(4, w, d).map(([a, b]): Pt => [a + x, b + y]);
  return frustum(up(r, z), up(r, z + h));
};
/** 拱橋的橋面在 y 的高度（中間最高） */
export const bowZ = (d: number, h: number, y: number): number => h * (1 - ((2 * y) / d) ** 2);
export const BOW_SEGS = 16;

function localSolids(p: Piece): Array<Array<[V3, number]>> {
  const [w, d, h] = p.size;
  switch (p.s) {
    case 'box':
      return [boxAt(0, 0, 0, w, d, h)];
    case 'cyl': {
      const r = ngon(Math.min(p.sides, 16), w, d);
      return [frustum(up(r, 0), up(r.map(([x, y]) => [x * p.top, y * p.top]), h))];
    }
    case 'ball':
    case 'dome': {
      const r = ngon(8, w, d);
      const mid = p.s === 'ball' ? h * 0.5 : h * 0.1;
      return [frustum(up(r, mid), up(r.map(([x, y]) => [x * 0.5, y * 0.5]), h * 0.95))];
    }
    case 'gable':
      return [
        frustum(up(ngon(4, w, d), 0), [
          [w / 2, 0, h],
          [w / 2, 0, h],
          [-w / 2, 0, h],
          [-w / 2, 0, h],
        ]),
      ];
    case 'roof': {
      const r = ngon(p.sides, w, d);
      return [frustum(up(r, 0), up(r.map(([x, y]) => [x * p.top, y * p.top]), h))];
    }
    case 'arch': {
      const side = (w - p.open[0]) / 2;
      return [boxAt(-w / 2 + side / 2, 0, 0, side, d, h), boxAt(w / 2 - side / 2, 0, 0, side, d, h), boxAt(0, 0, p.open[1], p.open[0], d, h - p.open[1])];
    }
    case 'bow': {
      const out: Array<Array<[V3, number]>> = [];
      for (let k = 0; k < BOW_SEGS; k++) {
        const [y0, y1] = [(k / BOW_SEGS - 0.5) * d, ((k + 1) / BOW_SEGS - 0.5) * d];
        const [z0, z1] = [bowZ(d, h, y0), bowZ(d, h, y1)];
        const [x0, x1] = [-w / 2, w / 2];
        const planes = frustum(
          [[x1, y0, z0 - p.thick], [x1, y1, z1 - p.thick], [x0, y1, z1 - p.thick], [x0, y0, z0 - p.thick]],
          [[x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [x0, y0, z0]],
        ).slice(0, 4);
        // 上下兩面是斜的
        const l = Math.hypot(y1 - y0, z1 - z0);
        const n: V3 = [0, -(z1 - z0) / l, (y1 - y0) / l];
        const dt = n[1] * y0 + n[2] * z0;
        planes.push([n, dt], [[0, -n[1], -n[2]], -(dt - p.thick * n[2])]);
        out.push(planes);
      }
      return out;
    }
    case 'lathe': {
      const r = Math.max(...p.pts.map((q) => q[0]));
      const g = ngon(12, r * 2, r * 2);
      return [frustum(up(g, p.pts[0][1]), up(g, p.pts[p.pts.length - 1][1]))];
    }
    case 'tree':
    case 'pine': {
      const g = ngon(8, (0.12 + w * 0.025) * 2, (0.12 + w * 0.025) * 2);
      return [frustum(up(g, 0), up(g, h * 0.8))];
    }
    case 'bush': {
      const g = ngon(8, w * 0.7, d * 0.7);
      return [frustum(up(g, 0), up(g, h * 0.9))];
    }
    default:
      return [];
  }
}

/** 一個作品裡實心的地方：問某一點上下有哪些（作品的座標） */
export class BuildSolids {
  private readonly solids: Solid[] = [];
  private readonly cells = new Map<string, number[]>();
  constructor(pieces: Piece[]) {
    for (const p of pieces) {
      if (!p.solid) continue;
      const add = (s: Solid, lo: Pt, hi: Pt): void => {
        const id = this.solids.push(s) - 1;
        for (let i = Math.floor(lo[0]); i <= Math.floor(hi[0]); i++)
          for (let j = Math.floor(lo[1]); j <= Math.floor(hi[1]); j++) {
            const k = `${i},${j}`;
            const l = this.cells.get(k);
            if (l) l.push(id);
            else this.cells.set(k, [id]);
          }
      };
      const [lo, hi] = pieceBox(p);
      if (p.s === 'prism') {
        // 平台只看轉了幾度（斜的平台用 box）
        add({ ring: p.pts.map(([x, y]) => place(p, [x, y, 0]).slice(0, 2) as Pt), lo: p.at[2], hi: p.at[2] + p.size[2], piece: p }, [lo[0], lo[1]], [hi[0], hi[1]]);
        continue;
      }
      for (const local of localSolids(p))
        add(
          {
            piece: p,
            planes: local.map(([n, d]): [V3, number] => {
              const m = turnVec(p, n);
              return [m, d + m[0] * p.at[0] + m[1] * p.at[1] + m[2] * p.at[2]];
            }),
          },
          [lo[0], lo[1]],
          [hi[0], hi[1]],
        );
    }
  }
  at(x: number, y: number): Span[] {
    const out: Span[] = [];
    for (const id of this.cells.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) {
      const s = this.solids[id];
      if ('ring' in s) {
        if (inRing([x, y], s.ring)) out.push({ lo: s.lo, hi: s.hi, water: s.piece.mat === 'water', id, piece: s.piece });
        continue;
      }
      let [lo, hi] = [-1e3, 1e3];
      for (const [n, d] of s.planes) {
        const rest = d - n[0] * x - n[1] * y;
        if (Math.abs(n[2]) < 1e-6) {
          if (rest < 0) lo = Infinity;
        } else if (n[2] > 0) hi = Math.min(hi, rest / n[2]);
        else lo = Math.max(lo, rest / n[2]);
      }
      if (lo < hi) out.push({ lo, hi, water: s.piece.mat === 'water', id, piece: s.piece });
    }
    return out;
  }
}
/** 生物走到 [右, 前]（從牠的 at 算）行不行：不踩水、不穿過石頭和樹幹、不從台子上掉下去 */
export function freeFor(p: Piece, solids: BuildSolids): (x: number, y: number) => boolean {
  const seen = new Map<number, boolean>();
  const tall = p.size[2];
  return (x, y) => {
    const [i, j] = [Math.round(x / 0.2), Math.round(y / 0.2)];
    const key = (i + 5000) * 10000 + j + 5000;
    let ok = seen.get(key);
    if (ok === undefined) {
      const q = place(p, [i * 0.2, j * 0.2, 0]);
      const spans = solids.at(q[0], q[1]);
      const floor = floorSpan(spans, q[2]);
      ok = !floor?.water && (q[2] < 0.5 || (!!floor && floor.hi > q[2] - 0.5)) && !spans.some((s) => (s.water && s.hi > q[2] - 0.05) || (s.hi > q[2] + STEP_UP && s.lo < q[2] + tall));
      seen.set(key, ok);
    }
    return ok;
  };
}
/** 走路一步上得去多高（公尺，更高的要跳）；人多高（頭上的東西比這高就走得過去） */
export const STEP_UP = 0.3;
export const HEAD_M = 1.62;
/** 站在這一點、腳底現在在 feet 高：腳下是哪一個（最高、上得去的），沒有是 null */
export function floorSpan(spans: Span[], feet: number): Span | null {
  let best: Span | null = null;
  for (const s of spans) if (s.hi <= feet + STEP_UP && (!best || s.hi > best.hi)) best = s;
  return best;
}
/** 擋住人的（比一步高、底下又鑽不過去） */
export const blockers = (spans: Span[], feet: number): Span[] => spans.filter((s) => s.hi > feet + STEP_UP && s.lo < feet + HEAD_M);
/** 剛到這裡（瞬間移動、重新進來）站在多高：從地面 ground 往上找第一個站得住的 */
export function restLevel(spans: Span[], ground: number): number {
  let z = ground;
  for (let k = 0; k < 40; k++) {
    z = Math.max(z, floorSpan(spans, z)?.hi ?? z);
    const b = blockers(spans, z);
    if (!b.length) return z;
    z = Math.max(...b.map((s) => s.hi));
  }
  return z;
}
