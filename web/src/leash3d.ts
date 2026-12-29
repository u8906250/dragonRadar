/**
 * 小法的牽繩（2026-12-29 使用者說「牽繩樣式請參考 …/explore-harness-yellow 顏色改成綠色」「…/explore-leash-yellow 繩子」）：
 * - 胸背帶：綠色的人字紋織帶（兩條肩帶繞過脖子兩邊、胸前一條橫的、中間往下穿過前腳接到前腳後面那一圈，胸前墊深灰色網布），
 *   背上一塊六角形的咖啡色皮革、白色車線，後面一個銀色的圓環，織帶上同色的調節扣、側邊的插扣；
 * - 繩子：同一種織帶，中間一個調節扣，扣環是銀色的，手把是咖啡色皮革；照繩子的長度自然垂下來，太長的部分躺在地上。
 * 照牌子的樣式，但不放牌子的名字、標誌。
 *
 * 胸背帶的座標是狗自己的（u 往前、v 往左、w 往上，公尺，站好的時候），整件跟著胸口（dog.ts 的 chest）動；繩子是 3D 的座標（x 東、y 上、z 南）
 */
import * as THREE from 'three';
import { dogHairRoots, dogParts, STILL, type DogLook } from './dog';

/** 繩子多長（公尺；照片那條 110～190 公分，調到最長） */
export const ROPE_M = 1.9;
const GREEN = '#35b36a';
const GREEN_DARK = '#279457';
const LEATHER = '#9a5a3c';
/** 繩子分幾段、多寬多厚 */
const RINGS = 40;
const ROPE_W = 0.016;
const ROPE_T = 0.0035;
/** 頭（連耳朵、毛）多大：繩子離頭中間至少這麼遠 */
const HEAD_M = 0.122;
/** 躺在地上的繩子墊多高（步道的路面比地面高 3.5 公分） */
const LIE_M = 0.042;
/** 手把多長 */
const LOOP_M = 0.13;

type V = [number, number, number];
interface Ring {
  p: THREE.Vector3;
  /** 往外（織帶的正面）、往旁邊 */
  n: THREE.Vector3;
  s: THREE.Vector3;
}

const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [w, h];
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};
/** 人字紋的織帶：一張圖是織帶的寬 × 一樣長 */
const webbing = (): THREE.CanvasTexture =>
  canvasTex(64, 64, (g) => {
    g.fillStyle = GREEN;
    g.fillRect(0, 0, 64, 64);
    g.lineWidth = 2.6;
    for (let y = -64; y < 128; y += 8) {
      g.strokeStyle = 'rgba(14, 92, 52, 0.5)';
      g.beginPath();
      g.moveTo(3, y + 29);
      g.lineTo(32, y);
      g.lineTo(61, y + 29);
      g.stroke();
      g.strokeStyle = 'rgba(190, 246, 208, 0.38)';
      g.beginPath();
      g.moveTo(3, y + 32.5);
      g.lineTo(32, y + 3.5);
      g.lineTo(61, y + 32.5);
      g.stroke();
    }
    g.fillStyle = 'rgba(14, 92, 52, 0.45)';
    g.fillRect(0, 0, 3, 64);
    g.fillRect(61, 0, 3, 64);
  });
/** 皮革手把：兩邊各一道白色車線 */
const leatherStrip = (): THREE.CanvasTexture =>
  canvasTex(64, 64, (g) => {
    g.fillStyle = LEATHER;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(40, 18, 10, 0.4)';
    g.fillRect(0, 0, 5, 64);
    g.fillRect(59, 0, 5, 64);
    g.fillStyle = '#efe3cf';
    for (const x of [18, 43]) for (let y = 4; y < 64; y += 21) g.fillRect(x, y, 3, 13);
  });
/** 背上的六角形皮革（長 × 寬）：邊邊一圈白色車線 */
const leatherPatch = (): THREE.CanvasTexture =>
  canvasTex(192, 128, (g) => {
    g.fillStyle = LEATHER;
    g.fillRect(0, 0, 192, 128);
    const k = g.createLinearGradient(0, 0, 0, 128);
    k.addColorStop(0, 'rgba(40, 18, 10, 0.32)');
    k.addColorStop(0.5, 'rgba(255, 214, 170, 0.1)');
    k.addColorStop(1, 'rgba(40, 18, 10, 0.32)');
    g.fillStyle = k;
    g.fillRect(0, 0, 192, 128);
    g.strokeStyle = '#efe3cf';
    g.lineWidth = 4;
    g.setLineDash([11, 7]);
    g.beginPath();
    HEX.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](96 + x * 96 * 0.82, 64 + y * 64 * 0.78));
    g.closePath();
    g.stroke();
  });
