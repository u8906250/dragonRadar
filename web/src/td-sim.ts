/**
 * 「守住果菜市場」的規則和模擬（2027-01-01）：網頁（td-game3d.ts）照它玩，伺服器（worker/src/rat.ts）拿玩家做了什麼重新算一遍，分數由伺服器算。
 * 所以這裡只能有：加減乘除、Math.sqrt、floor、min、max（每個瀏覽器算出來都一樣）、照種子的亂數；不能用 sin、pow、hypot、Date、Math.random。
 *
 * - 五波話術從巷子走到市場門口，走到就帶走一個菜攤；十個菜攤都沒了就結束
 * - 蔬果站在路邊的屋頂：蕃薯丟一個、洋蔥讓附近的走慢、辣椒炸一片；高麗菜擋在路上。打掉話術有菜籃，用菜籃請蔬果、升級
 * - 光守不會贏：每一波路上會出現一張事實卡片，派小法去拿回來，話術才不會一直來；小法旁邊有話術就停下來叫，要先清掉
 * - 一波和一波中間時間不動（想多久都可以）
 */
import { rng } from './rat-rules';

/** web/src/td-stages/market.json（gen-td-stage.py）：座標是離中間幾公尺 [往東, 往北, …] */
export interface TdStage {
  v: number;
  routes: number[][];
  /** 東、北、屋頂多高 */
  spots: number[][];
  walls: number[][];
  /** 小法從市場門口跑到卡片的路，照遠近排 */
  cards: number[][];
}

/** 一秒幾步 */
export const HZ = 20;
const DT = 1 / HZ;
export const WAVES = 5;
export const HEARTS = 10;
export const START_CASH = 150;
/** 一波打完多幾個菜籃 */
export const WAVE_CASH = 65;
/** 全部最多走幾步（15 分鐘）：放著不派小法不會玩不完 */
export const MAX_TICKS = 15 * 60 * HZ;
/** 收掉拿回幾成 */
export const SELL = 0.7;

export type Veg = 'potato' | 'onion' | 'chili' | 'cabbage';
export const VEG_CODE: Record<Veg, string> = { potato: 'p', onion: 'o', chili: 'c', cabbage: 'w' };
const CODE_VEG: Record<string, Veg> = { p: 'potato', o: 'onion', c: 'chili', w: 'cabbage' };
export interface VegLevel {
  cost: number;
  /** 多遠（公尺） */
  range: number;
  /** 一下多痛（洋蔥是每秒）；高麗菜是耐力 */
  hit: number;
  /** 幾秒丟一次 */
  every: number;
  /** 炸多大 */
  splash: number;
  /** 走慢成幾倍 */
  slow: number;
}
const lv = (cost: number, range: number, hit: number, every = 0, splash = 0, slow = 1): VegLevel => ({ cost, range, hit, every, splash, slow });
export const VEGS: Record<Veg, { name: string; note: string; lv: VegLevel[] }> = {
  potato: { name: '蕃薯', note: '丟得遠，氣球也打得到', lv: [lv(50, 46, 11, 0.8), lv(50, 51, 20, 0.72), lv(85, 57, 34, 0.62)] },
  onion: { name: '洋蔥', note: '附近的走慢', lv: [lv(60, 36, 3, 0, 0, 0.64), lv(50, 40, 6, 0, 0, 0.54), lv(75, 45, 11, 0, 0, 0.45)] },
  chili: { name: '辣椒', note: '炸一片，打不到氣球', lv: [lv(80, 42, 18, 1.9, 13), lv(75, 46, 33, 1.8, 15), lv(120, 50, 58, 1.65, 17)] },
  cabbage: { name: '高麗菜', note: '擋在路上', lv: [lv(40, 0, 240), lv(40, 0, 480), lv(65, 0, 950)] },
};

