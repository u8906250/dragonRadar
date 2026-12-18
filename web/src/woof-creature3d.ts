/**
 * 把汪星的生物（woof-creature.ts 的資料）畫成 3D、每一格擺姿勢：一整張皮跟著骨頭動（SkinnedMesh），
 * 毛、眼睛、身上長的東西也跟著同一組骨頭；影子是腳下一塊淡淡的暗（不用每一格重畫整個場景的影子）
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { expandParts, type BuildMat, type Piece, type V3 } from './woof-build';
import { along, applyMat, feetOf, FUZZ_MAX, nowOf, ontoSkin, poseOf, reachOf, skeletonOf, skinOf, strideOf, tourOf, type Mat, type Now, type Skin } from './woof-creature';
import { hash } from './woof-land';

export interface LivingHost {
  /** 一個零件做好的形狀（作品的座標，three 的軸） */
  bake: (p: Piece, seed: number) => Array<{ mat: BuildMat; geo: THREE.BufferGeometry }>;
  /** 跟著骨頭動的材質 */
  mat: (k: BuildMat) => THREE.Material;
  /** 背光的那一面自己帶一點顏色（跟作品的油漆一樣） */
  self: { value: number };
  free: (x: number, y: number) => boolean;
  /** 牠走到 [右, 前] 時地面多高（從牠的 at 算） */
  floor: (x: number, y: number) => number;
}
export interface LivingView {
  /** 現在（毫秒）、離上一格幾秒 */
  ms: number;
  dt: number;
  /** 你的眼睛在哪（從牠的 at 算，[右, 前, 上]）；沒有就不看 */
  you: V3 | null;
  night: number;
  /** 拍照用：在家站著、睡著 */
  still?: 'stand' | 'sleep';
}
export interface Living {
  root: THREE.Group;
  pose(v: LivingView): void;
  /** 點牠：開心搖尾巴、看你 */
  pet(): void;
  /** 射線（世界座標）打到牠多遠 */
  hit(r: THREE.Ray): number | null;
  /**
   * 現在走到哪（[右, 前]，從 at 算）、頭多高（從 at 的高度算）、擋路的身體（尾巴、鼻子在哪，從中間這一條往外多寬）；
   * 還沒動過是 null（跟著你的小法看牠用）
   */
  where(): { p: [number, number]; head: number; tail: [number, number]; nose: [number, number]; w: number } | null;
  /** 現在在 [右, 前]（從 at 算）的身體裡嗎：是的話回傳底、頂 */
  body(x: number, y: number): [number, number] | null;
  dispose(): void;
}

/** 腳下的影子 */
let shade: THREE.CanvasTexture | null = null;
const shadeTex = (): THREE.CanvasTexture => {
  if (shade) return shade;
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [128, 128];
  const g = cv.getContext('2d')!;
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [k, a] of [[0, 0.9], [0.45, 0.72], [0.75, 0.25], [1, 0]]) rg.addColorStop(k, `rgba(18,26,16,${a})`);
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  return (shade = new THREE.CanvasTexture(cv));
};

