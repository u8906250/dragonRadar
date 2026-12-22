/**
 * 叫來的車的樣子（2026-12-22 使用者說「外型像robotaxi(金色那台)」）：香檳金色的兩人座小車，車頭低、車頂一路滑到車尾、
 * 前後各一條細細的燈、金色的圓盤輪圈、門往上掀開、裡面沒有方向盤。照那種樣子自己做的，不放廠牌的標誌和名字。
 * 車身是一圈一圈的斷面接起來的（車頭在 -z），顏色、玻璃、燈照每一點在車上的位置畫在一張圖上；怎麼開在 taxi-road.ts
 */
import * as THREE from 'three';
import { CAR_L, CAR_W, WHEEL_BASE } from './taxi-road';

/** 沿著車長的幾個點內插（平滑）；先算成一張表，畫圖時要查幾十萬次 */
function curve(keys: Array<[number, number]>): (z: number) => number {
  const at = spline(keys);
  const [z0, n] = [keys[0][0], 1024];
  const step = (keys[keys.length - 1][0] - z0) / n;
  const t = Float32Array.from({ length: n + 1 }, (_, i) => at(z0 + step * i));
  return (z) => {
    const k = Math.max(0, Math.min(n - 1e-6, (z - z0) / step));
    const i = Math.floor(k);
    return t[i] + (t[i + 1] - t[i]) * (k - i);
  };
}
function spline(keys: Array<[number, number]>): (z: number) => number {
  return (z) => {
    if (z <= keys[0][0]) return keys[0][1];
    for (let i = 0; i + 1 < keys.length; i++) {
      const [z0, a] = keys[i];
      const [z1, b] = keys[i + 1];
      if (z > z1) continue;
      const slope = (j: number): number => {
        const [p, q] = [keys[Math.max(0, j - 1)], keys[Math.min(keys.length - 1, j + 1)]];
        return (q[1] - p[1]) / (q[0] - p[0] || 1);
      };
      const [t, d] = [(z - z0) / (z1 - z0), z1 - z0];
      const [t2, t3] = [t * t, t * t * t];
      return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * d * slope(i) + (-2 * t3 + 3 * t2) * b + (t3 - t2) * d * slope(i + 1);
    }
    return keys[keys.length - 1][1];
  };
}
const END = CAR_L / 2;
/** 車頂的線、車底的線、腰線（車身和玻璃交界）、半寬 */
const TOP = curve([[-END, 0.6], [-1.95, 0.72], [-1.5, 0.86], [-1.05, 0.99], [-0.55, 1.2], [-0.05, 1.34], [0.4, 1.36], [0.9, 1.29], [1.4, 1.14], [1.85, 0.99], [END, 0.88]]);
const BOTTOM = curve([[-END, 0.34], [-1.95, 0.22], [-1.4, 0.18], [1.4, 0.18], [1.9, 0.26], [END, 0.42]]);
const BELT = curve([[-END, 0.5], [-1.9, 0.62], [-1.2, 0.74], [-0.4, 0.8], [0.6, 0.84], [1.4, 0.84], [END, 0.76]]);
const HALF = curve([[-END, 0.74], [-1.95, 0.85], [-1.4, 0.93], [-0.8, 0.945], [1.0, 0.95], [1.6, 0.93], [1.95, 0.86], [END, 0.76]]);
/** 車頭、車尾從上面看是圓的：兩側往後（前）收多少 */
const BOW = 0.2;
const WHEEL_R = 0.36;
const WHEEL_Z = WHEEL_BASE / 2;

