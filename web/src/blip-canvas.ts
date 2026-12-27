/**
 * 店家的圓點、小圖示、名稱整批畫在一張畫布上（2026-12-27 使用者說地圖流暢度要再加強，尤其台派雷達點很多的時候）。
 * 以前每一家店是一組 SVG 元素，縮放中瀏覽器每一格都要把幾百組重新排版、重畫；畫布只要貼幾百張小圖。
 * 每一種樣子（類型、顏色、營業中或休息中）先照原本的 SVG 樣式畫成一張小圖，大家共用；拖曳時整張畫布平移，不用重畫。
 * 顏色、粗細都是從真的 SVG 元素讀出來的（readLook），styles.css、主題改了這裡會跟著變。
 */

/** 光點裡的一個形狀（圓、線），座標照光點自己的單位 */
export interface DotShape {
  r: number;
  line: [number, number, number, number] | null;
  fill: string | null;
  fillOpacity: number;
  stroke: string | null;
  strokeOpacity: number;
  strokeWidth: number;
  dash: number[];
  opacity: number;
  glow: { color: string; blur: number } | null;
}

/** 名稱的字 */
export interface TextLook {
  font: (px: number) => string;
  size: number;
  fill: string;
  halo: string;
  haloWidth: number;
  opacity: number;
}

export interface DotLook {
  shapes: DotShape[];
  text: TextLook | null;
}

/** 要畫的一個光點：位置照 SVG 座標；look 是樣子的代號（一樣的共用小圖），big 是大小倍數 */
export interface DotItem {
  look: string;
  x: number;
  y: number;
  big: number;
  /** 小圖示（畫好的圖），沒有就只畫圓點 */
  glyph: HTMLCanvasElement | null;
  label: { text: string; dx: number; dy: number; anchor: 'start' | 'middle' | 'end' } | null;
}

/** 點得到的範圍：光點、名稱（SVG 座標）；id 是這一群的代表，ids 是整群 */
export interface DotHit {
  id: number;
  ids: number[];
  x: number;
  y: number;
  /** 看得到的圓有多大 */
  r: number;
  tip: string;
  box: { left: number; right: number; top: number; bottom: number } | null;
}

/** 畫布最多幾個像素：手機瀏覽器（iOS）一張超過 1600 多萬就畫不出來 */
export const CANVAS_MAX_PX = 14_000_000;
/** 縮放中一個 CSS 像素最多畫幾點：手機螢幕是 3，移動中看不出差別，要貼的點少一半；停下來才畫到最清楚 */
const MOVING_RATIO = 2;
/** 名稱的小圖最少留幾張（多的把最久沒用的丟掉） */
const TEXT_KEEP = 240;
/** 一格最多花多久做新的名稱（毫秒）：拉近到開始寫名稱時一次冒出幾十個，全擠在同一格會頓一下，剩下的下一格接著做 */
const TEXT_MS = 5;

/** 畫布一個 CSS 像素畫幾點：照螢幕，最多 3，太大張就降一點 */
export function canvasRatio(w: number, h: number, dpr: number): number {
  const want = Math.min(3, Math.max(1, dpr || 1));
  return Math.min(want, Math.sqrt(CANVAS_MAX_PX / Math.max(1, w * h)));
}

/** 現成的小圖能不能用：縮放中差一點沒關係（放大縮小貼上去），停下來要剛好的大小才清楚 */
export function spriteFits(have: number, want: number, moving: boolean): boolean {
  const k = want / have;
  return moving ? k > 0.6 && k < 1.5 : Math.abs(k - 1) < 0.005;
}

/**
 * 點在哪一家：先看有沒有直接點在圓上（最近的），再看名稱，最後是附近 reach 內最近的（手指比圖示大）。
 * 以前是疊在最上面的那一家，兩家靠得近時會點到旁邊的
 */
export function pickDot(hits: readonly DotHit[], p: { x: number; y: number }, reach: number): DotHit | null {
  let best: DotHit | null = null;
  let bestD = Infinity;
  for (const h of hits) {
    const d = Math.hypot(h.x - p.x, h.y - p.y);
    if (d < bestD) [best, bestD] = [h, d];
  }
  if (best && bestD <= best.r) return best;
  const named = hits.find((h) => h.box && p.x >= h.box.left && p.x <= h.box.right && p.y >= h.box.top && p.y <= h.box.bottom);
  if (named) return named;
  return best && bestD <= reach ? best : null;
}