export type FoeKind = 'paper' | 'horn' | 'banner' | 'balloon' | 'boss';
export interface FoeDef {
  name: string;
  hp: number;
  /** 公尺／秒 */
  speed: number;
  /** 多厚：每一下少這麼多（至少還有三成） */
  armor: number;
  /** 每秒把高麗菜吵掉多少 */
  bite: number;
  cash: number;
  points: number;
  /** 走到門口帶走幾個菜攤 */
  leak: number;
}
export const FOES: Record<FoeKind, FoeDef> = {
  paper: { name: '假訊息紙團', hp: 20, speed: 13.5, armor: 0, bite: 5, cash: 4, points: 5, leak: 1 },
  horn: { name: '大聲公', hp: 44, speed: 9, armor: 0, bite: 9, cash: 6, points: 8, leak: 1 },
  banner: { name: '話術布條', hp: 130, speed: 6.6, armor: 7, bite: 16, cash: 12, points: 15, leak: 1 },
  balloon: { name: '話術氣球', hp: 38, speed: 9, armor: 0, bite: 0, cash: 7, points: 10, leak: 1 },
  boss: { name: '特大號大聲公', hp: 1100, speed: 4.6, armor: 9, bite: 60, cash: 60, points: 120, leak: 5 },
};
/** 每一波耐打幾倍 */
export const TOUGH = [1, 1.2, 1.7, 2.4, 3.3] as const;
/** 特大號大聲公幾秒喊一次、喊多遠、蔬果愣住幾秒 */
export const SHOUT = { every: 7, range: 34, stun: 2.2 };

/** 哪一波：從哪幾條路來、每種幾個、多久出來一個 */
interface WaveDef {
  routes: number[];
  foes: Array<[FoeKind, number]>;
  gap: number;
}
export const WAVE_DEFS: readonly WaveDef[] = [
  { routes: [0], foes: [['horn', 9], ['paper', 5]], gap: 1.9 },
  { routes: [1], foes: [['horn', 9], ['paper', 11]], gap: 1.6 },
  { routes: [0, 1], foes: [['horn', 11], ['paper', 10], ['balloon', 7]], gap: 1.35 },
  { routes: [0, 2], foes: [['horn', 10], ['paper', 10], ['balloon', 9], ['banner', 7]], gap: 1.25 },
  { routes: [0, 1, 2], foes: [['horn', 13], ['paper', 13], ['balloon', 11], ['banner', 9], ['boss', 1]], gap: 1.1 },
];
/** 卡片拿回來以前，打完了還是幾秒來一個（不算分、只有一個菜籃） */
const TRICKLE = 2.6;
const MOST_FOES = 60;

/** 小法：跑多快、旁邊多近有話術就停下來叫、撿起來要幾秒 */
export const DOG = { speed: 17, fear: 11, grab: 0.8 };
/** 一波開始後幾秒卡片出現；越快拿回來分數越多（幾秒內） */
export const CARD_AT = 5;
export const CARD_FAST = 60;

/** 分數：每個還在的菜攤、每波打完、每張卡片、早一秒拿回來、全部守住 */
export const TD_POINTS = { heart: 60, wave: 50, card: 50, fast: 2, clear: 300 } as const;

export interface Foe {
  id: number;
  kind: FoeKind;
  route: number;
  /** 走了多遠、現在在哪 */
  d: number;
  x: number;
  y: number;
  hp: number;
  max: number;
  /** 正在走慢 */
  slow: boolean;
  /** 被高麗菜擋住（哪一顆） */
  stop: number;
  /** 卡片還沒拿回來多跑出來的 */
  extra: boolean;
  /** 下一次喊（特大號） */
  shout: number;
  seg: number;
}
export interface Plot {
  veg: Veg | null;
  level: number;
  /** 幾步後可以再丟 */
  cool: number;
  stun: number;
  /** 高麗菜剩多少 */
  hp: number;
  /** 花了幾個菜籃；其中時間還沒動就反悔的可以全部拿回（在第幾步花的、花多少） */
  paid: number;
  fresh: [number, number];
}
export interface Shot {
  from: number;
  foe: number;
  x: number;
  y: number;
  left: number;
  total: number;
  hit: number;
  splash: number;
}
export type DogState = 'home' | 'go' | 'grab' | 'back';
export type TdPhase = 'build' | 'wave' | 'won' | 'lost';
export type TdEvent =
  | { type: 'built' | 'up' | 'sold'; spot: number }
  | { type: 'wave'; wave: number }
  | { type: 'shot'; spot: number; foe: number; veg: Veg }
  | { type: 'hit'; x: number; y: number; splash: number }
  | { type: 'down'; foe: Foe; cash: number }
  | { type: 'leak'; foe: Foe; hearts: number }
  | { type: 'broke'; spot: number }
  | { type: 'shout'; foe: Foe }
  | { type: 'card' }
  | { type: 'bark' }
  | { type: 'grab' }
  | { type: 'fact'; wave: number; fast: number }
  | { type: 'cleared'; wave: number }
  | { type: 'won' | 'lost' };

