/**
 * 國館裡的動物畫在 3D 上（2026-12-21 使用者說「國館裡面隨機草地放10隻黑冠麻鷺 然後翠湖幫我畫一些魚跟烏龜」）：
 * 怎麼動在 park-wildlife.ts，這裡照牠們現在的樣子擺零件。全部共用幾個 InstancedMesh（圓球、細棒、圓錐、半球殼、影子），手機也畫得動。
 *
 * - 黑冠麻鷺（約 47 公分）：成鳥紅褐色、翅膀深一點、頭頂到後腦的羽冠是黑的、黃眼睛、短短粗粗的深色嘴、黃綠色的腳；
 *   亞成鳥灰褐色、翅膀上有白點。縮著脖子站（胖胖的），警戒時伸長脖子、嘴往上；走路一步一步、頭一伸一縮；啄地時很快低頭
 * - 錦鯉、一般的魚：湖水不透明，魚貼著水面游，只露出背（顏色混一點湖水的藍，看起來在水裡）；尾巴左右擺
 * - 烏龜（紅耳龜耳後一塊紅、斑龜）：在水裡只露出殼和頭；爬上岸時身體往上翹、四隻腳划
 *
 * 座標：three.js 的 x 往東、y 往上、-z 往北；牠們自己的方向 -z 是前面、x 是右邊
 */
import * as THREE from 'three';
import type { Fish, Heron, Pt, Turtle, Wildlife } from './park-wildlife';

export interface Wild3d {
  group: THREE.Group;
  /**
   * 照現在的樣子擺好；eye 是鏡頭在哪 [東, 北]，sec 是現在幾秒（烏龜划水用）。
   * 附近有麻鷺、烏龜在動（要重畫）回傳 true；魚在水裡游跟著水面一起重畫，不算
   */
  draw(eye: Pt, sec: number): boolean;
}

/** 多遠以內才畫（公尺）、多遠以內在動才要重畫 */
const DRAW_M = 150;
const MOVE_M = 60;

const Y = new THREE.Vector3(0, 1, 0);
const BACK = new THREE.Vector3(0, 0, -1);
const ONE = new THREE.Vector3(1, 1, 1);
const c = (hex: number): THREE.Color => new THREE.Color(hex);

const HERON_ADULT = { body: c(0x7d4b2c), wing: c(0x684027), neck: c(0xa45b32), crown: c(0x1a1817) };
const HERON_YOUNG = { body: c(0x6d675e), wing: c(0x57524b), neck: c(0x857e72), crown: c(0x3b3835) };
const HERON_LEG = c(0x8c9a5c);
const HERON_BEAK = c(0x3a3834);
const HERON_EYE = c(0xf0c11c);
const HERON_SPOT = c(0xe9e4d8);
const HERON_THROAT = c(0xe2d6c0);
/** 亞成鳥翅膀上的白點 [高, 前後] */
const HERON_SPOTS: Array<[number, number]> = [[0.25, -0.02], [0.232, 0.02], [0.255, 0.05], [0.228, 0.085], [0.248, 0.115], [0.215, 0.05]];
/** 錦鯉的花色（park-wildlife.ts Fish.coat）：身體、斑 */
const KOI: Array<[number, number | null]> = [
  [0xe2582c, null],
  [0xf2eee6, 0xd9432a],
  [0xe9b43c, null],
  [0x2b2b30, null],
  [0xf2eee6, 0xee8b2d],
  [0x6a6c58, null],
];
const TURTLE = [
  { shell: c(0x4c5a31), skin: c(0x5b6b34), ear: c(0xc23b2a) },
  { shell: c(0x4a4232), skin: c(0x55603a), ear: null },
];
const TURTLE_BELLY = c(0xb8a45c);