/** 生物的座標 → three（右、上、後） */
const put3 = (src: Float32Array, i: number, out: Float32Array, j = i): void => {
  out[j * 3] = src[i * 3];
  out[j * 3 + 1] = src[i * 3 + 2];
  out[j * 3 + 2] = -src[i * 3 + 1];
};
/** 給每一點掛上骨頭 */
function bind(g: THREE.BufferGeometry, bone: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const [b, w] = [new Uint16Array(n * 4), new Float32Array(n * 4)];
  for (let i = 0; i < n; i++) [b[i * 4], w[i * 4]] = [bone, 1];
  g.setAttribute('skinIndex', new THREE.BufferAttribute(b, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
  return g;
}
/** 沒有共用點的補上順序（跟皮合在一起用） */
const indexed = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: g.getAttribute('position').count }, (_, i) => i), 1));
/** 左右翻過來（三角形的順序也要反過來，不然會變成裡面朝外） */
function flipX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  for (const a of Object.values(g.attributes)) {
    const k = a.itemSize;
    const v = a.array;
    for (let i = 0; i + 2 < a.count; i += 3)
      for (let c = 0; c < k; c++) [v[(i + 1) * k + c], v[(i + 2) * k + c]] = [v[(i + 2) * k + c], v[(i + 1) * k + c]];
  }
  return g;
}
/** 皮上長毛、青苔：一根是一片細細的三角形，光照跟底下的皮一樣才柔 */
function fuzzOf(s: Skin, long: number, seed: number, bare: Array<{ p: V3; r: number }>): THREE.BufferGeometry {
  const T = s.idx.length / 3;
  const sum = new Float32Array(T);
  let area = 0;
  const at = (v: number): V3 => [s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]];
  for (let i = 0; i < T; i++) {
    const [a, b, c] = [at(s.idx[i * 3]), at(s.idx[i * 3 + 1]), at(s.idx[i * 3 + 2])];
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]];
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    sum[i] = area;
  }
  const n = Math.min(FUZZ_MAX, Math.round((area / (long * long)) * 5));
  const [pos, nrm, col, bone, weight]: number[][] = [[], [], [], [], []];
  let k = 0;
  const rnd = (): number => hash(seed * 37.3 + 0.618 * ++k);
  for (let i = 0; i < n; i++) {
    // 照面積挑一個三角形、裡面隨便一點
    const want = ((i + rnd()) / n) * area;
    let [lo, hi] = [0, T - 1];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sum[m] < want) lo = m + 1;
      else hi = m;
    }
    let [a, b] = [rnd(), rnd()];
    if (a + b > 1) [a, b] = [1 - a, 1 - b];
    const w = [1 - a - b, a, b];
    const vs = [0, 1, 2].map((j) => s.idx[lo * 3 + j]);
    const mix = (src: Float32Array): V3 => [0, 1, 2].map((c) => vs.reduce((t, v, j) => t + src[v * 3 + c] * w[j], 0)) as V3;
    const [p, m, c] = [mix(s.pos), mix(s.nrm), mix(s.col)];
    if (p[2] < long * 0.4 || bare.some((e) => Math.hypot(p[0] - e.p[0], p[1] - e.p[1], p[2] - e.p[2]) < e.r)) continue;
    const t = rnd() * Math.PI * 2;
    // 貼著皮的兩個方向
    const x: V3 = Math.abs(m[2]) < 0.9 ? [-m[1], m[0], 0] : [1, 0, 0];
    const xl = Math.hypot(...x) || 1;
    const e1 = x.map((v) => v / xl) as V3;
    const e2: V3 = [m[1] * e1[2] - m[2] * e1[1], m[2] * e1[0] - m[0] * e1[2], m[0] * e1[1] - m[1] * e1[0]];
    const side = e1.map((v, j) => v * Math.cos(t) + e2[j] * Math.sin(t)) as V3;
    // 毛順著往後、往下長，每一根歪一點，邊緣才是軟的、不會像刺
    const flow: V3 = [(rnd() - 0.5) * 1.3, -1 + (rnd() - 0.5), -0.8 + (rnd() - 0.5)];
    const out = flow[0] * m[0] + flow[1] * m[1] + flow[2] * m[2];
    const lean = flow.map((v, j) => v - m[j] * out) as V3;
    const l = long * (0.6 + 0.7 * rnd());
    const half = Math.max(0.004, l * 0.15);
    const tip = p.map((v, j) => v + (m[j] * 0.5 + lean[j] * 0.62) * l) as V3;
    const up = 0.75 + 0.2 * rnd();
    for (const [q, dark] of [[p.map((v, j) => v - side[j] * half - m[j] * l * 0.1), up], [p.map((v, j) => v + side[j] * half - m[j] * l * 0.1), up], [tip, up * 1.45]] as Array<[number[], number]>) {
      pos.push(q[0], q[2], -q[1]);
      nrm.push(m[0], m[2], -m[1]);
      col.push(...c.map((v) => Math.min(1, v * dark)));
    }
    const v = vs[w.indexOf(Math.max(...w))];
    for (let j = 0; j < 3; j++)
      for (let q = 0; q < 4; q++) {
        bone.push(s.bone[v * 4 + q]);
        weight.push(s.weight[v * 4 + q]);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bone, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
  return g;
}

