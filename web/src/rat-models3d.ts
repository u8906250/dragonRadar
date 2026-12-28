/**
 * 滅鼠行動的模型（2026-12-28）：老鼠（溝鼠灰褐、屋頂鼠深一點耳朵大）、鼠洞、垃圾、牆上的水管、施工圍欄、水槍、網子、籠子。
 * 都是程式畫的；要可愛、不可怕、沒有血：打中「噗」一聲，老鼠坐進籠子裡。
 * three.js 座標是 (東, 高, -北)
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RatKind } from './rat-sim';

const col = (hex: string): THREE.Color => new THREE.Color(hex);
/** 塗上顏色、擺好位置的一塊；swing：跑的時候前後擺（腳：1 或 -1）、tail：越後面越會甩（0～1） */
function part(g: THREE.BufferGeometry, color: string, o: { at?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number]; swing?: number; tail?: (z: number) => number } = {}): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...(o.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot ?? [0, 0, 0]))), new THREE.Vector3(...(o.scale ?? [1, 1, 1])));
  geo.applyMatrix4(m);
  const n = geo.getAttribute('position').count;
  const c = col(color);
  const cs = new Float32Array(n * 3);
  const sw = new Float32Array(n * 2);
  const p = geo.getAttribute('position');
  for (let i = 0; i < n; i++) {
    cs.set([c.r, c.g, c.b], i * 3);
    sw.set([o.swing ?? 0, o.tail ? o.tail(p.getZ(i)) : 0], i * 2);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  geo.setAttribute('aMove', new THREE.BufferAttribute(sw, 2));
  return geo;
}
/** 自己亮一點點（照自己的顏色）：晚上的巷子裡才看得清楚 */
const selfLit = (sh: { fragmentShader: string }, k: number): void => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * ${k.toFixed(2)};`);
};
/** 不會動的老鼠（籠子裡）、垃圾、圍欄這些的材質 */
export function plainMaterial(k = 0.2): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => selfLit(sh, k);
  m.customProgramCacheKey = () => `lit${k}`;
  return m;
}
const ball = (r: number, w = 12, h = 9): THREE.SphereGeometry => new THREE.SphereGeometry(r, w, h);

/** 一隻老鼠：頭朝 -z，腳底在 y = 0。比真的大一號，手機上才看得到 */
export function ratGeometry(kind: RatKind): THREE.BufferGeometry {
  const s = kind === 'sewer' ? { fur: '#a58a72', belly: '#dccab4', ear: '#f0b0a8', fat: 1.1, ears: 0.062 } : { fur: '#7d7d92', belly: '#c3c1cf', ear: '#eda3ad', fat: 0.92, ears: 0.082 };
  const list = [
    // 身體、屁股、頭、嘴巴
    part(ball(0.13), s.fur, { at: [0, 0.145, 0.06], scale: [0.95 * s.fat, 0.92 * s.fat, 1.35] }),
    part(ball(0.12), s.belly, { at: [0, 0.115, 0.05], scale: [0.86 * s.fat, 0.8 * s.fat, 1.25] }),
    part(ball(0.095), s.fur, { at: [0, 0.18, -0.145], scale: [1, 0.95, 1.15] }),
    part(new THREE.ConeGeometry(0.058, 0.12, 10), s.fur, { at: [0, 0.162, -0.255], rot: [-Math.PI / 2, 0, 0] }),
    part(ball(0.021, 8, 6), '#e8848c', { at: [0, 0.166, -0.318] }),
    // 尾巴：粉紅的，越後面越細
    ...[0, 1, 2, 3, 4].map((i) => part(new THREE.CylinderGeometry(0.018 - i * 0.003, 0.021 - i * 0.003, 0.1, 6), '#e3a59d', { at: [0, 0.1 - i * 0.012 + Math.max(0, i - 2) * 0.02, 0.25 + i * 0.088], rot: [Math.PI / 2, 0, 0], tail: (z) => Math.max(0, (z - 0.2) / 0.45) })),
  ];
  for (const sx of [-1, 1]) {
    list.push(
      part(ball(s.ears, 12, 8), s.fur, { at: [sx * 0.078, 0.265, -0.115], scale: [1, 1, 0.35] }),
      part(ball(s.ears * 0.72, 10, 7), s.ear, { at: [sx * 0.079, 0.264, -0.13], scale: [1, 1, 0.3] }),
      // 圓圓亮亮的眼睛
      part(ball(0.021, 8, 7), '#17151a', { at: [sx * 0.052, 0.205, -0.222] }),
      part(ball(0.0075, 6, 5), '#ffffff', { at: [sx * 0.056, 0.213, -0.239] }),
      // 前腳、後腳：對角的一起動
      part(ball(0.03, 8, 6), s.ear, { at: [sx * 0.07, 0.028, -0.07], scale: [0.9, 0.9, 1.5], swing: sx }),
      part(ball(0.036, 8, 6), s.ear, { at: [sx * 0.085, 0.03, 0.15], scale: [0.95, 0.85, 1.7], swing: -sx }),
    );
    for (const k of [-1, 0, 1]) list.push(part(new THREE.CylinderGeometry(0.0022, 0.0022, 0.1, 4), '#e9e2d8', { at: [sx * 0.075, 0.165 + k * 0.012, -0.275], rot: [0, 0, Math.PI / 2 + sx * k * 0.22] }));
  }
  const g = mergeGeometries(list)!;
  for (const x of list) x.dispose();
  return g;
}
/** 會跑的材質：每一隻自己的步伐（aRun：步伐的角度、擺多大） */
export function ratMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMove;\nattribute vec3 aRun;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float stepA = sin(aRun.x) * aRun.y;
transformed.z += aMove.x * stepA * 0.07;
transformed.y += max(0.0, aMove.x * cos(aRun.x)) * aRun.y * 0.03 + abs(sin(aRun.x)) * aRun.y * 0.016;
transformed.x += aMove.y * aMove.y * sin(aRun.x * 0.5 + position.z * 9.0) * 0.09;`,
      )
      // aRun.z：剛被水噴到，亮一下
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, vec3(0.75, 0.92, 1.0), aRun.z);');
    selfLit(sh, 0.32);
  };
  return m;
}

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [w, h];
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** 牆上的鼠洞（圓拱形，邊邊缺一點磚）；eyes：裡面兩顆眼睛 */
export const holeTex = (): THREE.CanvasTexture =>
  canvasTex(256, 224, (g) => {
    const arch = (m: number): void => {
      g.beginPath();
      g.moveTo(28 + m, 224);
      g.lineTo(28 + m, 118);
      g.bezierCurveTo(28 + m, 40 + m, 80, 14 + m, 128, 14 + m);
      g.bezierCurveTo(176, 14 + m, 228 - m, 40 + m, 228 - m, 118);
      g.lineTo(228 - m, 224);
      g.closePath();
    };
    g.fillStyle = '#c98f6b';
    arch(0);
    g.fill();
    g.strokeStyle = '#8b5a40';
    g.lineWidth = 5;
    arch(2);
    g.stroke();
    // 一塊塊磚
    for (let k = 0; k <= 8; k++) {
      const a = Math.PI + (k / 8) * Math.PI;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 74, 116 + Math.sin(a) * 74);
      g.lineTo(128 + Math.cos(a) * 102, 116 + Math.sin(a) * 102);
      g.stroke();
    }
    g.fillStyle = '#1c1416';
    arch(26);
    g.fill();
    for (const x of [104, 152]) {
      g.fillStyle = '#ffe9a8';
      g.beginPath();
      g.arc(x, 138, 12, 0, 7);
      g.fill();
      g.fillStyle = '#1c1416';
      g.beginPath();
      g.arc(x + 2, 140, 6, 0, 7);
      g.fill();
    }
  });