/** 一條路：點、到每個點多長 */
interface Line {
  x: number[];
  y: number[];
  at: number[];
  len: number;
}
const dist = (ax: number, ay: number, bx: number, by: number): number => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
function lineOf(f: readonly number[]): Line {
  const l: Line = { x: [], y: [], at: [], len: 0 };
  for (let i = 0; i < f.length; i += 2) {
    if (i) l.len += dist(f[i], f[i + 1], f[i - 2], f[i - 1]);
    l.x.push(f[i]);
    l.y.push(f[i + 1]);
    l.at.push(l.len);
  }
  return l;
}
/** 走了 d 公尺在哪（seg 是上次在第幾段，往前找） */
function along(l: Line, d: number, seg: number, out: { x: number; y: number }): number {
  let k = seg;
  while (k < l.at.length - 2 && d > l.at[k + 1]) k++;
  while (k > 0 && d < l.at[k]) k--;
  const t = Math.max(0, Math.min(1, (d - l.at[k]) / (l.at[k + 1] - l.at[k] || 1)));
  out.x = l.x[k] + (l.x[k + 1] - l.x[k]) * t;
  out.y = l.y[k] + (l.y[k + 1] - l.y[k]) * t;
  return k;
}
/** 點在這條路上的第幾公尺；離太遠是 -1 */
function onLine(l: Line, x: number, y: number): number {
  for (let k = 0; k < l.x.length - 1; k++) {
    const [dx, dy] = [l.x[k + 1] - l.x[k], l.y[k + 1] - l.y[k]];
    const t = Math.max(0, Math.min(1, ((x - l.x[k]) * dx + (y - l.y[k]) * dy) / (dx * dx + dy * dy)));
    if (dist(x, y, l.x[k] + dx * t, l.y[k] + dy * t) < 2) return l.at[k] + (l.at[k + 1] - l.at[k]) * t;
  }
  return -1;
}
/** 話術停在高麗菜前面幾公尺 */
const WALL_GAP = 4;

export class TdSim {
  tick = 0;
  /** 第幾波（0 起；還沒開始的是下一波） */
  wave = 0;
  phase: TdPhase = 'build';
  hearts = HEARTS;
  cash = START_CASH;
  score = 0;
  kills = 0;
  facts = 0;
  /** 屋頂的在前、路上的高麗菜在後 */
  plots: Plot[];
  foes: Foe[] = [];
  shots: Shot[] = [];
  dog: { state: DogState; d: number; x: number; y: number; seg: number; bark: boolean; left: number };
  /** 這一波的卡片：出現了嗎、拿回來了嗎 */
  card: { on: boolean; home: boolean; x: number; y: number; since: number } = { on: false, home: false, x: 0, y: 0, since: 0 };
  /** 做過的事（送給伺服器重算） */
  log: string[] = [];
  readonly roofs: number;
  private readonly lines: Line[];
  private readonly flies: Line[];
  private readonly ways: Line[];
  /** 每條路上每顆高麗菜在第幾公尺 */
  private readonly wallAt: number[][];
  private way: Line;
  private rand: () => number;
  private queue: Array<{ kind: FoeKind; route: number; at: number }> = [];
  private events: TdEvent[] = [];
  private nextId = 1;
  private waveTick = 0;
  private trickleAt = 0;
  private extras = 0;
  private spot = { x: 0, y: 0 };
  /** 每一波用哪一張卡片的位置 */
  private cardWays: number[];