/** 看你：多近開始（公尺，加上牠多大）、脖子最多轉多少 */
const SEE_M = 5;
const NECK = 1.15;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** 做一隻：p 是作品裡的那個零件，seed 決定牠走哪條路（同一個作品每個人看到的都一樣） */
export function createLiving(p: Piece, seed: number, h: LivingHost): Living {
  const c = p.life!;
  const sk = skeletonOf(c);
  const reach = reachOf(sk);
  const tour = tourOf(c, sk, seed, h.free);
  const stride = strideOf(sk, tour);
  const skin = skinOf(c, p.color);
  const root = new THREE.Group();
  root.name = 'woof-creature';
  const body = new THREE.Group();
  root.position.set(p.at[0], p.at[2], -p.at[1]);
  root.rotation.y = (-p.turn * Math.PI) / 180;
  root.add(body);

  // ---- 皮、毛、眼睛合成一份
  const N = skin.pos.length / 3;
  const [pos, nrm] = [new Float32Array(N * 3), new Float32Array(N * 3)];
  for (let i = 0; i < N; i++) {
    put3(skin.pos, i, pos);
    put3(skin.nrm, i, nrm);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(skin.col, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skin.bone, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skin.weight, 4));
  g.setIndex(new THREE.BufferAttribute(skin.idx, 1));
  const soft = [g];
  const node = (name: string, other: boolean): number => {
    const i = other ? sk.nodes.findIndex((q) => q.name === `${name}'`) : -1;
    return i >= 0 ? i : sk.nodes.findIndex((q) => q.name === name);
  };
  const eyes: Array<{ p: V3; node: number }> = [];
  if (c.eyes) {
    const { at, r, to, color = '#2a201b' } = c.eyes;
    for (const s of at[0] > 0.004 ? [1, -1] : [1]) {
      const e = ontoSkin(c, [at[0] * s, at[1], at[2]], sk);
      const bone = sk.nodes.length + eyes.length;
      eyes.push({ p: e.p, node: node(to, s < 0) });
      const n = new THREE.Vector3(e.n[0], e.n[2], -e.n[1]);
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      const mid = new THREE.Vector3(e.p[0], e.p[2], -e.p[1]);
      const ball = (size: [number, number, number], off: THREE.Vector3, hex: string): void => {
        const b = new THREE.SphereGeometry(1, 14, 10).scale(...size).applyQuaternion(turn).translate(...mid.clone().add(off).toArray());
        const k = new THREE.Color(hex);
        b.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: b.getAttribute('position').count }, () => k.toArray()).flat(), 3));
        b.deleteAttribute('uv');
        soft.push(bind(b, bone));
      };
      ball([r, r * 1.12, r * 0.55], n.clone().multiplyScalar(r * 0.1), color);
      // 眼睛裡的亮點：兩隻都在同一邊上面
      const glint = new THREE.Vector3(r * 0.3, r * 0.42, 0).applyQuaternion(turn).add(n.clone().multiplyScalar(r * 0.5));
      ball([r * 0.27, r * 0.3, r * 0.2], glint, '#ffffff');
    }
  }
  if (c.fuzz) soft.push(indexed(fuzzOf(skin, c.fuzz, seed, c.eyes ? eyes.map((e) => ({ p: e.p, r: c.eyes!.r * 1.9 })) : [])));

  const bones = Array.from({ length: sk.nodes.length + eyes.length }, () => new THREE.Bone());
  const skeleton = new THREE.Skeleton(bones);
  skeleton.computeBoneTexture();
  // 骨頭的轉、移自己算好直接寫進去（下面的 pose），不用 three 的骨頭樹
  skeleton.update = () => undefined;
  const ball = new THREE.Sphere(new THREE.Vector3(0, sk.height / 2, 0), (sk.reach + sk.height) * 1.1);
  const geos: THREE.BufferGeometry[] = [];
  const addMesh = (geo: THREE.BufferGeometry, m: THREE.Material): void => {
    const x = new THREE.SkinnedMesh(geo, m);
    x.bindMode = THREE.DetachedBindMode;
    x.bind(skeleton, new THREE.Matrix4());
    x.boundingSphere = ball;
    x.receiveShadow = true;
    x.userData.noCut = true;
    geos.push(geo);
    body.add(x);
  };
  const glow = { value: 0 };
  const skinMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  skinMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSelf: h.self, uGlow: glow });
    // 邊緣亮一點點：看起來軟軟的
    sh.fragmentShader = `uniform float uSelf;\nuniform float uGlow;\n${sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
  float rim = 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
  totalEmissiveRadiance += diffuseColor.rgb * ( uSelf * ( 0.8 + 1.1 * rim * rim ) + uGlow * ( 0.28 + 0.75 * rim ) );`,
    )}`;
  };
  skinMat.customProgramCacheKey = () => 'woof-creature';
  addMesh(mergeGeometries(soft)!, skinMat);
  for (const x of soft) x.dispose();

  // ---- 身上長的東西：一種材質一份
  const byMat = new Map<BuildMat, THREE.BufferGeometry[]>();
  expandParts(c.on ?? []).forEach((q, i) => {
    const { to, mirror } = c.on![q.part];
    for (const s of mirror ? [1, -1] : [1])
      for (const { mat, geo } of h.bake(q, i + 900)) {
        const x = bind(s < 0 ? flipX(geo) : geo, node(to, s < 0));
        byMat.set(mat, [...(byMat.get(mat) ?? []), x]);
      }
  });
  for (const [mat, list] of byMat) {
    addMesh(mergeGeometries(list)!, h.mat(mat));
    for (const x of list) x.dispose();
  }

  // ---- 腳下的影子
  const shadeMat = new THREE.MeshBasicMaterial({ map: shadeTex(), transparent: true, depthWrite: false, opacity: 0.4 });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadeMat);
  shadow.userData.noCut = true;
  const [sw, sl] = [sk.half * 2 * 1.7, (sk.front - sk.back) * 1.3];
  body.add(shadow);

  let rigid: Mat[] = [];
  let [z, slope, see, look, joy] = [NaN, 0, 0, [0, 0], 0];
  let lying = 0;
  let spot = { p: tour.pts[0], yaw: tour.yaw[0] };
  /** 擋路的前面算到頭（不會走進牠的頭裡） */
  const nose = Math.max(sk.front * 0.95, ...sk.nodes.filter((q) => q.role === 'head').map((q) => q.p[1] + q.r * 0.6));
  /** 頭的中間（站著的時候） */
  const head = [...sk.nodes].reverse().find((q) => q.role === 'head') ?? sk.nodes[0];
  return {
    root,
    pet: () => void (joy = 3.2),
    where: () => {
      if (!Number.isFinite(z)) return null;
      // 跟 body() 擋路的範圍一樣：左右 half×0.85、前後 back×0.95 到 nose
      const [cs, sn] = [Math.cos(spot.yaw), Math.sin(spot.yaw)];
      const on = (y: number): [number, number] => [spot.p[0] + y * sn, spot.p[1] + y * cs];
      return { p: [spot.p[0], spot.p[1]], head: z + head.p[2], tail: on(sk.back * 0.95), nose: on(nose), w: sk.half * 0.85 };
    },
    pose({ ms, dt, you, night, still }) {
      const now: Now = still ? { s: 0, go: 0, graze: 0, idle: 0, lie: still === 'sleep' ? 1 : 0, sleep: still === 'sleep' ? 1 : 0 } : nowOf(c, tour, ms);
      const t = (ms % 86_400_000) / 1000 + seed * 7.3;
      spot = along(tour, now.s);
      const [cs, sn] = [Math.cos(spot.yaw), Math.sin(spot.yaw)];
      /** 生物自己的座標 ↔ 從 at 算的 */
      const out = (x: number, y: number): [number, number] => [spot.p[0] + x * cs + y * sn, spot.p[1] - x * sn + y * cs];
      const into = (x: number, y: number): [number, number] => [(x - spot.p[0]) * cs - (y - spot.p[1]) * sn, (x - spot.p[0]) * sn + (y - spot.p[1]) * cs];
      // 地面：前後各量一點，身體跟著斜
      const d = Math.max(0.3, sk.len * 0.6);
      const [zf, zb] = [h.floor(...out(0, d / 2)), h.floor(...out(0, -d / 2))];
      const soon = Number.isFinite(z) && !still ? 1 - Math.exp(-dt * 6) : 1;
      z = Number.isFinite(z) ? z + ((zf + zb) / 2 - z) * soon : (zf + zb) / 2;
      slope += (clamp(Math.atan2(zf - zb, d), -0.4, 0.4) - slope) * soon;
      const feet = feetOf(sk, tour, now).map((f): V3 => [...into(...f.p), h.floor(...f.p) - z + f.lift]);
      // 看你：頭轉得到的地方才看；睡著的要靠近一點才會醒
      joy = still ? 0 : Math.max(0, joy - dt);
      let want = 0;
      if (you && !still) {
        const [x, y] = into(you[0], you[1]);
        const far = Math.hypot(x - head.p[0], y - head.p[1]);
        const turn = Math.atan2(x - head.p[0], y - head.p[1]);
        const range = (now.sleep > 0.5 ? SEE_M * 0.6 : SEE_M) + sk.len * 0.7 + (joy ? 6 : 0);
        want = far < range && far > 0.2 && Math.abs(turn) < 2.1 ? 1 : 0;
        if (want) {
          const k = see < 0.05 ? 1 : 1 - Math.exp(-dt * 5);
          look[0] += (clamp(turn, -NECK, NECK) - look[0]) * k;
          look[1] += (clamp(Math.atan2(you[2] - z - head.p[2], far) * 0.8, -0.5, 0.65) - look[1]) * k;
        }
      }
      see = still ? 0 : see + (want - see) * (1 - Math.exp(-dt * (now.sleep > 0.5 ? 1.2 : 2.6)));
      lying = now.lie;
      const lead = tour.length ? along(tour, now.s + sk.len * 0.5 + 0.5).yaw - spot.yaw : 0;
      const pose = poseOf(sk, reach, { t, now, stride, lead, feet, slope, look: { yaw: look[0], up: look[1], k: see }, happy: Math.min(1, joy) });
      rigid = pose.rigid;
      const m = skeleton.boneMatrices as Float32Array;
      const write = (i: number, r: Mat): void => m.set([r[0], r[6], -r[3], 0, r[2], r[8], -r[5], 0, -r[1], -r[7], r[4], 0, r[9], r[11], -r[10], 1], i * 16);
      pose.skin.forEach((r, i) => write(i, r));
      eyes.forEach((e, i) => {
        // 閉起來：壓成一條線
        const k = 1 - 0.9 * pose.shut;
        const r = rigid[e.node];
        const q = applyMat(r, e.p);
        const s = [r[0], r[1], r[2] * k, r[3], r[4], r[5] * k, r[6], r[7], r[8] * k];
        write(sk.nodes.length + i, [...s, q[0] - (s[0] * e.p[0] + s[1] * e.p[1] + s[2] * e.p[2]), q[1] - (s[3] * e.p[0] + s[4] * e.p[1] + s[5] * e.p[2]), q[2] - (s[6] * e.p[0] + s[7] * e.p[1] + s[8] * e.p[2])]);
      });
      if (skeleton.boneTexture) skeleton.boneTexture.needsUpdate = true;
      body.position.set(spot.p[0], z, -spot.p[1]);
      body.rotation.y = -spot.yaw;
      // 影子：趴著的實一點，飄著的、晚上的淡一點
      const high = sk.clear * (1 - lying);
      shadeMat.opacity = (0.62 - 0.28 * night) / (1 + high * 0.9);
      shadow.scale.set(sw * (1 + high * 0.15), 1, sl * (1 + high * 0.1));
      shadow.position.set(0, 0.035, -(sk.front + sk.back) / 2);
      shadow.rotation.x = slope;
      glow.value = (c.glow ?? 0) * (0.1 + 0.95 * night);
    },
    hit(r) {
      if (!rigid.length) return null;
      body.updateWorldMatrix(true, false);
      const local = r.clone().applyMatrix4(body.matrixWorld.clone().invert());
      const v = new THREE.Vector3();
      const s = new THREE.Sphere();
      let best: number | null = null;
      sk.nodes.forEach((q, i) => {
        const up = sk.nodes[q.parent];
        for (const k of up ? [0, 0.5] : [0]) {
          const at = up && k ? (q.p.map((x, j) => x + (up.p[j] - x) * k) as V3) : q.p;
          const w = applyMat(rigid[i], at);
          s.set(new THREE.Vector3(w[0], w[2], -w[1]), Math.max(0.06, up && k ? (q.r + Math.min(up.r, q.r * 1.3)) / 2 : q.r) * 1.08);
          if (!local.intersectSphere(s, v)) continue;
          const d = v.distanceTo(local.origin);
          if (best === null || d < best) best = d;
        }
      });
      return best;
    },
    body(x, y) {
      const [cs, sn] = [Math.cos(spot.yaw), Math.sin(spot.yaw)];
      const [dx, dy] = [x - spot.p[0], y - spot.p[1]];
      const [a, b] = [dx * cs - dy * sn, dx * sn + dy * cs];
      if (Math.abs(a) > sk.half * 0.85 || b < sk.back * 0.95 || b > nose) return null;
      const lo = (Number.isFinite(z) ? z : 0) + sk.clear * (1 - lying) * 0.9;
      // 頂算高一點：才不會走過去時把你頂到背上
      return [lo, Math.max(lo + 1.6, (Number.isFinite(z) ? z : 0) + sk.height)];
    },
    dispose() {
      for (const x of geos) x.dispose();
      shadow.geometry.dispose();
      shadeMat.dispose();
      skinMat.dispose();
      skeleton.dispose();
    },
  };
}
