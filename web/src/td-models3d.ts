/**
 * 「守住果菜市場」的模型（2027-01-01）：蔬果小隊（蕃薯、洋蔥、辣椒、高麗菜，都有臉）、話術（大聲公、紙團、布條、氣球；不是人、不寫哪一家）、
 * 小法、事實卡片、市場門口的菜攤、街道和房子。都是程式畫的玩具，要可愛、不可怕；打掉的話術變成回收紙。
 * three.js 座標是 (東, 高, -北)；模型的臉朝 +z（鏡頭在南邊），腳底在 y = 0，一格大約一公尺（放大了畫，手機上才看得到）
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FoeKind, Veg } from './td-sim';

type V3 = [number, number, number];
interface Put {
  at?: V3;
  rot?: V3;
  scale?: V3 | number;
}
/** 塗上顏色、擺好位置的一塊 */
function part(g: THREE.BufferGeometry, color: string, o: Put = {}): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo !== g) g.dispose();
  geo.deleteAttribute('uv');
  const s = typeof o.scale === 'number' ? ([o.scale, o.scale, o.scale] as V3) : (o.scale ?? [1, 1, 1]);
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...(o.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot ?? [0, 0, 0]))), new THREE.Vector3(...s)));
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const cs = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cs.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  return geo;
}
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(list)!;
  for (const x of list) x.dispose();
  return g;
}
const ball = (r: number, w = 16, h = 12): THREE.SphereGeometry => new THREE.SphereGeometry(r, w, h);
const tube = (a: number, b: number, h: number, n = 12): THREE.CylinderGeometry => new THREE.CylinderGeometry(a, b, h, n);
const box = (x: number, y: number, z: number): THREE.BoxGeometry => new THREE.BoxGeometry(x, y, z);

const INK = '#2b2230';
/** 一張臉：兩顆圓眼睛（有亮點）、腮紅、嘴巴；r 是臉在多遠的前面 */
function face(y: number, z: number, k = 1, o: { mouth?: 'smile' | 'o' | 'grr'; gap?: number } = {}): THREE.BufferGeometry[] {
  const gap = (o.gap ?? 1.25) * k;
  const list: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1])
    list.push(
      part(ball(0.52 * k, 12, 10), INK, { at: [s * gap, y, z], scale: [0.85, 1.1, 0.5] }),
      part(ball(0.19 * k, 8, 6), '#ffffff', { at: [s * gap - 0.16 * k, y + 0.22 * k, z + 0.24 * k] }),
      part(ball(0.46 * k, 10, 8), '#ff9d9d', { at: [s * (gap + 0.85 * k), y - 0.72 * k, z - 0.22 * k], scale: [1, 0.6, 0.35] }),
    );
  if (o.mouth === 'o') list.push(part(ball(0.34 * k, 10, 8), '#8c2f39', { at: [0, y - 0.85 * k, z + 0.04 * k], scale: [0.9, 1.1, 0.5] }));
  else list.push(part(new THREE.TorusGeometry(0.42 * k, 0.11 * k, 6, 12, Math.PI), INK, { at: [0, y - (o.mouth === 'grr' ? 0.95 : 0.55) * k, z + 0.1 * k], rot: [0, 0, o.mouth === 'grr' ? 0 : Math.PI] }));
  if (o.mouth === 'grr') for (const s of [-1, 1]) list.push(part(box(0.95 * k, 0.2 * k, 0.2 * k), INK, { at: [s * gap, y + 0.82 * k, z], rot: [0, 0, s * 0.38] }));
  return list;
}
/** 升級的樣子：第二級綁頭帶、第三級戴斗笠（頭頂在 y、多寬） */
function gear(level: number, y: number, r: number): THREE.BufferGeometry[] {
  if (level === 1)
    return [part(new THREE.TorusGeometry(r, 0.32, 8, 28), '#ffffff', { at: [0, y - 0.9, 0], rot: [Math.PI / 2, 0, 0] }), part(ball(0.5, 10, 8), '#e5484d', { at: [0, y - 0.9, r + 0.1], scale: [1, 1, 0.45] })];
  if (level === 2)
    return [
      // 往後戴一點，從上面看才看得到臉
      part(new THREE.ConeGeometry(r * 1.5, 2, 24), '#ecc777', { at: [0, y + 0.7, -0.95], rot: [-0.5, 0, 0] }),
      part(new THREE.TorusGeometry(r * 1.47, 0.16, 6, 28), '#b98a3e', { at: [0, y - 0.18, -0.47], rot: [Math.PI / 2 - 0.5, 0, 0] }),
      part(new THREE.TorusGeometry(r * 0.8, 0.12, 6, 24), '#b98a3e', { at: [0, y + 0.72, -0.96], rot: [Math.PI / 2 - 0.5, 0, 0] }),
    ];
  return [];
}
const leaf = (at: V3, rot: V3, k: number, color: string): THREE.BufferGeometry => part(ball(1, 10, 8), color, { at, rot, scale: [0.42 * k, 1.15 * k, 0.2 * k] });