  constructor(
    readonly stage: TdStage,
    seed: number,
  ) {
    this.rand = rng(seed);
    this.roofs = stage.spots.length;
    this.plots = [...stage.spots, ...stage.walls].map(() => ({ veg: null, level: 0, cool: 0, stun: 0, hp: 0, paid: 0, fresh: [0, 0] }));
    this.lines = stage.routes.map(lineOf);
    // 氣球：從路口直直飄到市場門口
    this.flies = stage.routes.map((r) => lineOf([r[0], r[1], r[r.length - 2], r[r.length - 1]]));
    this.ways = stage.cards.map(lineOf);
    this.wallAt = this.lines.map((l) => stage.walls.map(([x, y]) => onLine(l, x, y)));
    // 卡片一波比一波遠：每一波從旁邊兩張裡挑一張
    const n = stage.cards.length;
    this.cardWays = Array.from({ length: WAVES }, (_, w) => Math.min(n - 1, Math.floor((w * n) / WAVES) + Math.floor(this.rand() * 2)));
    this.way = this.ways[this.cardWays[0]];
    this.dog = { state: 'home', d: 0, x: this.way.x[0], y: this.way.y[0], seg: 0, bark: false, left: 0 };
  }

  take(): TdEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
  private note(e: TdEvent): void {
    if (this.events.length < 400) this.events.push(e);
  }

  // ---- 玩家做的事：可以才做，做了記下來

  isWall(spot: number): boolean {
    return spot >= this.roofs;
  }
  levelOf(p: Plot): VegLevel | null {
    return p.veg ? VEGS[p.veg].lv[p.level] : null;
  }
  /** 升級要幾個菜籃；滿級、空的是 null */
  upCost(spot: number): number | null {
    const p = this.plots[spot];
    return p?.veg && p.level < VEGS[p.veg].lv.length - 1 ? VEGS[p.veg].lv[p.level + 1].cost : null;
  }
  sellCash(spot: number): number {
    const p = this.plots[spot];
    if (!p?.veg) return 0;
    // 被吵掉一半的高麗菜拿回比較少
    const fresh = p.fresh[0] === this.tick ? p.fresh[1] : 0;
    return fresh + Math.floor((p.paid - fresh) * SELL * (p.veg === 'cabbage' ? p.hp / VEGS.cabbage.lv[p.level].hit : 1));
  }
  private get over(): boolean {
    return this.phase === 'won' || this.phase === 'lost';
  }
  private did(code: string): true {
    this.log.push(`${this.tick}${code}`);
    return true;
  }
  build(spot: number, veg: Veg): boolean {
    const p = this.plots[spot];
    if (this.over || !p || p.veg || (veg === 'cabbage') !== this.isWall(spot)) return false;
    const l = VEGS[veg].lv[0];
    if (this.cash < l.cost) return false;
    this.cash -= l.cost;
    Object.assign(p, { veg, level: 0, cool: 0, stun: 0, hp: veg === 'cabbage' ? l.hit : 0, paid: l.cost, fresh: [this.tick, l.cost] });
    this.note({ type: 'built', spot });
    return this.did(`b${spot}${VEG_CODE[veg]}`);
  }
  upgrade(spot: number): boolean {
    const cost = this.upCost(spot);
    if (this.over || cost === null || this.cash < cost) return false;
    const p = this.plots[spot];
    this.cash -= cost;
    p.paid += cost;
    p.fresh = [this.tick, cost + (p.fresh[0] === this.tick ? p.fresh[1] : 0)];
    p.level++;
    if (p.veg === 'cabbage') p.hp = VEGS.cabbage.lv[p.level].hit;
    this.note({ type: 'up', spot });
    return this.did(`u${spot}`);
  }
  sell(spot: number): boolean {
    const p = this.plots[spot];
    if (this.over || !p?.veg) return false;
    this.cash += this.sellCash(spot);
    Object.assign(p, { veg: null, level: 0, hp: 0, paid: 0 });
    this.note({ type: 'sold', spot });
    return this.did(`x${spot}`);
  }
  /** 開始下一波 */
  next(): boolean {
    if (this.phase !== 'build') return false;
    this.did('n');
    const def = WAVE_DEFS[this.wave];
    const all = def.foes.flatMap(([kind, n]) => Array.from({ length: kind === 'boss' ? 0 : n }, () => kind));
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    // 特大號最後才出來
    for (const [kind, n] of def.foes) if (kind === 'boss') for (let i = 0; i < n; i++) all.push(kind);
    let t = 1;
    this.queue = all.map((kind) => {
      const route = def.routes[Math.floor(this.rand() * def.routes.length)];
      const at = t;
      t += def.gap * (0.6 + this.rand() * 0.8);
      return { kind, route, at: Math.floor(at * HZ) };
    });
    this.phase = 'wave';
    this.waveTick = this.trickleAt = this.extras = 0;
    this.way = this.ways[this.cardWays[this.wave]];
    const n = this.way.x.length - 1;
    this.card = { on: false, home: false, x: this.way.x[n], y: this.way.y[n], since: 0 };
    this.dog = { state: 'home', d: 0, x: this.way.x[0], y: this.way.y[0], seg: 0, bark: false, left: 0 };
    this.note({ type: 'wave', wave: this.wave });
    return true;
  }
  /** 派小法去拿卡片 */
  fetch(): boolean {
    if (this.phase !== 'wave' || !this.card.on || this.dog.state !== 'home' || this.card.home) return false;
    this.dog.state = 'go';
    return this.did('d');
  }
  /** 照紀錄做一件事（伺服器重算用） */
  doCode(code: string): boolean {
    const spot = Number(code.slice(1).replace(/\D/g, ''));
    switch (code[0]) {
      case 'b':
        return this.build(spot, CODE_VEG[code[code.length - 1]]);
      case 'u':
        return this.upgrade(spot);
      case 'x':
        return this.sell(spot);
      case 'n':
        return this.next();
      case 'd':
        return this.fetch();
    }
    return false;
  }