/** 六角形（長的那個方向尖尖的）：前後、左右各 -1～1 */
const HEX: Array<[number, number]> = [[1, 0], [0.56, 1], [-0.56, 1], [-1, 0], [-0.56, -1], [0.56, -1]];

/** 一條有厚度的帶子：每個環四個面（正面、背面、兩邊），面各自一組點（邊邊才利） */
class Strip {
  geo = new THREE.BufferGeometry();
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private uv: THREE.BufferAttribute;
  constructor(private n: number, private w: number, private t: number, private tile: number) {
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 8 * 3), 3);
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 8 * 3), 3);
    this.uv = new THREE.BufferAttribute(new Float32Array(n * 8 * 2), 2);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++)
      for (let f = 0; f < 4; f++) {
        const [a, b, c, d] = [i * 8 + f * 2, i * 8 + f * 2 + 1, (i + 1) * 8 + f * 2, (i + 1) * 8 + f * 2 + 1];
        idx.push(a, b, c, b, d, c);
      }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('normal', this.nor);
    this.geo.setAttribute('uv', this.uv);
  }
  /** wide：畫幾倍寬（拉遠的時候繩子不要細到看不見） */
  set(rings: Ring[], wide = 1): this {
    const w = this.w * wide;
    let along = 0;
    const q = new THREE.Vector3();
    rings.forEach((r, i) => {
      if (i) along += r.p.distanceTo(rings[i - 1].p);
      const v = along / this.tile;
      // 四個面：正面、右邊、背面、左邊；每個面兩個點
      const c = (s: number, o: number): THREE.Vector3 => q.copy(r.p).addScaledVector(r.s, (s * w) / 2).addScaledVector(r.n, o * this.t);
      const faces: Array<[number, number, number, number, THREE.Vector3, number]> = [[-1, 1, 1, 1, r.n, 1], [1, 1, 1, 0, r.s, 1], [1, 0, -1, 0, r.n, -1], [-1, 0, -1, 1, r.s, -1]];
      faces.forEach(([s0, o0, s1, o1, m, g], f) => {
        const k = i * 8 + f * 2;
        c(s0, o0);
        this.pos.setXYZ(k, q.x, q.y, q.z);
        c(s1, o1);
        this.pos.setXYZ(k + 1, q.x, q.y, q.z);
        this.nor.setXYZ(k, m.x * g, m.y * g, m.z * g);
        this.nor.setXYZ(k + 1, m.x * g, m.y * g, m.z * g);
        const flat = f % 2 === 0;
        this.uv.setXY(k, flat ? 0 : 0.02, v);
        this.uv.setXY(k + 1, flat ? 1 : 0.02, v);
      });
    });
    this.pos.needsUpdate = this.nor.needsUpdate = this.uv.needsUpdate = true;
    return this;
  }
}

const vec = (p: V): THREE.Vector3 => new THREE.Vector3(...p);

export class DogLeash {
  /** 胸背帶（放在 dogRoot 裡） */
  readonly harness = new THREE.Group();
  /** 繩子、手把（放在場景裡） */
  readonly rope = new THREE.Group();
  /** 銀色圓環在胸背帶上的位置 */
  private ring = new THREE.Vector3();
  private chest = new THREE.Vector3();
  private body: Array<{ key: string; c: V; r: V }>;
  /** 織帶經過哪裡（壓著的毛不畫）：位置、往外的方向、一半寬 */
  private laid: Array<{ p: THREE.Vector3; n: THREE.Vector3; w: number }> = [];
  private hide = new Map<string, Set<number>>();
  /** 頭在哪（狗自己的座標；繩子從頭旁邊過去，不穿過去） */
  private head = new THREE.Vector3();
  /** 自己亮一點（陰影裡、晚上的綠色才不會黑掉，小法的毛也不受光影影響） */
  private glow: THREE.MeshLambertMaterial[] = [];
  private strip: Strip;
  private loop: THREE.Mesh;
  private slide: THREE.Mesh;
  private hook: THREE.Group;
  private rings: Ring[] = Array.from({ length: RINGS }, () => ({ p: new THREE.Vector3(), n: new THREE.Vector3(), s: new THREE.Vector3() }));