/** 封好的洞：鐵網塞滿、貼一張打勾 */
export const sealedTex = (): THREE.CanvasTexture =>
  canvasTex(256, 224, (g) => {
    g.beginPath();
    g.moveTo(28, 224);
    g.lineTo(28, 118);
    g.bezierCurveTo(28, 40, 80, 14, 128, 14);
    g.bezierCurveTo(176, 14, 228, 40, 228, 118);
    g.lineTo(228, 224);
    g.closePath();
    g.save();
    g.clip();
    g.fillStyle = '#4c535c';
    g.fillRect(0, 0, 256, 224);
    for (const [c, w, o] of [['#828b96', 5, 0], ['#c5ccd4', 2.5, -2]] as const) {
      g.strokeStyle = c;
      g.lineWidth = w;
      for (let k = -256; k < 512; k += 22) {
        g.beginPath();
        g.moveTo(k + o, 0);
        g.lineTo(k + 224 + o, 224);
        g.moveTo(k + o, 224);
        g.lineTo(k + 224 + o, 0);
        g.stroke();
      }
    }
    g.restore();
    g.fillStyle = '#2f9e5b';
    g.beginPath();
    g.arc(128, 124, 50, 0, 7);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 14;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(102, 126);
    g.lineTo(121, 145);
    g.lineTo(156, 104);
    g.stroke();
  });