const num = (v: string, or = 0): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : or;
};
const paint = (v: string): string | null => (!v || v === 'none' || v === 'transparent' || v === 'rgba(0, 0, 0, 0)' ? null : v);

/** drop-shadow(rgb(…) 0px 0px 6px) → 顏色、模糊多少；其他濾鏡不管 */
export function readGlow(filter: string): DotShape['glow'] {
  const m = /drop-shadow\((rgba?\([^)]*\)|#[0-9a-f]+)\s+[-\d.]+px\s+[-\d.]+px\s+([\d.]+)px\)/i.exec(filter);
  return m ? { color: m[1], blur: Number(m[2]) } : null;
}

/** 從畫面上真的 SVG 光點（一個 <g>，要接在文件上）讀出樣子 */
export function readLook(node: SVGGElement): DotLook {
  const shapes: DotShape[] = [];
  for (const e of node.querySelectorAll<SVGElement>('circle, line')) {
    if (e.classList.contains('hit')) continue;
    const s = getComputedStyle(e);
    if (s.display === 'none') continue;
    const at = (k: string): number => num(e.getAttribute(k) ?? '');
    shapes.push({
      r: at('r'),
      line: e.tagName === 'line' ? [at('x1'), at('y1'), at('x2'), at('y2')] : null,
      fill: e.tagName === 'line' ? null : paint(s.fill),
      fillOpacity: num(s.fillOpacity, 1),
      stroke: paint(s.stroke),
      strokeOpacity: num(s.strokeOpacity, 1),
      strokeWidth: num(s.strokeWidth, 1),
      dash: s.strokeDasharray && s.strokeDasharray !== 'none' ? s.strokeDasharray.split(/[\s,]+/).map((v) => num(v)) : [],
      opacity: num(s.opacity, 1),
      glow: readGlow(s.filter),
    });
  }
  const t = node.querySelector<SVGElement>('text.label');
  if (!t) return { shapes, text: null };
  const s = getComputedStyle(t);
  // 現在就讀出來：元素拿掉之後 getComputedStyle 會變成空的
  const [weight, family] = [s.fontWeight, s.fontFamily];
  return {
    shapes,
    text: { font: (px) => `${weight} ${px}px ${family}`, size: num(s.fontSize, 12), fill: s.fill, halo: s.stroke, haloWidth: num(s.strokeWidth, 3), opacity: num(s.opacity, 1) },
  };
}

interface PaintView {
  unit: number;
  margin: number;
  bs: number;
  mid: number;
  moving: boolean;
}

interface Sprite {
  c: HTMLCanvasElement;
  /** 畫的時候一個單位幾點 */
  s: number;
  /** 光點的中心（名稱是文字的起點）在小圖的哪裡 */
  ax: number;
  ay: number;
  /** 名稱多寬（點） */
  w: number;
}

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext('2d')!];
};