  constructor(look: DogLook) {
    const at = dogParts(look, STILL);
    this.body = ['body', 'rump', 'chest', 'neck'].map((key) => {
      const p = at.find((x) => x.key === key)!;
      return { key, c: p.c as V, r: p.a.map((a) => Math.hypot(...a)) as V };
    });
    this.chest.set(...this.body[2].c);
    this.harness.matrixAutoUpdate = false;
    const lit = (o: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial => {
      const m = new THREE.MeshLambertMaterial({ ...o, ...(o.map ? { emissive: 0xffffff, emissiveMap: o.map } : { emissive: o.color }) });
      this.glow.push(m);
      return m;
    };
    const web = lit({ map: webbing() });
    const plastic = lit({ color: GREEN_DARK });
    const silver = new THREE.MeshLambertMaterial({ color: 0xc9ccd1, emissive: 0x26282c });
    const mesh = new THREE.MeshLambertMaterial({ color: 0x3c4046 });
    const put = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D = this.harness): THREE.Mesh => {
      const x = new THREE.Mesh(g, m);
      to.add(x);
      return x;
    };
    const W = 0.019;
    /** 一條貼著身體的帶子：經過哪些點、多寬、墊多高 */
    const strap = (pts: V[], w: number, up: number, m: THREE.Material, closed = false, thick = 0.0032): Ring[] => {
      const n = Math.max(12, Math.round(pts.length * 9));
      const curve = new THREE.CatmullRomCurve3(pts.map(vec), closed, 'centripetal');
      const rings = this.lay(Array.from({ length: n + 1 }, (_, i) => curve.getPoint(i / n)), up);
      put(new Strip(rings.length, w, thick, w).set(rings).geo, m);
      for (const r of rings) this.laid.push({ p: r.p.clone(), n: r.n.clone(), w: w / 2 });
      return rings;
    };
    const UP = 0.0105;
    // 前腳後面那一圈
    const girth = strap(Array.from({ length: 12 }, (_, i): V => [0.028 - 0.006 * Math.cos((i / 12) * 2 * Math.PI), 0.1 * Math.sin((i / 12) * 2 * Math.PI), 0.215 + 0.1 * Math.cos((i / 12) * 2 * Math.PI)]), W, UP, web, true);
    // 兩條肩帶：從背上的皮革往前、繞過脖子兩邊到胸前
    const front: V = [0.17, 0, 0.17];
    const shoulders = [1, -1].map((s) => strap([[0.055, 0.012 * s, 0.31], [0.085, 0.045 * s, 0.31], [0.112, 0.082 * s, 0.268], [0.138, 0.08 * s, 0.215], [0.162, 0.045 * s, 0.185], [0.17, 0.006 * s, 0.17]], W, UP + 0.001, web));
    // 胸前往下、穿過兩隻前腳中間，接到前腳後面那一圈（底下墊深灰色的網布，寬一點）
    const down: V[] = [front, [0.155, 0, 0.135], [0.115, 0, 0.112], [0.07, 0, 0.115], [0.034, 0, 0.12]];
    strap(down, 0.034, UP - 0.001, mesh, false, 0.0025);
    strap(down, 0.02, UP + 0.0012, web);
    // 胸前橫的那一條
    strap([[0.03, 0.1, 0.2], [0.085, 0.1, 0.19], [0.14, 0.078, 0.18], [0.17, 0.03, 0.172], front, [0.17, -0.03, 0.172], [0.14, -0.078, 0.18], [0.085, -0.1, 0.19], [0.03, -0.1, 0.2]], W, UP, web);
    // 調節扣（肩帶上）、插扣（左邊側面）、小白標
    const box = (r: Ring, w: number, long: number, thick: number, m: THREE.Material): void => {
      const b = put(new THREE.BoxGeometry(w, thick, long), m);
      const t = new THREE.Vector3().crossVectors(r.s, r.n);
      b.matrixAutoUpdate = false;
      b.matrix.makeBasis(r.s, r.n, t).setPosition(r.p.clone().addScaledVector(r.n, thick / 2 + 0.0015));
    };
    for (const s of shoulders) box(s[Math.round(s.length * 0.36)], 0.024, 0.013, 0.005, plastic);
    const [quarter, back] = [girth[Math.round(girth.length * 0.24)], girth[Math.round(girth.length * 0.74)]];
    box(quarter, 0.022, 0.03, 0.007, plastic);
    box(back, 0.024, 0.013, 0.005, plastic);
    box(shoulders[0][Math.round(shoulders[0].length * 0.56)], 0.0125, 0.02, 0.0032, new THREE.MeshLambertMaterial({ color: 0xf4f1ea }));
    // 背上的皮革：六角形，順著背彎
    this.patch(put, lit({ map: leatherPatch(), side: THREE.DoubleSide }));
    // 銀色圓環：皮革後面
    const end = this.lay([vec([0.0, 0, 0.3]), vec([-0.008, 0, 0.3])], UP + 0.003);
    this.ring.copy(end[1].p).addScaledVector(end[1].n, 0.008);
    const d = put(new THREE.TorusGeometry(0.0115, 0.0017, 8, 22), silver);
    d.position.copy(this.ring);
    // 環立著、稍微往後倒（繩子從後上方拉）
    d.rotation.set(0, Math.PI / 2 - 0.5, 0);

    // 繩子、調節扣、扣環、手把
    this.strip = new Strip(RINGS, ROPE_W, ROPE_T, ROPE_W);
    const rope = put(this.strip.geo, web, this.rope);
    rope.frustumCulled = false;
    this.slide = put(new THREE.BoxGeometry(0.023, 0.007, 0.03), plastic, this.rope);
    this.hook = new THREE.Group();
    const snap = put(new THREE.CapsuleGeometry(0.0042, 0.018, 4, 10), silver, this.hook);
    snap.position.y = 0.024;
    const eye = put(new THREE.TorusGeometry(0.0068, 0.0016, 8, 18), silver, this.hook);
    eye.position.y = 0.007;
    this.rope.add(this.hook);
    const n = 40;
    const loop: Ring[] = Array.from({ length: n + 1 }, (_, i) => {
      // 水滴形的一圈：下面收在一起，上面圓圓的
      const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      const y = LOOP_M * (0.5 + 0.5 * Math.sin(a));
      const x = 0.034 * Math.cos(a) * Math.min(1, 0.25 + y / (LOOP_M * 0.45));
      return { p: new THREE.Vector3(x, y, 0), n: new THREE.Vector3(), s: new THREE.Vector3(0, 0, 1) };
    });
    loop.forEach((r, i) => {
      const t = loop[(i + 1) % n].p.clone().sub(loop[(i - 1 + n) % n].p).normalize();
      r.n.crossVectors(t, r.s).normalize();
    });
    this.loop = put(new Strip(loop.length, 0.017, 0.004, 0.017).set(loop).geo, lit({ map: leatherStrip() }), this.rope);
    this.rope.visible = this.harness.visible = false;
  }