/** 地上暖黃的光圈、煙、水花用的柔邊圓 */
export const softTex = (inner: string, outer: string, mid = 0.35): THREE.CanvasTexture =>
  canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, inner);
    r.addColorStop(mid, inner);
    r.addColorStop(1, outer);
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
export const netTex = (): THREE.CanvasTexture =>
  canvasTex(256, 256, (g) => {
    g.strokeStyle = '#f6f1e4';
    g.lineWidth = 5;
    for (let r = 24; r <= 122; r += 24) {
      g.beginPath();
      g.arc(128, 128, r, 0, 7);
      g.stroke();
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      g.beginPath();
      g.moveTo(128, 128);
      g.lineTo(128 + Math.cos(a) * 124, 128 + Math.sin(a) * 124);
      g.stroke();
    }
  });

const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);
const painted = (list: THREE.BufferGeometry[], lit = 0.2): THREE.Mesh => {
  const g = mergeGeometries(list)!;
  for (const x of list) x.dispose();
  g.deleteAttribute('aMove');
  return new THREE.Mesh(g, plainMaterial(lit));
};
/** 一堆垃圾：兩三包垃圾袋、紙箱、掉出來的香蕉皮、便當；牆在 -z 那邊 */
export function trashPile(seed: number): THREE.Mesh {
  const r = (k: number): number => ((Math.sin(seed * 12.9 + k * 78.2) * 43758.5) % 1 + 1) % 1;
  const bag = (x: number, z: number, s: number, c: string): THREE.BufferGeometry[] => [
    part(ball(0.3, 10, 8), c, { at: [x, 0.24 * s, z], scale: [s, s * 0.86, s] }),
    part(new THREE.ConeGeometry(0.09, 0.16, 8), c, { at: [x, 0.52 * s, z], scale: [s, s, s] }),
    part(new THREE.TorusGeometry(0.045, 0.014, 5, 10), '#f4efe6', { at: [x, 0.47 * s, z], rot: [Math.PI / 2, 0, 0], scale: [s, s, s] }),
  ];
  return painted([
    ...bag(-0.32, -0.12, 1.05, '#59637a'),
    ...bag(0.3, -0.16, 0.95, '#5d93cf'),
    ...bag(0.02 + r(1) * 0.1, 0.2, 0.78, '#59637a'),
    part(box(0.42, 0.3, 0.34), '#c79a63', { at: [0.72, 0.15, 0.02], rot: [0, 0.3 + r(2), 0] }),
    part(box(0.44, 0.02, 0.17), '#d8ae78', { at: [0.72, 0.31, 0.2], rot: [0.5, 0.3 + r(2), 0] }),
    // 香蕉皮、便當盒、一塊起司
    ...[0, 1, 2].map((k) => part(ball(0.075, 8, 5), '#f2c94c', { at: [-0.62 + Math.cos(k * 2.1) * 0.07, 0.02, 0.34 + Math.sin(k * 2.1) * 0.07], scale: [1.3, 0.3, 0.55], rot: [0, -k * 2.1, 0] })),
    part(box(0.28, 0.06, 0.2), '#efe6d3', { at: [0.32, 0.03, 0.5], rot: [0, 0.5, 0] }),
    part(ball(0.05, 7, 5), '#e07a3f', { at: [0.29, 0.07, 0.5], scale: [1, 0.6, 1] }),
    part(ball(0.045, 7, 5), '#6fae57', { at: [0.38, 0.07, 0.47], scale: [1, 0.6, 1] }),
  ]);
}
/** 收好的：一個蓋著蓋子的綠色垃圾桶 */
export const trashBin = (): THREE.Mesh =>
  painted([
    part(new THREE.CylinderGeometry(0.26, 0.21, 0.62, 16), '#3f8f63', { at: [0, 0.31, 0] }),
    part(new THREE.CylinderGeometry(0.285, 0.285, 0.07, 16), '#2f7450', { at: [0, 0.655, 0] }),
    part(ball(0.25, 14, 7), '#2f7450', { at: [0, 0.68, 0], scale: [1, 0.35, 1] }),
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), '#f4efe6', { at: [0, 0.78, 0], rot: [0, 0, Math.PI / 2] }),
  ]);