export class BlipCanvas {
  readonly el: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly looks = new Map<string, DotLook>();
  private readonly dots = new Map<string, Sprite>();
  private readonly texts = new Map<string, Sprite>();
  /** 畫布現在的大小（CSS 像素、每像素幾點、畫面外多畫多少） */
  private size = { w: 0, h: 0, k: 1, margin: 0 };
  /** 還有名稱沒做完：下一格接著做 */
  private more = 0;
  hits: DotHit[] = [];

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'radar-layer radar-blips';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.hidden = true;
    this.ctx = this.el.getContext('2d')!;
  }

  get on(): boolean {
    return !this.el.hidden;
  }

  /** 主題換了、字型載好了：小圖全部重做 */
  reset(): void {
    this.looks.clear();
    this.dots.clear();
    this.texts.clear();
  }

  /** 不用畫布的時候（換到別的雷達、太空、一般雷達）：收起來，記憶體還回去 */
  off(): void {
    if (!this.on) return;
    cancelAnimationFrame(this.more);
    this.more = 0;
    this.el.hidden = true;
    this.el.width = this.el.height = 0;
    this.size = { w: 0, h: 0, k: 1, margin: 0 };
    this.hits = [];
  }

  /** 整張平移（CSS 像素）：對齊螢幕的點，字才不會糊 */
  slide(dx: number, dy: number): void {
    const { k } = this.size;
    const at = (v: number): string => (Math.round(v * k) / k).toFixed(3);
    this.el.style.transform = dx === 0 && dy === 0 ? '' : `translate3d(${at(dx)}px, ${at(dy)}px, 0)`;
  }

  /**
   * 畫一次。box 是雷達那一塊多大（CSS 像素）、unit 是一個 SVG 單位幾像素、margin 是畫面外多畫一圈多寬（拖曳時滑進來用）；
   * bs 是光點的一個單位等於幾個 SVG 單位；mid 是 SVG 座標的正中間；moving 是縮放中（小圖先沿用差不多大的）
   */
  paint(box: { w: number; h: number }, view: PaintView, items: readonly DotItem[], lookOf: (it: DotItem) => DotLook): void {
    const margin = Math.ceil(view.margin);
    const [w, h] = [Math.ceil(box.w) + 2 * margin, Math.ceil(box.h) + 2 * margin];
    const full = canvasRatio(w, h, window.devicePixelRatio);
    const k = view.moving ? Math.min(full, MOVING_RATIO) : full;
    const [cw, ch] = [Math.round(w * k), Math.round(h * k)];
    if (this.el.width !== cw || this.el.height !== ch) {
      this.el.width = cw;
      this.el.height = ch;
    }
    if (this.size.w !== w || this.size.h !== h || this.size.margin !== margin || !this.on) Object.assign(this.el.style, { width: `${w}px`, height: `${h}px`, left: `${-margin}px`, top: `${-margin}px` });
    this.size = { w, h, k, margin };
    this.el.hidden = false;
    this.slide(0, 0);
    this.render({ w: box.w, h: box.h }, view, margin, full, items, lookOf);
  }

  private render(box: { w: number; h: number }, view: PaintView, margin: number, full: number, items: readonly DotItem[], lookOf: (it: DotItem) => DotLook): void {
    cancelAnimationFrame(this.more);
    this.more = 0;
    const ctx = this.ctx;
    const { k } = this.size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.el.width, this.el.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = view.moving ? 'low' : 'high';
    // SVG 座標 → 畫布的點
    const px = (x: number): number => ((x - view.mid) * view.unit + box.w / 2 + margin) * k;
    const py = (y: number): number => ((y - view.mid) * view.unit + box.h / 2 + margin) * k;
    // 光點的一個單位幾點；小圖一律照停下來的清楚程度做，停下來不用重做
    const s = view.bs * view.unit * k;
    const make = view.bs * view.unit * full;
    // 停下來對齊整點（清楚），縮放中照實際位置（滑順）
    const snap = view.moving ? (v: number): number => v : Math.round;
    for (const it of items) {
      const sp = this.dot(it, make * it.big, view.moving, lookOf);
      const f = (s * it.big) / sp.s;
      ctx.drawImage(sp.c, snap(px(it.x) - sp.ax * f), snap(py(it.y) - sp.ay * f), sp.c.width * f, sp.c.height * f);
    }
    let named = 0;
    let spent = 0;
    let late = false;
    for (const it of items) {
      if (!it.label) continue;
      const look = this.lookFor(it, lookOf).text;
      if (!look) continue;
      named++;
      let sp = this.haveText(it.label.text, look, make, view.moving);
      if (!sp) {
        if (spent > TEXT_MS) {
          late = true;
          continue;
        }
        const t = performance.now();
        sp = this.text(it.label.text, look, make);
        spent += performance.now() - t;
      }
      const f = s / sp.s;
      const x = px(it.x) + it.label.dx * s - (it.label.anchor === 'middle' ? (sp.w * f) / 2 : it.label.anchor === 'end' ? sp.w * f : 0);
      ctx.globalAlpha = look.opacity;
      ctx.drawImage(sp.c, snap(x - sp.ax * f), snap(py(it.y) + it.label.dy * s - sp.ay * f), sp.c.width * f, sp.c.height * f);
    }
    ctx.globalAlpha = 1;
    const keep = Math.max(TEXT_KEEP, named * 2);
    for (const key of this.texts.keys()) {
      if (this.texts.size <= keep) break;
      this.texts.delete(key);
    }
    if (late) this.more = requestAnimationFrame(() => this.render(box, view, margin, full, items, lookOf));
  }

  private lookFor(it: DotItem, lookOf: (it: DotItem) => DotLook): DotLook {
    let l = this.looks.get(it.look);
    if (!l) this.looks.set(it.look, (l = lookOf(it)));
    return l;
  }

  /** 一種樣子的光點小圖：底圈、圓點、小圖示 */
  private dot(it: DotItem, s: number, moving: boolean, lookOf: (it: DotItem) => DotLook): Sprite {
    const key = it.glyph ? `${it.look}+` : it.look;
    const have = this.dots.get(key);
    if (have && spriteFits(have.s, s, moving)) return have;
    const { shapes } = this.lookFor(it, lookOf);
    // 最外面到哪：圓加線的一半，發光的再多留模糊散開的地方
    const reach = Math.max(1, ...shapes.map((q) => (q.line ? Math.max(...q.line.map(Math.abs)) : q.r) + (q.stroke ? q.strokeWidth / 2 : 0) + (q.glow ? q.glow.blur * 3 : 0)));
    const half = Math.ceil(reach * s) + 1;
    const [c, ctx] = canvasOf(half * 2, half * 2);
    ctx.setTransform(s, 0, 0, s, half, half);
    for (const q of shapes) {
      // 半透明的（休息中）：填色和框疊在一起的地方不能深一塊，先畫在另一張再整張淡下來
      if (q.opacity < 1 && q.fill && q.stroke && q.strokeWidth > 0) {
        const [c2, ctx2] = canvasOf(half * 2, half * 2);
        ctx2.setTransform(s, 0, 0, s, half, half);
        drawShape(ctx2, q, 1, s);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = q.opacity;
        ctx.drawImage(c2, 0, 0);
        ctx.restore();
      } else drawShape(ctx, q, q.opacity, s);
    }
    if (it.glyph) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(it.glyph, -10, -10, 20, 20);
    }
    const sp: Sprite = { c, s, ax: half, ay: half, w: 0 };
    this.dots.set(key, sp);
    return sp;
  }

  /** 現成的名稱小圖（大小差太多的不算） */
  private haveText(text: string, look: TextLook, s: number, moving: boolean): Sprite | null {
    const key = `${look.fill}|${text}`;
    const have = this.texts.get(key);
    if (!have || !spriteFits(have.s, s, moving)) return null;
    // 剛用過的排到最後，丟的時候從最久沒用的丟
    this.texts.delete(key);
    this.texts.set(key, have);
    return have;
  }

  /** 做一個名稱的小圖：外框色的邊、字 */
  private text(text: string, look: TextLook, s: number): Sprite {
    const font = look.font(look.size * s);
    const m = measure(font, text);
    const pad = Math.ceil((look.haloWidth / 2) * s) + 1;
    const up = Math.ceil(look.size * s * 1.05);
    const [c, ctx] = canvasOf(m + pad * 2, up + look.size * s * 0.4 + pad * 2);
    ctx.font = font;
    ctx.lineJoin = 'round';
    ctx.lineWidth = look.haloWidth * s;
    ctx.strokeStyle = look.halo;
    ctx.strokeText(text, pad, pad + up);
    ctx.fillStyle = look.fill;
    ctx.fillText(text, pad, pad + up);
    const sp: Sprite = { c, s, ax: pad, ay: pad + up, w: m };
    this.texts.set(`${look.fill}|${text}`, sp);
    return sp;
  }
}