  /** 從身體裡面往 p 那個方向，貼到毛底下的身體外面 up 公尺（胸、身體、脖子圓滑地接在一起） */
  private lay(pts: THREE.Vector3[], up: number): Ring[] {
    const from = (p: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(Math.max(-0.1, Math.min(0.1, p.x)), 0, 0.215);
    const out = pts.map((p) => {
      const o = from(p);
      const d = p.clone().sub(o).normalize();
      let sum = 0;
      for (const { c, r } of this.body) {
        const a: V = [(o.x - c[0]) / r[0], (o.y - c[1]) / r[1], (o.z - c[2]) / r[2]];
        const b: V = [d.x / r[0], d.y / r[1], d.z / r[2]];
        const [A, B, C] = [b[0] * b[0] + b[1] * b[1] + b[2] * b[2], a[0] * b[0] + a[1] * b[1] + a[2] * b[2], a[0] * a[0] + a[1] * a[1] + a[2] * a[2] - 1];
        const D = B * B - A * C;
        const t = D > 0 ? (-B + Math.sqrt(D)) / A : 0;
        if (t > 0) sum += t ** 14;
      }
      return { p: o.addScaledVector(d, sum ** (1 / 14) + up), n: d, s: new THREE.Vector3() };
    });
    out.forEach((r, i) => {
      const t = out[Math.min(out.length - 1, i + 1)].p.clone().sub(out[Math.max(0, i - 1)].p).normalize();
      r.n = r.n.clone().addScaledVector(t, -r.n.dot(t)).normalize();
      r.s.crossVectors(r.n, t).normalize();
    });
    return out;
  }

  private patch(put: (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Mesh, leather: THREE.Material): void {
    const [cu, a, b] = [0.031, 0.041, 0.027];
    // 中間一點、往外兩圈（順著背彎）
    const flat: Array<[number, number]> = [[0, 0]];
    const N = 24;
    for (const k of [0.5, 1])
      for (let i = 0; i < N; i++) {
        const f = (i / N) * 6;
        const [p, q] = [HEX[Math.floor(f) % 6], HEX[(Math.floor(f) + 1) % 6]];
        const t = f - Math.floor(f);
        flat.push([(p[0] + (q[0] - p[0]) * t) * k, (p[1] + (q[1] - p[1]) * t) * k]);
      }
    const top = flat.map(([x, y]) => this.lay([vec([cu + x * a, y * b, 0.31]), vec([cu + x * a + 0.004, y * b, 0.31])], 0.0165)[0]);
    const pos: number[] = [];
    const uv: number[] = [];
    top.forEach((r, i) => {
      pos.push(r.p.x, r.p.y, r.p.z);
      uv.push(0.5 + flat[i][0] / 2, 0.5 + flat[i][1] / 2);
      this.laid.push({ p: r.p.clone(), n: r.n.clone(), w: 0.009 });
    });
    // 邊邊往下折一點（看得出皮革有厚度）
    for (let i = 0; i < N; i++) {
      const r = top[1 + N + i];
      const p = r.p.clone().addScaledVector(r.n, -0.006);
      pos.push(p.x, p.y, p.z);
      uv.push(0.02, 0.02);
    }
    const idx: number[] = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      idx.push(0, 1 + i, 1 + j);
      idx.push(1 + i, 1 + N + i, 1 + N + j, 1 + i, 1 + N + j, 1 + j);
      idx.push(1 + N + i, 1 + 2 * N + i, 1 + 2 * N + j, 1 + N + i, 1 + 2 * N + j, 1 + N + j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    put(g, leather);
  }

  /** 這個部位的第 i 根毛被織帶壓著（不畫） */
  pressed(key: string, i: number): boolean {
    let set = this.hide.get(key);
    if (!set) {
      set = new Set();
      this.hide.set(key, set);
      const e = this.body.find((x) => x.key === key);
      if (e) {
        const q = new THREE.Vector3();
        dogHairRoots(key, 2200).forEach((h, k) => {
          q.set(e.c[0] + e.r[0] * h.s[0], e.c[1] + e.r[1] * h.s[1], e.c[2] + e.r[2] * h.s[2]);
          for (const l of this.laid) {
            const [x, y, z] = [q.x - l.p.x, q.y - l.p.y, q.z - l.p.z];
            const d2 = x * x + y * y + z * z;
            if (d2 > 0.0016) continue;
            const dn = x * l.n.x + y * l.n.y + z * l.n.z;
            if (Math.abs(dn) < 0.024 && d2 - dn * dn < (l.w + 0.0015) ** 2) return void set!.add(k);
          }
        });
      }
    }
    return set.has(i);
  }

  /** 胸背帶跟著胸口動（parts：現在的姿勢） */
  wear(parts: ReturnType<typeof dogParts>): void {
    const c = parts.find((x) => x.key === 'chest')!;
    const [x, y, z] = c.a.map((a) => vec(a as V).normalize());
    this.harness.matrix.makeBasis(x, y, z).multiply(new THREE.Matrix4().makeTranslation(-this.chest.x, -this.chest.y, -this.chest.z)).premultiply(new THREE.Matrix4().makeTranslation(...(c.c as V)));
    this.harness.matrixWorldNeedsUpdate = true;
    this.head.set(...(parts.find((x) => x.key === 'head')!.c as V));
  }
  /** 現在多暗（0 白天～1 晚上） */
  night(k: number): void {
    for (const m of this.glow) m.emissiveIntensity = 0.32 - 0.12 * k;
  }

  /** 牽繩從手（hand）到背上的圓環：照繩子的長度垂下來，碰到地上就躺著（ground：手那邊、狗那邊的地面多高；px：那裡一公尺是幾個像素；rope：放出來多長，在飛船上收短）；都是 3D 座標 */
  hang(hand: THREE.Vector3, ground: [number, number], root: THREE.Matrix4, px = Infinity, rope = ROPE_M): void {
    const ring = this.ring.clone().applyMatrix4(this.harness.matrix).applyMatrix4(root);
    const toRing = ring.clone().sub(hand);
    // 手把：從手往繩子那邊垂
    const pull = toRing.clone().normalize();
    const slack = Math.max(0, Math.min(1, (rope - toRing.length()) / 0.7));
    const axis = pull.multiplyScalar(-1).lerp(new THREE.Vector3(0, 1, 0), 0.25 + 0.6 * slack).normalize();
    const start = hand.clone().addScaledVector(axis, -(LOOP_M - 0.012));
    const side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(toRing.z, 0, -toRing.x)).normalize();
    this.loop.matrixAutoUpdate = false;
    this.loop.matrix.makeBasis(side, axis, new THREE.Vector3().crossVectors(side, axis)).setPosition(start);
    this.loop.matrixWorldNeedsUpdate = true;
    // 扣環接在圓環上，往繩子那邊
    const up = new THREE.Vector3(0, 1, 0);
    const span = start.distanceTo(ring);
    const L = Math.max(0.3, rope - LOOP_M);
    const sag = span < L ? Math.sqrt((3 * Math.max(0.12, span) * (L - span)) / 8) : 0;
    const out = start.clone().sub(ring);
    out.y -= 4 * sag;
    out.normalize();
    // 躺在地上的時候扣環不要往地下鑽
    if (out.y < -0.5) out.setY(-0.5).normalize();
    this.hook.position.copy(ring);
    this.hook.quaternion.setFromUnitVectors(up, out);
    const tip = ring.clone().addScaledVector(out, 0.036);
    const R = this.rings;
    R.forEach((r, i) => {
      const t = i / (RINGS - 1);
      r.p.lerpVectors(start, tip, t);
      const floor = ground[0] + (ground[1] - ground[0]) * t + LIE_M;
      r.p.y = Math.max(Math.min(floor, Math.min(start.y, tip.y)), r.p.y - 4 * sag * t * (1 - t));
    });
    // 從頭旁邊過去（牠面向你的時候繩子在牠頭上面，不要穿過去）：推到頭的外面，再順一順
    const head = this.head.clone().applyMatrix4(root);
    const d = new THREE.Vector3();
    const way = tip.clone().sub(start).normalize();
    for (let k = 0; k < 7; k++) {
      for (let i = 1; i < RINGS - 1; i++) {
        const p = R[i].p;
        d.copy(p).sub(head);
        if (d.length() < HEAD_M) {
          // 只往繩子的旁邊推（不往前後擠）；剛好在正中間就往上
          d.addScaledVector(way, -d.dot(way));
          if (d.lengthSq() < 4e-4) d.set(0, 0.02, 0);
          // 從旁邊、上面過，不要鑽到下巴下面
          d.y = Math.max(d.y, 0) + 0.02;
          p.addScaledVector(d.normalize(), HEAD_M - p.distanceTo(head));
        }
      }
      if (k < 6) for (let i = 1; i < RINGS - 1; i++) if (R[i].p.distanceTo(head) < HEAD_M * 2.3) R[i].p.lerp(d.copy(R[i - 1].p).add(R[i + 1].p).multiplyScalar(0.5), 0.5);
    }
    R.forEach((r, i) => {
      const t = R[Math.min(RINGS - 1, i + 1)].p.clone().sub(R[Math.max(0, i - 1)].p).normalize();
      r.s.crossVectors(t, up);
      if (r.s.lengthSq() < 1e-4) r.s.crossVectors(t, toRing.lengthSq() ? toRing : new THREE.Vector3(1, 0, 0));
      r.s.normalize();
      r.n.crossVectors(r.s, t).normalize();
      // 懸空的地方織帶稍微轉一點（不是一直平平的）
      const a = 0.9 * Math.sin((i / (RINGS - 1)) * Math.PI * 1.6 + 0.4);
      const [n, s] = [r.n.clone(), r.s.clone()];
      r.n.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(s, Math.sin(a));
      r.s.copy(s).multiplyScalar(Math.cos(a)).addScaledVector(n, -Math.sin(a));
    });
    // 遠的時候畫寬一點：至少 2.4 個像素
    this.strip.set(R, Math.max(1, 2.4 / (px * ROPE_W)));
    const m = R[Math.round(RINGS * 0.42)];
    this.slide.matrixAutoUpdate = false;
    this.slide.matrix.makeBasis(m.s, m.n, new THREE.Vector3().crossVectors(m.s, m.n)).setPosition(m.p);
    this.slide.matrixWorldNeedsUpdate = true;
  }
}