/** 圍欄：黃黑斜紋的板子、兩支腳 */
export function fence(len: number): THREE.Mesh {
  const n = Math.max(1, Math.round(len / 2.2));
  const w = len / n;
  const list: THREE.BufferGeometry[] = [];
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (k + 0.5) * w;
    for (const y of [0.95, 0.55]) {
      const m = 6;
      for (let q = 0; q < m; q++) list.push(part(box((w - 0.16) / m, 0.22, 0.05), q % 2 ? '#2a2a2e' : '#f5c53a', { at: [x - (w - 0.16) / 2 + ((q + 0.5) * (w - 0.16)) / m, y, 0] }));
    }
    for (const sx of [-1, 1]) list.push(part(box(0.07, 1.12, 0.07), '#b9bdc3', { at: [x + sx * (w / 2 - 0.1), 0.56, 0] }), part(box(0.09, 0.06, 0.5), '#8d9299', { at: [x + sx * (w / 2 - 0.1), 0.03, 0] }));
    list.push(part(ball(0.06, 8, 6), '#ff8a3c', { at: [x + (k % 2 ? 1 : -1) * (w / 2 - 0.1), 1.17, 0] }));
  }
  return painted(list, 0.25);
}
/** 牆上的水管：兩頭直的、上面橫的，接頭粗一點；座標是 [東, 北] */
export function pipe(a: [number, number], b: [number, number], n: [number, number], z: number): THREE.Mesh {
  const at = (p: [number, number], y: number): THREE.Vector3 => new THREE.Vector3(p[0] + n[0] * 0.14, y, -(p[1] + n[1] * 0.14));
  const list: THREE.BufferGeometry[] = [];
  const rod = (p: THREE.Vector3, q: THREE.Vector3, r: number, c: string): void => {
    const d = q.clone().sub(p);
    const g = part(new THREE.CylinderGeometry(r, r, d.length(), 10), c);
    g.applyMatrix4(new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)));
    list.push(g);
  };
  const top = z - 0.05;
  rod(at(a, 0), at(a, top), 0.055, '#9aa3ab');
  rod(at(b, 0), at(b, top), 0.055, '#9aa3ab');
  rod(at(a, top), at(b, top), 0.055, '#9aa3ab');
  const d = at(b, top).sub(at(a, top));
  for (const p of [at(a, top), at(b, top)]) {
    const g = part(ball(0.085, 10, 8), '#7f8890');
    g.translate(p.x, p.y, p.z);
    list.push(g);
  }
  for (let k = 1; k < 5; k++) {
    const p = at(a, top).addScaledVector(d, k / 5);
    const g = part(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 10), '#7f8890');
    g.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), new THREE.Vector3(1, 1, 1)));
    list.push(g);
  }
  return painted(list);
}
/** 牆上的燈：小小一盞、暖黃的（底下的光圈另外畫） */
export const wallLamp = (): THREE.Group => {
  const g = new THREE.Group();
  g.add(painted([part(box(0.1, 0.26, 0.08), '#50555c', { at: [0, 0, 0.04] }), part(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6), '#50555c', { at: [0, 0.08, 0.2], rot: [Math.PI / 2, 0, 0] }), part(new THREE.ConeGeometry(0.17, 0.14, 14, 1, true), '#3d6a52', { at: [0, 0.04, 0.36] })]));
  const bulb = new THREE.Mesh(ball(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a6 }));
  bulb.position.set(0, -0.01, 0.36);
  g.add(bulb);
  return g;
};