/** 蔬果：level 0～2。大約 8 格高 */
export function vegGeometry(veg: Veg, level: number): THREE.BufferGeometry {
  const k = 1 + level * 0.1;
  const list: THREE.BufferGeometry[] = [];
  if (veg === 'potato') {
    list.push(
      part(ball(2.5, 20, 16), '#b4517a', { at: [0, 3.5, 0], scale: [1, 1.36, 0.95] }),
      part(ball(1.1), '#a34269', { at: [0, 6.5, 0], scale: [1, 0.9, 1] }),
      // 皮上的小坑
      ...([[-1.7, 4.9, 1.35], [1.85, 2.7, 1.25], [-1.5, 1.7, 1.3]] as V3[]).map((at) => part(box(0.75, 0.13, 0.13), '#8d3357', { at, rot: [0, at[0] * 0.3, 0.3] })),
      ...face(4.1, 2.18),
    );
    if (level < 2) list.push(leaf([-0.6, 7.9, 0], [0, 0, 0.6], 1, '#5fae4b'), leaf([0.65, 7.9, 0], [0, 0, -0.6], 1, '#74c25c'));
    // 手上的小蕃薯
    list.push(part(ball(0.85, 12, 10), '#e8954a', { at: [2.9, 3.2, 1.2], scale: [1, 1.2, 1] }), part(ball(0.5), '#b4517a', { at: [2.35, 3, 0.9] }), part(ball(0.5), '#b4517a', { at: [-2.45, 2.9, 0.9] }));
    list.push(...gear(level, 6.6, 1.75));
  } else if (veg === 'onion') {
    list.push(
      part(ball(2.85, 22, 16), '#e9b765', { at: [0, 2.9, 0], scale: [1.06, 0.97, 1.02] }),
      part(new THREE.ConeGeometry(1.15, 2.2, 16), '#dca34e', { at: [0, 6.1, 0] }),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => part(new THREE.TorusGeometry(2.88, 0.07, 4, 24, Math.PI), '#cf9440', { at: [0, 2.9, 0], rot: [0, (i * Math.PI) / 8 + 0.2, Math.PI / 2], scale: [0.97, 1.05, 1] })),
      ...face(3.3, 2.72, 1, { mouth: 'o' }),
      // 眼角一滴眼淚
      part(ball(0.32, 8, 8), '#7cc8f5', { at: [-2, 2.35, 2.35], scale: [0.8, 1.25, 0.6] }),
    );
    if (level < 2) list.push(part(tube(0.16, 0.24, 1.3, 6), '#8fbf55', { at: [0.25, 7.5, 0], rot: [0, 0, -0.3] }), part(tube(0.14, 0.22, 1.1, 6), '#6fae45', { at: [-0.25, 7.4, 0], rot: [0, 0, 0.35] }));
    list.push(...gear(level, 5.7, 1.9));
  } else if (veg === 'chili') {
    list.push(
      part(new THREE.CapsuleGeometry(1.75, 2.6, 8, 18), '#e23b2e', { at: [0, 3.9, 0] }),
      part(new THREE.ConeGeometry(1.5, 2.8, 16), '#e23b2e', { at: [0.35, 1.2, 0], rot: [0, 0, Math.PI + 0.2] }),
      part(ball(1.5, 16, 10), '#4f9d3f', { at: [0, 6.25, 0], scale: [1.08, 0.55, 1.08] }),
      ...face(4.5, 1.66, 0.94, { mouth: 'grr', gap: 1 }),
      part(ball(0.55), '#e23b2e', { at: [2.05, 3.5, 0.6] }),
      part(ball(0.55), '#e23b2e', { at: [-2.05, 3.5, 0.6] }),
    );
    if (level < 2) list.push(part(tube(0.24, 0.34, 1.7, 8), '#4f9d3f', { at: [0.25, 7.3, 0], rot: [0, 0, -0.35] }));
    list.push(...gear(level, 6.5, 1.6));
  } else {
    // 高麗菜：矮胖，一層一層葉子，兩手張開擋著
    const green = ['#a9d977', '#9bcf68', '#8cc25b'][level];
    list.push(part(ball(3.1, 22, 16), green, { at: [0, 2.9, 0], scale: [1.08, 0.94, 0.95] }));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.45;
      // 臉前面不要蓋住
      if (Math.cos(a) > 0.75) continue;
      list.push(part(ball(1.9, 12, 10), i % 2 ? '#7cb850' : '#6aa844', { at: [Math.sin(a) * 2.35, 1.9, Math.cos(a) * 2.1], rot: [0.25 * Math.cos(a), a, 0], scale: [1, 1.15, 0.35] }));
    }
    list.push(
      part(ball(1.2, 12, 8), '#c8ec9c', { at: [0.3, 5.5, 0], scale: [1.5, 0.4, 1.2] }),
      ...face(3.4, 2.85, 1, { mouth: level ? 'grr' : 'smile' }),
      part(ball(0.7), '#8cc25b', { at: [3.5, 3.4, 0.8] }),
      part(ball(0.7), '#8cc25b', { at: [-3.5, 3.4, 0.8] }),
    );
    list.push(...gear(level, 5.6, 2));
  }
  const g = join(list);
  g.scale(k, k, k);
  return g;
}