  // ---- 走一步

  private spawn(kind: FoeKind, route: number, extra: boolean): void {
    const l = kind === 'balloon' ? this.flies[route] : this.lines[route];
    // 一直不派小法：多跑出來的越來越難打
    const max = FOES[kind].hp * TOUGH[this.wave] * (extra ? 1 + this.extras++ * 0.06 : 1);
    this.foes.push({ id: this.nextId++, kind, route, d: 0, x: l.x[0], y: l.y[0], hp: max, max, slow: false, stop: -1, extra, shout: Math.floor(SHOUT.every * HZ), seg: 0 });
  }
  private hurt(f: Foe, n: number): void {
    if (f.hp <= 0) return;
    f.hp -= n;
    if (f.hp > 0) return;
    const cash = f.extra ? 1 : FOES[f.kind].cash;
    this.cash += cash;
    if (!f.extra) {
      this.score += FOES[f.kind].points;
      this.kills++;
    }
    this.note({ type: 'down', foe: f, cash });
  }
  /** 厚的少一點 */
  private dent(f: Foe, n: number): number {
    return Math.max(n * 0.3, n - FOES[f.kind].armor);
  }
  step(): void {
    if (this.phase !== 'wave') return;
    this.tick++;
    this.waveTick++;
    const w = WAVE_DEFS[this.wave];
    // 出來
    while (this.queue.length > 0 && this.queue[0].at <= this.waveTick) {
      const q = this.queue.shift()!;
      this.spawn(q.kind, q.route, false);
    }
    if (this.queue.length === 0 && !this.card.home) {
      if (!this.trickleAt) this.trickleAt = this.waveTick + Math.floor(TRICKLE * HZ);
      if (this.waveTick >= this.trickleAt && this.foes.length < MOST_FOES) {
        this.trickleAt = this.waveTick + Math.floor(TRICKLE * HZ);
        this.spawn(this.rand() < 0.5 ? 'horn' : 'paper', w.routes[Math.floor(this.rand() * w.routes.length)], true);
      }
    }
    if (!this.card.on && this.waveTick >= CARD_AT * HZ) {
      this.card.on = true;
      this.card.since = this.waveTick;
      this.note({ type: 'card' });
    }
    this.moveFoes();
    this.shoot();
    this.land();
    this.foes = this.foes.filter((f) => f.hp > 0);
    this.moveDog();
    if (this.hearts <= 0 || this.tick >= MAX_TICKS) {
      this.phase = 'lost';
      this.note({ type: 'lost' });
      return;
    }
    if (this.queue.length === 0 && this.foes.length === 0 && this.card.home) {
      this.score += TD_POINTS.wave;
      this.cash += WAVE_CASH;
      this.shots = [];
      this.note({ type: 'cleared', wave: this.wave });
      this.wave++;
      if (this.wave === WAVES) {
        this.phase = 'won';
        this.score += TD_POINTS.clear + this.hearts * TD_POINTS.heart;
        this.note({ type: 'won' });
      } else this.phase = 'build';
    }
  }
  private moveFoes(): void {
    for (const f of this.foes) {
      const def = FOES[f.kind];
      const fly = f.kind === 'balloon';
      // 洋蔥：取最慢的
      let slow = 1;
      for (let i = 0; i < this.roofs; i++) {
        const p = this.plots[i];
        if (p.veg !== 'onion' || p.stun > 0) continue;
        const l = VEGS.onion.lv[p.level];
        const [dx, dy] = [f.x - this.stage.spots[i][0], f.y - this.stage.spots[i][1]];
        if (dx * dx + dy * dy > l.range * l.range) continue;
        slow = Math.min(slow, l.slow);
        // 嗆到的不管多厚
        this.hurt(f, l.hit * DT);
      }
      if (f.hp <= 0) continue;
      f.slow = slow < 1;
      // 特大號沒那麼容易走慢
      let go = def.speed * (f.kind === 'boss' ? (1 + slow) / 2 : slow) * DT;
      f.stop = -1;
      if (!fly)
        for (let k = 0; k < this.stage.walls.length; k++) {
          const p = this.plots[this.roofs + k];
          const at = this.wallAt[f.route][k];
          if (!p.veg || at < 0 || f.d >= at || f.d + go < at - WALL_GAP) continue;
          go = Math.max(0, at - WALL_GAP - f.d);
          f.stop = this.roofs + k;
          p.hp -= def.bite * DT;
          if (p.hp <= 0) {
            Object.assign(p, { veg: null, level: 0, hp: 0, paid: 0 });
            this.note({ type: 'broke', spot: this.roofs + k });
          }
          break;
        }
      f.d += go;
      const l = fly ? this.flies[f.route] : this.lines[f.route];
      f.seg = along(l, f.d, f.seg, this.spot);
      f.x = this.spot.x;
      f.y = this.spot.y;
      if (f.kind === 'boss' && --f.shout <= 0) {
        f.shout = Math.floor(SHOUT.every * HZ);
        for (let i = 0; i < this.roofs; i++) if (this.plots[i].veg && dist(f.x, f.y, this.stage.spots[i][0], this.stage.spots[i][1]) < SHOUT.range) this.plots[i].stun = Math.floor(SHOUT.stun * HZ);
        this.note({ type: 'shout', foe: f });
      }
      if (f.d >= l.len) {
        f.hp = 0;
        this.hearts = Math.max(0, this.hearts - def.leak);
        this.note({ type: 'leak', foe: f, hearts: this.hearts });
      }
    }
  }
  private shoot(): void {
    for (let i = 0; i < this.roofs; i++) {
      const p = this.plots[i];
      if (!p.veg) continue;
      if (p.stun > 0) {
        p.stun--;
        continue;
      }
      if (p.cool > 0) p.cool--;
      if (p.cool > 0 || p.veg === 'onion') continue;
      const l = VEGS[p.veg].lv[p.level];
      const [x, y] = this.stage.spots[i];
      // 打離市場最近的（剩最少路的）
      let best: Foe | null = null;
      let left = Infinity;
      for (const f of this.foes) {
        if (f.hp <= 0 || (f.kind === 'balloon' && p.veg === 'chili')) continue;
        const [dx, dy] = [f.x - x, f.y - y];
        if (dx * dx + dy * dy > l.range * l.range) continue;
        const rest = (f.kind === 'balloon' ? this.flies : this.lines)[f.route].len - f.d;
        if (rest < left) [best, left] = [f, rest];
      }
      if (!best) continue;
      p.cool = Math.floor(l.every * HZ);
      const fly = Math.max(3, Math.floor((dist(x, y, best.x, best.y) / (p.veg === 'chili' ? 70 : 110)) * HZ));
      this.shots.push({ from: i, foe: best.id, x: best.x, y: best.y, left: fly, total: fly, hit: l.hit, splash: l.splash });
      this.note({ type: 'shot', spot: i, foe: best.id, veg: p.veg });
    }
  }
  private land(): void {
    let keep = 0;
    for (const s of this.shots) {
      let to: Foe | null = null;
      for (const f of this.foes) if (f.id === s.foe && f.hp > 0) to = f;
      if (to) [s.x, s.y] = [to.x, to.y];
      if (--s.left > 0) {
        this.shots[keep++] = s;
        continue;
      }
      if (s.splash) {
        for (const f of this.foes) {
          if (f.kind === 'balloon') continue;
          const d = dist(f.x, f.y, s.x, s.y);
          // 旁邊的少一點
          if (d < s.splash) this.hurt(f, this.dent(f, s.hit * (d < s.splash / 2 ? 1 : 0.6)));
        }
      } else if (to) this.hurt(to, this.dent(to, s.hit));
      this.note({ type: 'hit', x: s.x, y: s.y, splash: s.splash });
    }
    this.shots.length = keep;
  }
  private moveDog(): void {
    const g = this.dog;
    if (g.state === 'home') return;
    if (g.state === 'grab') {
      if (--g.left > 0) return;
      g.state = 'back';
      this.note({ type: 'grab' });
    }
    let near = false;
    for (const f of this.foes) if (f.hp > 0 && f.kind !== 'balloon' && dist(f.x, f.y, g.x, g.y) < DOG.fear) near = true;
    if (near) {
      if (!g.bark) this.note({ type: 'bark' });
      g.bark = true;
      return;
    }
    g.bark = false;
    g.d += (g.state === 'go' ? 1 : -1) * DOG.speed * DT;
    if (g.state === 'go' && g.d >= this.way.len) {
      g.d = this.way.len;
      g.state = 'grab';
      g.left = Math.floor(DOG.grab * HZ);
    } else if (g.state === 'back' && g.d <= 0) {
      g.d = 0;
      g.state = 'home';
      this.card.home = true;
      this.facts++;
      const fast = Math.max(0, CARD_FAST - Math.floor((this.waveTick - this.card.since) / HZ)) * TD_POINTS.fast;
      this.score += TD_POINTS.card + fast;
      this.note({ type: 'fact', wave: this.wave, fast });
    }
    g.seg = along(this.way, g.d, g.seg, this.spot);
    g.x = this.spot.x;
    g.y = this.spot.y;
  }
  /** 小法跑的路（畫虛線用） */
  get path(): readonly { x: number; y: number }[] {
    return this.way.x.map((x, i) => ({ x, y: this.way.y[i] }));
  }
  /** 這一波已經出來、還沒出來的有幾個（不算多的） */
  get waiting(): number {
    return this.queue.length + this.foes.reduce((n, f) => n + (f.extra ? 0 : 1), 0);
  }
}