function drawShape(ctx: CanvasRenderingContext2D, q: DotShape, alpha: number, s: number): void {
  ctx.save();
  ctx.beginPath();
  if (q.line) {
    ctx.moveTo(q.line[0], q.line[1]);
    ctx.lineTo(q.line[2], q.line[3]);
    ctx.lineCap = 'round';
  } else ctx.arc(0, 0, q.r, 0, Math.PI * 2);
  if (q.glow) {
    // 畫布的模糊不跟著縮放、是 CSS 濾鏡的兩倍才一樣
    ctx.shadowColor = q.glow.color;
    ctx.shadowBlur = q.glow.blur * 2 * s;
  }
  if (q.fill) {
    ctx.globalAlpha = alpha * q.fillOpacity;
    ctx.fillStyle = q.fill;
    ctx.fill();
  }
  if (q.fill) ctx.shadowColor = 'transparent';
  if (q.stroke && q.strokeWidth > 0) {
    ctx.globalAlpha = alpha * q.strokeOpacity;
    ctx.strokeStyle = q.stroke;
    ctx.lineWidth = q.strokeWidth;
    ctx.setLineDash(q.dash);
    ctx.stroke();
  }
  ctx.restore();
}

let ruler: CanvasRenderingContext2D | null = null;
function measure(font: string, text: string): number {
  ruler ??= canvasOf(1, 1)[1];
  ruler.font = font;
  return ruler.measureText(text).width;
}