/** 皺皺的紙團 */
function crumple(r: number, color: string, at: V3, seed = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // 同一個頂點在每個面都要一樣：照座標算
    const q = Math.sin(p.getX(i) * 12.9 * seed + p.getY(i) * 78.2 + p.getZ(i) * 37.7) * 43758.5;
    const s = 0.84 + (q - Math.floor(q)) * 0.3;
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  g.computeVertexNormals();
  return part(g, color, { at });
}
/** 話術：都不是人，有兩隻小腳（氣球沒有） */
export function foeGeometry(kind: FoeKind): THREE.BufferGeometry {
  const feet = (x: number, z: number, k = 1): THREE.BufferGeometry[] => [-1, 1].map((s) => part(ball(0.62 * k, 10, 8), '#4a4650', { at: [s * x, 0.45 * k, z], scale: [0.9, 0.7, 1.3] }));
  const horn = (red: string, k: number): THREE.BufferGeometry[] => [
    // 喇叭斜斜朝前：看得到喇叭身體，才不會只看到圓圓的喇叭口；口是深色的，臉在裡面
    ...[
      part(tube(2.6, 0.9, 4.8, 22), '#f5f1e8', { at: [0, 3.7, 0.4], rot: [Math.PI / 2, 0, 0] }),
      part(tube(2.05, 1.72, 0.9, 22), red, { at: [0, 3.7, 0.9], rot: [Math.PI / 2, 0, 0] }),
      part(new THREE.TorusGeometry(2.6, 0.32, 8, 28), red, { at: [0, 3.7, 2.8] }),
      part(new THREE.CircleGeometry(2.5, 24), '#6e2f38', { at: [0, 3.7, 2.84] }),
      ...[-1, 1].flatMap((s) => [part(ball(0.66, 12, 10), '#ffffff', { at: [s * 0.95, 4.2, 2.9], scale: [1, 1.1, 0.5] }), part(ball(0.33, 10, 8), INK, { at: [s * 0.9, 4.15, 3.2], scale: [1, 1.1, 0.5] })]),
      part(ball(0.62, 12, 10), '#ff9aa2', { at: [0, 2.6, 2.86], scale: [1.25, 0.8, 0.3] }),
      part(tube(1.15, 1.15, 1.8, 16), red, { at: [0, 3.7, -2.7], rot: [Math.PI / 2, 0, 0] }),
      part(box(0.6, 2, 0.8), '#6b6570', { at: [0, 1.9, -1] }),
    ].map((g) => g.rotateY(0.62)),
    ...feet(0.9, 0, k),
  ];
  if (kind === 'horn') return join(horn('#e25545', 1));
  if (kind === 'boss')
    return join([
      ...horn('#b8324a', 1.1),
      // 更大、多一圈、兩邊各一支小喇叭
      part(new THREE.TorusGeometry(2.05, 0.2, 8, 28), '#ffd45e', { at: [0, 3.7, 2.5] }),
      ...[-1, 1].flatMap((s) => [part(tube(1, 0.4, 1.8, 14), '#f5f1e8', { at: [s * 2.6, 5.6, 0.2], rot: [Math.PI / 2, 0, -s * 0.25] }), part(new THREE.TorusGeometry(1, 0.16, 6, 20), '#b8324a', { at: [s * 2.6, 5.6, 1.1] })]),
    ]);
  if (kind === 'paper')
    return join([
      crumple(1.9, '#f7f5ef', [0, 2.3, 0]),
      ...[[-0.5, 3.2, 0.25], [0.35, 1.3, -0.2], [0.6, 2.9, 0.1]].map(([x, y, r]) => part(box(1.1, 0.16, 0.16), '#b9b5ac', { at: [x, y, 1.62], rot: [0, 0, r] })),
      ...[-1, 1].map((s) => part(ball(0.36, 10, 8), INK, { at: [s * 0.62, 2.45, 1.78], scale: [0.85, 1.15, 0.5] })),
      ...feet(0.75, 0.2, 0.8),
    ]);
  if (kind === 'banner') {
    // 一條紅布，兩根竿子；上面是看不懂的白線（不寫字）
    const cloth = new THREE.PlaneGeometry(8.4, 2.9, 14, 1);
    const p = cloth.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 1.15) * 0.35);
    cloth.computeVertexNormals();
    const back = cloth.clone().rotateY(Math.PI);
    return join([
      part(cloth, '#d8413c', { at: [0, 4.9, 0.1] }),
      part(back, '#b5322f', { at: [0, 4.9, 0.02] }),
      ...[-2.9, -1.75, -0.6, 0.6, 1.75, 2.9].map((x, i) => part(box(0.75, [0.95, 1.3, 0.7, 1.2, 0.85, 1.25][i], 0.1), '#fff3e2', { at: [x, 4.9, 0.42 + Math.sin(x * 1.15) * 0.32] })),
      ...[-1, 1].flatMap((s) => [
        part(tube(0.2, 0.2, 6.2, 8), '#c79a58', { at: [s * 4.25, 3.4, 0] }),
        part(ball(0.62, 10, 8), '#4a4650', { at: [s * 4.25, 0.45, 0.2], scale: [0.9, 0.7, 1.3] }),
        part(ball(0.55, 10, 8), '#ffffff', { at: [s * 4.25, 6.9, 0.1] }),
        part(ball(0.26, 8, 6), INK, { at: [s * 4.25, 6.95, 0.55] }),
      ]),
    ]);
  }
  // 氣球：下面掛一卷紙
  return join([
    part(ball(2.5, 20, 16), '#f2636b', { at: [0, 6.4, 0], scale: [1, 1.15, 1] }),
    part(ball(0.7, 10, 8), '#ffb9bb', { at: [-0.95, 7.6, 1.85], scale: [0.8, 1.1, 0.35], rot: [0, 0, 0.5] }),
    part(new THREE.ConeGeometry(0.5, 0.6, 8), '#d9444d', { at: [0, 3.35, 0] }),
    part(tube(0.07, 0.07, 2.3, 5), '#7a6f6a', { at: [0, 2, 0] }),
    part(tube(0.62, 0.62, 2.6, 12), '#f7f5ef', { at: [0, 0.8, 0], rot: [0, 0, Math.PI / 2] }),
    ...[-1, 1].map((s) => part(ball(0.4, 10, 8), INK, { at: [s * 0.8, 6.5, 2.36], scale: [0.85, 1.15, 0.5] })),
  ]);
}