export function wildlife3d(w: Wildlife, floorAt: (p: Pt) => number, lakeY: number, water: number): Wild3d {
  const group = new THREE.Group();
  group.name = 'wildlife';
  const lambert = (): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color: 0xffffff });
  const inst = (g: THREE.BufferGeometry, n: number, m: THREE.Material = lambert()): THREE.InstancedMesh => {
    const im = new THREE.InstancedMesh(g, m, n);
    // 一直在動，包圍球不準：不要被裁掉
    im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 顏色一開始就有（不然第一次畫完才加顏色要重編譯）
    if (!(m instanceof THREE.MeshBasicMaterial)) im.setColorAt(0, new THREE.Color(0xffffff));
    im.count = 0;
    group.add(im);
    return im;
  };
  const nH = w.herons.length;
  const nF = w.fish.length;
  const nT = w.turtles.length;
  const blobs = inst(new THREE.SphereGeometry(1, 12, 9), nH * 22 + nT * 9 + 1);
  const rods = inst(new THREE.CylinderGeometry(1, 1, 1, 7), nH * 3 + 1);
  const cones = inst(new THREE.ConeGeometry(1, 1, 8), nH + nT + 1);
  // 魚：湖水不透明，畫成貼在水面上的扁扁的形狀、有點透明（看得到底下的水紋，像在水裡）
  const fishes = inst(new THREE.SphereGeometry(1, 12, 6), nF * 3 + 1, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
  fishes.renderOrder = 1;
  const domes = inst(new THREE.SphereGeometry(1, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2), nT + 1);
  // 腳底下淡淡的影子（太陽的影子要重算整張影子圖，動物一直動，用這個）
  const shadowTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(0,0,0,0.55)');
    r.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  })();
  const shadows = inst(
    new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2),
    nH + nT + 1,
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  shadows.renderOrder = 1;

  // ---- 擺零件
  const A = new THREE.Matrix4();
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const counts = new Map<THREE.InstancedMesh, number>();
  const put = (im: THREE.InstancedMesh, m: THREE.Matrix4, color?: THREE.Color): void => {
    const n = counts.get(im) ?? 0;
    if (n >= im.instanceMatrix.count) return;
    im.setMatrixAt(n, m);
    if (color) im.setColorAt(n, color);
    counts.set(im, n + 1);
  };
  /** 動物自己的座標裡一顆橢球：中心、轉向、三個半徑 */
  const ell = (at: THREE.Vector3, rot: THREE.Quaternion, rx: number, ry: number, rz: number, color: THREE.Color, im = blobs): void => {
    M.compose(at, rot, sc.set(rx, ry, rz));
    put(im, M.premultiply(A), color);
  };
  /** 從 a 到 b 一根細棒（im 是圓柱或圓錐；圓錐的尖在 b） */
  const rod = (im: THREE.InstancedMesh, a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color): void => {
    v2.subVectors(b, a);
    const len = v2.length();
    if (len < 1e-4) return;
    q2.setFromUnitVectors(Y, v2.divideScalar(len));
    M.compose(v1.addVectors(a, b).multiplyScalar(0.5), q2, sc.set(r, len, r));
    put(im, M.premultiply(A), color);
  };
  const shadow = (r: number): void => {
    M.compose(v1.set(0, 0.012, 0), q.identity(), sc.set(r, 1, r));
    put(shadows, M.premultiply(A));
  };
  const yaw = (deg: number): THREE.Quaternion => q.setFromAxisAngle(Y, (-deg * Math.PI) / 180);
  /** 放到世界上：腳下 [東, 北]、高度 y、面向 head 度（再往上翹 pitch 弧度） */
  const place = (p: Pt, y: number, head: number, pitch = 0): void => {
    yaw(head);
    if (pitch) q.multiply(q2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
    A.compose(v1.set(p[0], y, -p[1]), q, ONE);
  };
  const tmpQ = new THREE.Quaternion();
  const pitchQ = (a: number): THREE.Quaternion => tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const ID = new THREE.Quaternion();

  // ---- 黑冠麻鷺
  const heron = (h: Heron): void => {
    place(h.at, floorAt(h.at), h.head);
    const col = h.young ? HERON_YOUNG : HERON_ADULT;
    const walking = h.do === 'walk';
    const s = h.step * Math.PI * 2;
    const bob = walking ? Math.abs(Math.sin(s)) * 0.006 : 0;
    for (const side of [-1, 1]) {
      const ph = side < 0 ? s : s + Math.PI;
      const lift = walking ? Math.max(0, Math.sin(ph)) * 0.035 : 0;
      const fz = walking ? -Math.cos(ph) * 0.045 : 0;
      rod(rods, V(side * 0.03, 0.15 + bob, 0.015), V(side * 0.035, lift + 0.006, fz), 0.0105, HERON_LEG);
      ell(V(side * 0.035, lift + 0.005, fz - 0.016), ID, 0.022, 0.005, 0.032, HERON_LEG);
    }
    // 身體：胖胖的、腳短短的，前面高一點；啄地時往前傾
    const tilt = pitchQ(0.25 - h.peck * 0.45).clone();
    ell(V(0, 0.222 + bob, 0.025), tilt, 0.077, 0.08, 0.15, col.body);
    for (const side of [-1, 1]) {
      ell(V(side * 0.048, 0.235 + bob, 0.045), tilt, 0.032, 0.062, 0.13, col.wing);
      // 亞成鳥翅膀上細細的白點（太大像眼睛）
      if (h.young) for (const [y, z] of HERON_SPOTS) ell(V(side * 0.079, y + bob, z), tilt, 0.004, 0.005, 0.006, HERON_SPOT);
    }
    // 脖子、頭：平常縮著，警戒伸長、嘴往上；走路頭一伸一縮；啄地很快低頭
    const n = h.neck;
    const k = h.peck;
    const pump = walking ? -0.022 * (0.5 + 0.5 * Math.sin(s * 2)) : 0;
    const H = V(0, 0.325 + 0.13 * n + bob, -0.115 - 0.02 * n + pump).lerp(V(0, 0.05, -0.25), k);
    const chest = V(0, 0.258 + bob, -0.088);
    ell(chest, ID, 0.052, 0.056, 0.05, col.neck);
    rod(rods, V(0, 0.266 + bob, -0.095), H, 0.031 - 0.008 * n, col.neck);
    // 喉嚨到胸前一條淡色的縱紋
    ell(chest.clone().add(V(0, 0.012, -0.042)), pitchQ(-0.2), 0.012, 0.04, 0.012, HERON_THROAT);
    const d = V(0, -0.2 + 0.65 * n, -1).normalize().lerp(V(0, -1.6, -0.5).normalize(), k).normalize();
    const hq = new THREE.Quaternion().setFromUnitVectors(BACK, d);
    ell(H, hq, 0.034, 0.036, 0.047, col.neck);
    ell(H.clone().addScaledVector(Y, 0.02).addScaledVector(d, -0.006), hq, 0.033, 0.021, 0.041, col.crown);
    ell(H.clone().addScaledVector(Y, 0.012).addScaledVector(d, -0.045), hq, 0.015, 0.014, 0.03, col.crown);
    for (const side of [-1, 1]) ell(H.clone().add(V(side * 0.03, 0.006, 0)).addScaledVector(d, 0.012), ID, 0.0075, 0.0075, 0.0075, HERON_EYE);
    rod(cones, H.clone().addScaledVector(d, 0.038), H.clone().addScaledVector(d, 0.095), 0.012, HERON_BEAK);
    shadow(0.14);
  };

  // ---- 魚：貼著水面扁扁的（看得到整條魚的樣子），深一點的顏色混多一點湖水的藍
  const fishCol = (hex: number, deep: number): THREE.Color => c(hex).lerp(c(water), 0.18 + deep * 0.3);
  const fish = (f: Fish): void => {
    const L = f.len;
    place(f.at, lakeY + 0.004, f.head);
    const [body, spot] = KOI[f.coat % KOI.length];
    const bend = Math.sin(f.wag);
    ell(V(0, 0, 0), new THREE.Quaternion().setFromAxisAngle(Y, bend * 0.06), 0.14 * L, 0.004, 0.5 * L, fishCol(body, f.deep), fishes);
    if (spot !== null) {
      ell(V(0.015 * L, 0.002, f.coat === 1 ? -0.05 * L : 0.1 * L), ID, 0.085 * L, 0.003, 0.17 * L, fishCol(spot, f.deep), fishes);
      if (f.coat === 1) ell(V(0, 0.002, -0.36 * L), ID, 0.05 * L, 0.003, 0.06 * L, fishCol(spot, f.deep), fishes);
    }
    const tail = bend * 0.45;
    ell(V(Math.sin(tail) * 0.08 * L, 0, 0.58 * L), new THREE.Quaternion().setFromAxisAngle(Y, tail), 0.12 * L, 0.003, 0.15 * L, fishCol(body, f.deep + 0.2), fishes);
  };

  // ---- 烏龜：水裡只露出殼和頭，上岸殼底離地一點
  const turtle = (t: Turtle, sec: number): void => {
    const L = t.len;
    const col = TURTLE[t.kind % TURTLE.length];
    const wet = lakeY - 0.12 * L;
    const y = wet + (floorAt(t.at) + 0.02 - wet) * t.up;
    const pitch = t.do === 'climb' ? Math.sin(Math.PI * t.up) * 0.55 : t.do === 'dive' ? -Math.sin(Math.PI * t.up) * 0.45 : 0;
    place(t.at, y, t.head, pitch);
    const moving = t.do !== 'bask';
    const ph = sec * (t.do === 'swim' ? 2.2 : t.hurry ? 6 : 3);
    // 殼、肚子
    M.compose(V(0, 0.012, 0), ID, sc.set(0.37 * L, 0.27 * L, 0.48 * L));
    put(domes, M.premultiply(A), col.shell);
    ell(V(0, 0.012, 0), ID, 0.35 * L, 0.04 * L, 0.46 * L, TURTLE_BELLY);
    // 四隻腳：斜對角一起划
    ([[-1, -1, 0], [1, -1, Math.PI], [-1, 1, Math.PI], [1, 1, 0]] as const).forEach(([sx, sz, p0]) => {
      const sw = moving ? Math.sin(ph + p0) * 0.07 * L : 0;
      ell(V(sx * 0.32 * L, 0.004, sz * 0.3 * L + sw), ID, 0.1 * L, 0.04 * L, 0.08 * L, col.skin);
    });
    // 頭、脖子
    const out = 0.15 * L * t.neck;
    const head = V(0, 0.06 * L, -0.53 * L - out);
    ell(V(0, 0.045 * L, -0.43 * L - out * 0.5), ID, 0.07 * L, 0.06 * L, 0.12 * L + out * 0.5, col.skin);
    ell(head, ID, 0.085 * L, 0.075 * L, 0.11 * L, col.skin);
    if (col.ear) for (const side of [-1, 1]) ell(head.clone().add(V(side * 0.07 * L, 0.012 * L, 0.04 * L)), ID, 0.02 * L, 0.03 * L, 0.05 * L, col.ear);
    rod(cones, V(0, 0.01, 0.45 * L), V(0, 0, 0.62 * L), 0.035 * L, col.skin);
    if (t.up > 0.5) shadow(0.55 * L);
  };

  const all = [blobs, fishes, rods, cones, domes, shadows];
  return {
    group,
    draw(eye, sec) {
      counts.clear();
      let moving = false;
      const near = (p: Pt, r: number): boolean => Math.abs(p[0] - eye[0]) < r && Math.abs(p[1] - eye[1]) < r && Math.hypot(p[0] - eye[0], p[1] - eye[1]) < r;
      for (const h of w.herons) {
        if (!near(h.at, DRAW_M)) continue;
        heron(h);
        if ((h.do !== 'stand' || h.neck > 0.02 || h.peck > 0.02) && near(h.at, MOVE_M)) moving = true;
      }
      for (const f of w.fish) if (near(f.at, DRAW_M)) fish(f);
      for (const t of w.turtles) {
        if (!near(t.at, DRAW_M)) continue;
        turtle(t, sec);
        if (t.do !== 'bask' && t.do !== 'swim' && near(t.at, MOVE_M)) moving = true;
      }
      for (const im of all) {
        im.count = counts.get(im) ?? 0;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      return moving;
    },
  };
}