/** 手上的水槍：玩具的，綠色槍身、橘色槍口、上面透明的水箱；槍口朝 -z */
export function waterGun(): { group: THREE.Group; water: THREE.Mesh; muzzle: THREE.Object3D; net: THREE.Object3D } {
  const group = new THREE.Group();
  const body = painted([
    part(box(0.075, 0.095, 0.34), '#4fb36b', { at: [0, 0, -0.02] }),
    part(new THREE.CylinderGeometry(0.03, 0.036, 0.26, 14), '#3c9458', { at: [0, 0.012, -0.29], rot: [Math.PI / 2, 0, 0] }),
    part(new THREE.CylinderGeometry(0.042, 0.034, 0.07, 14), '#f28a2e', { at: [0, 0.012, -0.44], rot: [Math.PI / 2, 0, 0] }),
    part(box(0.05, 0.17, 0.07), '#f5c53a', { at: [0, -0.115, 0.09], rot: [0.28, 0, 0] }),
    part(new THREE.TorusGeometry(0.036, 0.008, 6, 14), '#f28a2e', { at: [0, -0.075, 0.015], rot: [0, Math.PI / 2, 0] }),
    // 下面的網槍筒
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 14), '#5a7fd0', { at: [0, -0.052, -0.24], rot: [Math.PI / 2, 0, 0] }),
    part(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 14), '#f4efe6', { at: [0, -0.052, -0.35], rot: [Math.PI / 2, 0, 0] }),
    // 手
    part(ball(0.052, 12, 9), '#f1c7a4', { at: [0.004, -0.12, 0.115], scale: [0.9, 1.05, 1.1] }),
    part(ball(0.05, 12, 9), '#f1c7a4', { at: [-0.012, -0.05, -0.17], scale: [1.05, 0.8, 1.2] }),
    part(new THREE.CylinderGeometry(0.05, 0.062, 0.34, 12), '#ea611d', { at: [0.045, -0.2, 0.29], rot: [1.15, 0, -0.18] }),
    part(new THREE.CylinderGeometry(0.047, 0.06, 0.36, 12), '#ea611d', { at: [-0.1, -0.135, 0.0], rot: [1.0, 0.5, 0.5] }),
  ]);
  const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.13, 6, 14), new THREE.MeshLambertMaterial({ color: 0xcfeeff, transparent: true, opacity: 0.42 }));
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0, 0.098, 0.0);
  tank.renderOrder = 2;
  const water = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.12, 6, 14), new THREE.MeshLambertMaterial({ color: 0x3aa7e8, emissive: 0x1c5f8a, emissiveIntensity: 0.6 }));
  water.rotation.x = Math.PI / 2;
  water.position.copy(tank.position);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.012, -0.5);
  const net = new THREE.Object3D();
  net.position.set(0, -0.052, -0.4);
  group.add(body, water, tank, muzzle, net);
  return { group, water, muzzle, net };
}
/** 抓到的老鼠坐在裡面的小籠子 */
export function cage(): THREE.Mesh {
  const list: THREE.BufferGeometry[] = [];
  const [w, h, d] = [0.42, 0.36, 0.62];
  for (const y of [0.012, h]) list.push(part(box(w, 0.024, d), y < 0.1 ? '#b98a55' : '#d9b27c', { at: [0, y, 0] }));
  for (let k = 0; k <= 5; k++)
    for (const sx of [-1, 1]) list.push(part(new THREE.CylinderGeometry(0.009, 0.009, h, 6), '#e7ebef', { at: [(sx * w) / 2, h / 2, -d / 2 + (k * d) / 5] }));
  for (let k = 1; k < 4; k++) for (const sz of [-1, 1]) list.push(part(new THREE.CylinderGeometry(0.009, 0.009, h, 6), '#e7ebef', { at: [-w / 2 + (k * w) / 4, h / 2, (sz * d) / 2] }));
  list.push(part(new THREE.TorusGeometry(0.07, 0.012, 6, 14, Math.PI), '#e7ebef', { at: [0, h + 0.01, 0] }));
  return painted(list, 0.35);
}