/** 小法：白白蓬蓬的瑪爾濟斯（不穿衣服、眼睛圓圓的）；腳分開做，跑的時候會動 */
export function pupGeometry(): { body: THREE.BufferGeometry; leg: THREE.BufferGeometry } {
  const W = '#fffdf8';
  const C = '#f3e7d3';
  const fluff = (at: V3, r: number, c = W): THREE.BufferGeometry => part(new THREE.IcosahedronGeometry(r, 1), c, { at });
  return {
    body: join([
      fluff([0, 2.5, 0.2], 1.6), fluff([0, 2.45, -1.3], 1.55), fluff([0, 2.9, 1.1], 1.25), fluff([0.7, 2, -0.5], 1), fluff([-0.7, 2, -0.5], 1),
      // 頭、垂下來的耳朵、嘴巴
      fluff([0, 4.5, 2], 1.5), fluff([0, 5.5, 1.8], 0.8), fluff([0, 3.95, 3], 0.82),
      ...[-1, 1].flatMap((s) => [part(ball(0.72, 10, 8), C, { at: [s * 1.5, 4.1, 1.8], scale: [0.55, 1.5, 0.8], rot: [0, 0, s * 0.16] }), part(ball(0.29, 10, 8), '#221a1e', { at: [s * 0.62, 4.75, 3.28] }), part(ball(0.09, 6, 5), '#ffffff', { at: [s * 0.62 - 0.07, 4.87, 3.54] })]),
      part(ball(0.31, 10, 8), '#221a1e', { at: [0, 4.3, 3.78], scale: [1.15, 0.85, 0.8] }),
      part(ball(0.24, 8, 6), '#f08a94', { at: [0, 3.6, 3.66], scale: [1, 1.2, 0.6] }),
      // 翹起來的尾巴
      fluff([0, 3.9, -2.5], 0.78), fluff([0, 4.7, -2.3], 0.62),
    ]),
    leg: part(new THREE.CapsuleGeometry(0.48, 0.9, 4, 8), W, { at: [0, -0.6, 0] }),
  };
}