export interface TdResult {
  score: number;
  clear: boolean;
  /** 守住幾波、還剩幾個菜攤、拿回幾張卡片、打掉幾個 */
  waves: number;
  hearts: number;
  facts: number;
  kills: number;
  /** 遊戲裡的幾秒 */
  sec: number;
}
/** 最快可以開幾倍速（伺服器檢查時間用） */
export const FASTEST = 2;
const CODE = /^(\d{1,5})(b\d{1,2}[pocw]|[ux]\d{1,2}|[nd])$/;
/** 照紀錄重玩一遍、算分數；不合理的回傳原因（字串） */
export function judgeTd(stage: TdStage, seed: number, log: unknown): TdResult | string {
  if (typeof log !== 'string' || log.length > 12_000) return '紀錄的格式不對';
  const list = log.split(',').map((s) => CODE.exec(s));
  if (list.length > 1500 || list.some((m) => !m)) return '紀錄的格式不對';
  const s = new TdSim(stage, seed);
  for (const m of list) {
    const t = Number(m![1]);
    while (s.tick < t && s.phase === 'wave') s.step();
    s.take();
    if (s.tick !== t) return '時間順序不對';
    if (!s.doCode(m![2])) return '紀錄裡有做不到的事';
  }
  while (s.phase === 'wave') s.step();
  if (s.phase === 'build') return '還沒玩完';
  return { score: s.score, clear: s.phase === 'won', waves: s.wave, hearts: s.hearts, facts: s.facts, kills: s.kills, sec: Math.round((s.tick / HZ) * 10) / 10 };
}