/** 斷面（右半邊，從車底中間往上到車頂中間）：u 0～1 */
const RING = 44;
function section(z: number, u: number, pinch: number): [number, number, number] {
  const [w, y0, yb, h] = [HALF(z), BOTTOM(z), BELT(z), TOP(z)];
  let [x, y] = [0, 0];
  if (u < 0.16) [x, y] = [(u / 0.16) * w * 0.84, y0];
  else if (u < 0.24) {
    const a = ((u - 0.16) / 0.08) * (Math.PI / 2);
    [x, y] = [w * 0.84 + w * 0.16 * Math.sin(a), y0 + 0.12 * (1 - Math.cos(a))];
  } else if (u < 0.5) {
    const t = (u - 0.24) / 0.26;
    [x, y] = [w * (1 - 0.018 * t * t) - 0.012 * Math.sin(t * Math.PI), y0 + 0.12 + (yb - y0 - 0.12) * t];
  } else {
    // 腰線以上：越靠中間（駕駛艙）窗戶越往裡斜
    const a = ((u - 0.5) / 0.5) * (Math.PI / 2);
    [x, y] = [w * 0.982 * Math.cos(a) ** 0.86, yb + (h - yb) * Math.sin(a) ** 0.92];
  }
  const yc = (y0 + h) / 2;
  const k = z < 0 ? Math.max(0, (-z - 1.3) / (END - 1.3)) : Math.max(0, (z - 1.45) / (END - 1.45));
  return [x * (1 - 0.06 * (1 - pinch)), yc + (y - yc) * pinch, z - Math.sign(z) * BOW * k * k * (x / 0.9) ** 2];
}
/** 每一圈在哪裡：頭尾多幾圈收起來（圓圓的，不是平的） */
const STATIONS: Array<[number, number]> = (() => {
  const out: Array<[number, number]> = [];
  for (const [d, p] of [[0.075, 0.02], [0.072, 0.35], [0.062, 0.6], [0.042, 0.82], [0.016, 0.95]] as Array<[number, number]>) out.push([-END - d, p]);
  const n = 64;
  for (let i = 0; i <= n; i++) out.push([-END + (CAR_L * i) / n, 1]);
  for (const [d, p] of [[0.016, 0.95], [0.042, 0.82], [0.062, 0.6], [0.072, 0.35], [0.075, 0.02]] as Array<[number, number]>) out.push([END + d, p]);
  return out;
})();
const at = (si: number, u: number): [number, number, number] => {
  const i = Math.max(0, Math.min(STATIONS.length - 2, Math.floor(si)));
  const t = si - i;
  const [z0, p0] = STATIONS[i];
  const [z1, p1] = STATIONS[i + 1];
  const z = z0 + (z1 - z0) * t;
  const [x, y, zz] = section(Math.max(-END, Math.min(END, z)), u, p0 + (p1 - p0) * t);
  return [x, y, zz + (z < -END ? z + END : z > END ? z - END : 0)];
};
/** 車門：第幾圈到第幾圈、斷面的哪一段 */
const stationOf = (z: number): number => STATIONS.findIndex(([s]) => s >= z);
const DOOR = { s0: stationOf(-0.86), s1: stationOf(0.78), u0: 11, u1: 37 };

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 圖上這一點：顏色（sRGB 0～255）、粗糙、金屬、發光 */
interface Paint {
  c: [number, number, number];
  rough: number;
  metal: number;
  glow: [number, number, number];
}
const GOLD: Paint = { c: [214, 176, 106], rough: 0.3, metal: 0.72, glow: [0, 0, 0] };
const GLASS: Paint = { c: [15, 17, 21], rough: 0.08, metal: 0.25, glow: [0, 0, 0] };
const TRIM: Paint = { c: [30, 30, 32], rough: 0.75, metal: 0, glow: [0, 0, 0] };
const mix = (a: Paint, b: Paint, k: number): Paint => {
  if (k <= 0) return a;
  const m = (p: number, q: number): number => p + (q - p) * k;
  return { c: [m(a.c[0], b.c[0]), m(a.c[1], b.c[1]), m(a.c[2], b.c[2])], rough: m(a.rough, b.rough), metal: m(a.metal, b.metal), glow: [m(a.glow[0], b.glow[0]), m(a.glow[1], b.glow[1]), m(a.glow[2], b.glow[2])] };
};
/** 前擋風玻璃的下緣、上緣（從上面看是彎的），側窗的下緣、上緣、前後 */
function paint(x: number, y: number, z: number, u: number, si: number): Paint {
  const E = 0.006;
  let p = GOLD;
  const [belt, top] = [BELT(z), TOP(z)];
  // 擋風玻璃：車頭蓋後面到車頂前面，A 柱留一條金色
  const wind = Math.min(z - (-1.12 + 0.2 * x * x), -0.12 - 0.12 * x * x - z, 0.74 - 0.2 * smooth(-1, -0.2, z) - Math.abs(x));
  p = mix(p, GLASS, smooth(-E, E, wind));
  // 側窗：腰線上面一點到車頂邊，前後收尖
  if (x > 0.3) {
    const hi = belt + (top - belt) * 0.8;
    const side = Math.min(y - (belt + 0.035), hi - y, z + 0.8 - (y - belt) * 1.35, 1.12 - z - (y - belt) * 1.5, x - 0.42, -wind - 0.05);
    p = mix(p, GLASS, smooth(-E, E, side));
  }
  // 車底、門檻、前後保險桿下面：黑的
  const low = z < -1.6 ? 0.36 : z > 1.6 ? 0.5 : 0.26;
  p = mix(p, TRIM, smooth(low + E, low - E, y));
  // 輪拱：比輪子大一圈，黑的
  if (x > 0.5) for (const wz of [-WHEEL_Z, WHEEL_Z]) p = mix(p, TRIM, smooth(WHEEL_R + 0.055, WHEEL_R + 0.045, Math.hypot(z - wz, y - WHEEL_R)));
  // 車門縫、車頭蓋和後車廂的縫
  const line = (d: number): void => {
    p = mix(p, { ...TRIM, c: [84, 66, 36] }, 0.85 * smooth(0.0075, 0.0035, Math.abs(d)));
  };
  if (wind < -0.02 && si > DOOR.s0 - 0.6 && si < DOOR.s1 + 0.6 && u >= DOOR.u0 / RING - 0.004 && u <= DOOR.u1 / RING + 0.004) {
    if (u > DOOR.u0 / RING) for (const s of [DOOR.s0, DOOR.s1]) line((si - s) * (CAR_L / 64));
    for (const e of [DOOR.u0, DOOR.u1]) line((u - e / RING) * 2.6);
  }
  if (y > belt && x < 0.72 && z > 1.0) line(z - 1.02 - 0.05 * x * x);
  if (y > belt && x < 0.7 && z > 1.0) line(x - 0.68);
  if (y > belt - 0.02 && z < -1.2) line(z + 1.86 - 0.2 * x * x);
  // 前面一條白色的燈、後面一條紅色的燈（兩側往後面、前面彎過去）
  if (z < -1.5) p = mix(p, { c: [245, 248, 255], rough: 0.4, metal: 0, glow: [235, 242, 255] }, smooth(0.016, 0.01, Math.abs(y - 0.565)) * smooth(0.8, 0.78, x) * smooth(0.02, 0.03, x));
  if (z > 1.6) p = mix(p, { c: [200, 24, 20], rough: 0.4, metal: 0, glow: [255, 38, 24] }, smooth(0.017, 0.011, Math.abs(y - 0.74)) * smooth(0.82, 0.8, x));
  return p;
}
/** 三張圖：顏色、粗糙（綠）金屬（藍）、發光。左右對稱，只畫右半邊 */
function paintMaps(): { map: THREE.DataTexture; mr: THREE.DataTexture; glow: THREE.DataTexture } {
  const [W, H] = [384, 896];
  const [c, m, g] = [new Uint8Array(W * H * 4), new Uint8Array(W * H * 4), new Uint8Array(W * H * 4)];
  for (let j = 0; j < H; j++) {
    const si = ((j + 0.5) / H) * (STATIONS.length - 1);
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W;
      const [x, y, z] = at(si, u);
      const p = paint(x, y, z, u, si);
      const k = (j * W + i) * 4;
      c.set([p.c[0], p.c[1], p.c[2], 255], k);
      m.set([0, p.rough * 255, p.metal * 255, 255], k);
      g.set([p.glow[0], p.glow[1], p.glow[2], 255], k);
    }
  }
  const tex = (d: Uint8Array<ArrayBuffer>, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(d, W, H);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(c, true), mr: tex(m, false), glow: tex(g, true) };
}
/** 車身的一片：第 s0～s1 圈、斷面 u0～u1 格；skip 的格子不要（門的洞） */
function shell(side: 1 | -1, s0: number, s1: number, u0: number, u1: number, skip?: (s: number, u: number) => boolean): { pos: number[]; uv: number[]; idx: number[] } {
  const [pos, uv, idx]: number[][] = [[], [], []];
  const n = u1 - u0 + 1;
  for (let s = s0; s <= s1; s++)
    for (let u = u0; u <= u1; u++) {
      const [x, y, z] = at(s, u / RING);
      pos.push(x * side, y, z);
      uv.push(u / RING, s / (STATIONS.length - 1));
    }
  for (let s = 0; s < s1 - s0; s++)
    for (let u = 0; u < n - 1; u++) {
      if (skip?.(s + s0, u + u0)) continue;
      const [a, b, c, d] = [s * n + u, s * n + u + 1, (s + 1) * n + u, (s + 1) * n + u + 1];
      if (side === 1) idx.push(a, b, d, a, d, c);
      else idx.push(a, d, b, a, c, d);
    }
  return { pos, uv, idx };
}
/** 每一點的法線照整個車身算（門和車身接起來才看不出來） */
function normalAt(s: number, u: number, side: 1 | -1): [number, number, number] {
  const d = 0.02;
  const [a, b] = [at(Math.max(0, s - 0.3), u), at(Math.min(STATIONS.length - 1.001, s + 0.3), u)];
  const [lo, hi] = [at(Math.min(s, STATIONS.length - 1.001), Math.max(0, u - d)), at(Math.min(s, STATIONS.length - 1.001), Math.min(1, u + d))];
  const p = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const q = new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  // 車頂、車底中間左右對稱：不往旁邊歪
  if (u >= 1 - 1e-6 || u <= 1e-6) q.set(u > 0.5 ? -1 : 1, 0, 0);
  const n = q.cross(p).normalize();
  return [n.x * side, n.y, n.z];
}
function geometry(parts: Array<{ side: 1 | -1; s0: number; s1: number; u0: number; u1: number; skip?: (s: number, u: number) => boolean }>): THREE.BufferGeometry {
  const [pos, uv, nor, idx]: number[][] = [[], [], [], []];
  for (const p of parts) {
    const base = pos.length / 3;
    const g = shell(p.side, p.s0, p.s1, p.u0, p.u1, p.skip);
    pos.push(...g.pos);
    uv.push(...g.uv);
    for (let s = p.s0; s <= p.s1; s++) for (let u = p.u0; u <= p.u1; u++) nor.push(...normalAt(s, u / RING, p.side));
    for (const i of g.idx) idx.push(i + base);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [w, h];
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** 金屬反射的環境：上面天空、中間地平線亮亮的、下面地面（不照真的天色，晚上調暗） */
function envMap(): THREE.CubeTexture {
  const face = (kind: 'side' | 'up' | 'down'): HTMLCanvasElement => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    if (kind === 'side') {
      const l = g.createLinearGradient(0, 0, 0, 64);
      for (const [k, c] of [[0, '#b9d3ea'], [0.4, '#e9f1f6'], [0.49, '#ffffff'], [0.53, '#8d8a84'], [0.7, '#6f6c67'], [1, '#5c5a56']] as Array<[number, string]>) l.addColorStop(k, c);
      g.fillStyle = l;
    } else g.fillStyle = kind === 'up' ? '#a9c8e6' : '#5a5854';
    g.fillRect(0, 0, 64, 64);
    return cv;
  };
  const t = new THREE.CubeTexture([face('side'), face('side'), face('up'), face('down'), face('side'), face('side')]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export interface Taxi3d {
  group: THREE.Group;
  /** 放在哪裡（公尺）、面向、前輪轉多少、這一格走了多遠（輪子轉）、門開多少（0～1，往右邊那一扇）、晚上多暗 */
  pose(at: [number, number], h: number, steer: number, rolled: number, door: number, night: number): void;
  /** 0 看不見～1（開走的時候慢慢不見） */
  fade(a: number): void;
  dispose(): void;
}
export function buildTaxi(): Taxi3d {
  const group = new THREE.Group();
  const maps = paintMaps();
  const env = envMap();
  const skin = new THREE.MeshStandardMaterial({ map: maps.map, roughnessMap: maps.mr, metalnessMap: maps.mr, roughness: 1, metalness: 1, emissive: 0xffffff, emissiveMap: maps.glow, emissiveIntensity: 0.9, envMap: env, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.9 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0xcbbfa9, roughness: 0.85 });
  const mats: THREE.Material[] = [skin, dark, seatMat];
  const geos: THREE.BufferGeometry[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group): THREE.Mesh => {
    geos.push(geo);
    const x = new THREE.Mesh(geo, m);
    parent.add(x);
    return x;
  };
  const last = STATIONS.length - 1;
  const hole = (s: number, u: number): boolean => s >= DOOR.s0 && s < DOOR.s1 && u >= DOOR.u0 && u < DOOR.u1;
  add(
    geometry([
      { side: 1, s0: 0, s1: last, u0: 0, u1: RING, skip: hole },
      { side: -1, s0: 0, s1: last, u0: 0, u1: RING, skip: hole },
    ]),
    skin,
  );
  // 門：鉸鏈在前面上面，往外往上掀
  const doors = ([1, -1] as const).map((side) => {
    const hinge = new THREE.Group();
    const [hx, hy, hz] = at(DOOR.s0, DOOR.u1 / RING);
    hinge.position.set(hx * side, hy, hz);
    const geo = geometry([{ side, ...DOOR }]);
    geo.translate(-hx * side, -hy, -hz);
    add(geo, skin, hinge);
    group.add(hinge);
    return { side, hinge };
  });
  // 裡面：地板、兩張椅子、儀表台上一塊螢幕（沒有方向盤）
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0): void => {
    const b = add(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.rotation.x = rx;
  };
  box(1.6, 0.05, 2.1, 0, 0.27, 0, dark);
  box(1.5, 0.45, 0.25, 0, 0.55, -0.95, dark);
  box(1.6, 0.6, 0.06, 0, 0.6, 0.98, dark);
  box(1.0, 0.9, 0.06, 0, 0.74, 1.0, dark);
  for (const x of [-0.38, 0.38]) {
    box(0.6, 0.2, 0.62, x, 0.42, 0.22, seatMat);
    box(0.58, 0.68, 0.16, x, 0.76, 0.62, seatMat, 0.32);
  }
  const screen = new THREE.MeshBasicMaterial({ color: 0x5d7f96 });
  mats.push(screen);
  box(0.42, 0.25, 0.02, 0, 0.86, -0.78, screen, -0.2);
  // 輪子：金色的圓盤、一圈細溝，外面是黑色的胎
  const disc = canvasTex(256, 256, (g) => {
    g.fillStyle = '#1b1b1d';
    g.fillRect(0, 0, 256, 256);
    g.translate(128, 128);
    const l = g.createLinearGradient(-90, -90, 90, 90);
    l.addColorStop(0, '#e9cf94');
    l.addColorStop(0.5, '#cda55e');
    l.addColorStop(1, '#a88243');
    g.fillStyle = l;
    g.beginPath();
    g.arc(0, 0, 104, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(60, 44, 18, 0.55)';
    g.lineWidth = 4;
    for (const r of [96, 30]) {
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();
    }
    for (let i = 0; i < 9; i++) {
      g.rotate((Math.PI * 2) / 9);
      g.beginPath();
      g.moveTo(8, 40);
      g.lineTo(20, 86);
      g.stroke();
    }
  });
  const tire = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95 });
  const cap = new THREE.MeshStandardMaterial({ map: disc, roughness: 0.38, metalness: 0.55, envMap: env });
  mats.push(tire, cap);
  const wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.24, 36);
  wheelGeo.rotateZ(-Math.PI / 2);
  geos.push(wheelGeo);
  const wheels = [-WHEEL_Z, WHEEL_Z].flatMap((z) =>
    [1, -1].map((side) => {
      const turn = new THREE.Group();
      turn.position.set(side * (CAR_W / 2 - 0.1), WHEEL_R, z);
      const w = new THREE.Mesh(wheelGeo, [tire, cap, cap]);
      turn.add(w);
      group.add(turn);
      return { front: z < 0, turn, w };
    }),
  );
  // 車底下一塊軟軟的影子（影子的圖不用每一格重畫）、晚上車頭前面照亮的地
  const blob = canvasTex(64, 128, (g) => {
    const l = g.createRadialGradient(32, 32, 6, 32, 32, 32);
    l.addColorStop(0, 'rgba(0,0,0,0.62)');
    l.addColorStop(0.6, 'rgba(0,0,0,0.42)');
    l.addColorStop(1, 'rgba(0,0,0,0)');
    g.scale(1, 2);
    g.fillStyle = l;
    g.fillRect(0, 0, 64, 64);
  });
  const beam = canvasTex(128, 128, (g) => {
    const l = g.createRadialGradient(64, 84, 4, 64, 66, 62);
    l.addColorStop(0, 'rgba(255,246,222,0.5)');
    l.addColorStop(0.35, 'rgba(255,245,218,0.3)');
    l.addColorStop(0.7, 'rgba(255,244,214,0.08)');
    l.addColorStop(1, 'rgba(255,244,214,0)');
    g.fillStyle = l;
    g.fillRect(0, 0, 128, 128);
  });
  const flat = (w: number, d: number, z: number, m: THREE.Material, order: number): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const x = add(geo, m);
    x.position.set(0, 0.03, z);
    x.renderOrder = order;
    return x;
  };
  const under = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 } as const;
  const shade = new THREE.MeshBasicMaterial({ map: blob, ...under });
  const glow = new THREE.MeshBasicMaterial({ map: beam, ...under, blending: THREE.AdditiveBlending, fog: false });
  mats.push(shade, glow);
  flat(CAR_W + 0.9, CAR_L + 0.9, 0, shade, 2);
  const light = flat(8, 17, -END - 6.2, glow, 3);
  let [spin, a] = [0, 1];
  const solid = [skin, dark, seatMat, screen, tire, cap];
  return {
    group,
    pose(p, h, steer, rolled, door, night) {
      group.position.set(p[0], 0, -p[1]);
      group.rotation.y = -h;
      spin = (spin + rolled / WHEEL_R) % (Math.PI * 2);
      for (const w of wheels) {
        w.w.rotation.x = -spin;
        if (w.front) w.turn.rotation.y = -steer;
      }
      const e = door * door * (3 - 2 * door);
      for (const d of doors) {
        const k = d.side === 1 ? e : 0;
        d.hinge.rotation.set(-0.5 * k, 0, 1.05 * k * d.side);
      }
      skin.envMapIntensity = cap.envMapIntensity = 1 - 0.78 * night;
      skin.emissiveIntensity = 0.75 + 0.9 * night;
      screen.color.setHex(0x5d7f96).multiplyScalar(1 - 0.35 * night);
      glow.opacity = night * 0.85 * a;
      light.visible = night > 0.05;
    },
    fade(k) {
      a = k;
      for (const m of solid) {
        m.transparent = k < 1;
        m.opacity = k;
      }
      shade.opacity = k;
    },
    dispose() {
      group.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of [maps.map, maps.mr, maps.glow, disc, blob, beam, env]) t.dispose();
    },
  };
}