/** 事實卡片：黃色的牌子、放大鏡 */
export const cardGeometry = (): THREE.BufferGeometry =>
  join([
    part(box(5, 6.4, 0.5), '#ffd45e', { at: [0, 4.4, 0] }),
    part(box(4.3, 5.7, 0.54), '#fffaf0', { at: [0, 4.4, 0] }),
    ...[-1, 1].flatMap((s) => [
      part(new THREE.TorusGeometry(1.05, 0.26, 8, 24), '#2c6e9b', { at: [-0.25, 5, s * 0.36] }),
      part(box(1.35, 0.4, 0.2), '#2c6e9b', { at: [0.95, 3.85, s * 0.36], rot: [0, 0, -0.8] }),
      part(box(2.9, 0.3, 0.12), '#c9c2b2', { at: [0, 2.6, s * 0.34] }),
    ]),
  ]);
/** 打掉的話術變成一疊回收紙 */
export const recycledGeometry = (): THREE.BufferGeometry =>
  join([0, 1, 2].map((i) => part(box(2.6 - i * 0.15, 0.36, 1.9), ['#7cc06a', '#eaf5dc', '#9ad487'][i], { at: [0, 0.2 + i * 0.37, 0], rot: [0, i * 0.3, 0] })));

/** 一個菜攤：桌子、條紋棚子、幾堆菜 */
export function stallGeometry(i: number): THREE.BufferGeometry {
  const stripe = ['#e5604d', '#3f9b6d', '#3b7cb8'][i % 3];
  const list = [part(box(8.4, 2.6, 4.6), '#c99a63', { at: [0, 1.3, 0] }), ...[-1, 1].map((s) => part(tube(0.2, 0.2, 8, 6), '#8f6b43', { at: [s * 3.9, 4, 1.9] }))];
  for (let k = 0; k < 6; k++) list.push(part(box(1.45, 0.3, 6.4), k % 2 ? '#fffaf0' : stripe, { at: [-3.62 + k * 1.45, 7.7, 0.5], rot: [0.28, 0, 0] }));
  const goods = [['#f08a3c', '#f2c14b'], ['#d9453d', '#7fbf4f'], ['#8c5aa8', '#8fd06a']][i % 3];
  for (let k = 0; k < 8; k++) list.push(part(ball(0.8, 8, 6), goods[k % 2], { at: [-3 + (k % 4) * 2, 3, k < 4 ? 0.9 : -0.9] }));
  return join(list);
}

/** 房子、路：土黃、粉色、淺藍的積木；lift 是樓高縮成幾成 */
export interface TdMap {
  /** b 裡面第幾棟是市場 */
  market: number;
  b: number[][];
  r: number[][];
}
const WALLS = ['#e7d3bd', '#dfc9c3', '#cfd8d3', '#d8d3e0', '#e9dcc0', '#c9d6df'];
export function townGeometry(map: TdMap, lift: number): { town: THREE.BufferGeometry; roads: THREE.BufferGeometry } {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const tri = (a: V3, b: V3, c: V3, n: V3, cc: THREE.Color): void => {
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      nor.push(...n);
      col.push(cc.r, cc.g, cc.b);
    }
  };
  map.b.forEach((f, i) => {
    const h = f[0] * lift;
    const ring: Array<[number, number]> = [];
    for (let k = 1; k < f.length; k += 2) ring.push([f[k], f[k + 1]]);
    const market = i === map.market;
    const wall = new THREE.Color(market ? '#f1e4c8' : WALLS[(i * 7) % WALLS.length]);
    const roof = market ? new THREE.Color('#79b48b') : wall.clone().lerp(new THREE.Color('#ffffff'), 0.38);
    // 方向不一定：算面積決定哪邊是外面
    const area = ring.reduce((s, p, k) => s + p[0] * ring[(k + 1) % ring.length][1] - ring[(k + 1) % ring.length][0] * p[1], 0);
    if (area < 0) ring.reverse();
    for (let k = 0; k < ring.length; k++) {
      const [a, b] = [ring[k], ring[(k + 1) % ring.length]];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n: V3 = [(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L];
      const [A, B, C, D]: V3[] = [[a[0], 0, -a[1]], [b[0], 0, -b[1]], [b[0], h, -b[1]], [a[0], h, -a[1]]];
      tri(A, B, C, n, wall);
      tri(A, C, D, n, wall);
    }
    const shape = ring.map(([x, y]) => new THREE.Vector2(x, y));
    for (const t of THREE.ShapeUtils.triangulateShape(shape, [])) {
      const [a, b, c] = t.map((k): V3 => [ring[k][0], h, -ring[k][1]]);
      tri(a, b, c, [0, 1, 0], roof);
    }
  });
  const town = new THREE.BufferGeometry();
  town.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  town.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  town.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return { town, roads: ribbons(map.r.map((f) => ({ w: Math.max(6, f[0] * 1.15), p: f.slice(1) })), 0.06) };
}
/** 平平的一條條帶子，轉角、兩頭圓的 */
export function ribbons(list: Array<{ w: number; p: number[] }>, y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const { w, p } of list) {
    for (let i = 0; i < p.length; i += 2) {
      const [x, z] = [p[i], -p[i + 1]];
      for (let k = 0; k < 10; k++) {
        const [a, b] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
        pos.push(x, y, z, x + (Math.sin(a) * w) / 2, y, z + (Math.cos(a) * w) / 2, x + (Math.sin(b) * w) / 2, y, z + (Math.cos(b) * w) / 2);
      }
      if (i + 3 >= p.length) continue;
      const [x2, z2] = [p[i + 2], -p[i + 3]];
      const L = Math.hypot(x2 - x, z2 - z) || 1;
      const [nx, nz] = [((z2 - z) / L) * (w / 2), (-(x2 - x) / L) * (w / 2)];
      pos.push(x + nx, y, z + nz, x - nx, y, z - nz, x2 - nx, y, z2 - nz, x + nx, y, z + nz, x2 - nx, y, z2 - nz, x2 + nx, y, z2 + nz);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}
