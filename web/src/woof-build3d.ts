/**
 * 把汪星的作品（woof-build.ts 的資料）畫成 3D，管理場景裡的每一個作品：走近才做、遠的不畫，站得上去、擋路、坐得下的地方。
 * park3d.ts 到了汪星、街道載入以後才用。畫風跟汪星的街道一樣：柔柔的顏色、畫布畫的淡淡紋路、不用真的燈光（晚上的光是加上去的）。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ballRows, BOW_SEGS, bowZ, BuildSolids, craftOf, expandParts, flies, floorSpan, flowerCount, freeFor, mateSpot, ngon, pieceBox, PILOT_EYE, place, reedCount, toLocal, toWorld, treeBlobs, worldFootprint, type BuildMat, type Craft, type MateSpot, type Piece, type Span, type V3, type WoofBuild } from './woof-build';
import { flowOf } from './water';
import { flowingWater } from './water3d';
import { createLiving, type Living } from './woof-creature3d';
import { craftHome, craftLocal, type FlyPose } from './woof-fly';
import { hash, toEN, type Pt } from './woof-land';

/** 多近開始做、多遠不畫（公尺） */
const MAKE_M = 500;
const FAR_M = 900;
/** 生物：多近才長出來、多近每一格都動（再遠的一秒動十幾下）、多遠就不動了 */
const LIVE_M = 170;
const SMOOTH_M = 35;
const MOVE_M = 130;
const SLOW_S = 0.07;
/** 離得遠的燈不畫光暈 */
const GLOW_M = 260;
const UP = new THREE.Vector3(0, 1, 0);

/** 一份形狀的點（three 的座標：x 右、y 上、z 後），每三個點一個三角形，uv 是公尺 */
interface Geo {
  pos: number[];
  nrm: number[];
  uv: number[];
}
const newGeo = (): Geo => ({ pos: [], nrm: [], uv: [] });
/** 作品的座標（右、前、上）→ three（右、上、後） */
const T = ([x, y, z]: V3): V3 => [x, z, -y];

/** 平的一面：照法線鋪紋路（grain：紋路的直向，預設往上；木頭是最長的那一邊；uv：每個角的紋路位置自己給，公尺） */
function flat(g: Geo, ps: V3[], grain: V3 = [0, 0, 1], uv?: Pt[]): void {
  const [a, b, c] = ps;
  const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n);
  if (l < 1e-9) return;
  n = n.map((x) => x / l) as V3;
  const dot = (p: V3, q: V3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  let up: V3 = Math.abs(dot(n, grain)) > 0.95 ? (Math.abs(n[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]) : grain;
  const k = dot(up, n);
  up = [up[0] - n[0] * k, up[1] - n[1] * k, up[2] - n[2] * k];
  const ul = Math.hypot(...up);
  up = up.map((x) => x / ul) as V3;
  const side: V3 = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
  for (let i = 1; i + 1 < ps.length; i++)
    for (const j of [0, i, i + 1]) {
      const p = ps[j];
      g.pos.push(...T(p));
      g.nrm.push(...T(n));
      if (uv) g.uv.push(...uv[j]);
      else g.uv.push(dot(p, side), dot(p, up));
    }
}
/** three.js 的形狀（已經是 three 的座標）接進來；uvScale 把 0～1 的 uv 換成公尺 */
function take(g: Geo, src: THREE.BufferGeometry, uvScale: [number, number]): void {
  const s = src.index ? src.toNonIndexed() : src;
  const [p, n, u] = [s.getAttribute('position'), s.getAttribute('normal'), s.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) {
    g.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    g.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    g.uv.push((u ? u.getX(i) : 0) * uvScale[0], (u ? u.getY(i) : 0) * uvScale[1]);
  }
}
const lift = (r: Pt[], z: number): V3[] => r.map(([x, y]) => [x, y, z]);
/** 一圈到一圈：側面、上下兩面（平的） */
function prismBetween(g: Geo, lo: V3[], hi: V3[], grain?: V3, caps = true): void {
  const n = lo.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const same = Math.hypot(hi[i][0] - hi[j][0], hi[i][1] - hi[j][1], hi[i][2] - hi[j][2]) < 1e-6;
    flat(g, same ? [lo[i], lo[j], hi[i]] : [lo[i], lo[j], hi[j], hi[i]], grain);
  }
  if (!caps) return;
  flat(g, hi, grain);
  flat(g, [...lo].reverse(), grain);
}

/** 樹冠、灌木：幾顆歪歪的多面體擠在一起（跟汪星街道的樹一樣是一面一面的） */
const BLOB = new THREE.IcosahedronGeometry(1, 1);
function blob(g: Geo, c: V3, r: V3, seed: number): void {
  const s = BLOB.getAttribute('position');
  const v: V3[] = [];
  for (let i = 0; i < s.count; i++) {
    const [x, y, z] = [s.getX(i), s.getY(i), s.getZ(i)];
    // 同一個角不管在哪一面都推一樣多，才不會裂開
    const k = 0.9 + 0.2 * hash(Math.round(x * 50) * 7 + Math.round(y * 50) * 131 + Math.round(z * 50) * 977 + seed * 31);
    v.push([c[0] + x * r[0] * k, c[1] + y * r[1] * k, c[2] + z * r[2] * k]);
  }
  for (let i = 0; i + 2 < v.length; i += 3) flat(g, [v[i], v[i + 1], v[i + 2]]);
}

/** 一個零件的形狀：主要的、別的材質的（樹幹、花莖）、顏色深淺另外算的（草葉） */
interface Made {
  main: Geo;
  extra?: { geo: Geo; mat: BuildMat; color: string };
}
function shapeOf(p: Piece, seed: number): Made {
  const g = newGeo();
  const [w, d, h] = p.size;
  const longest: V3 = w >= d && w >= h ? [1, 0, 0] : d >= h ? [0, 1, 0] : [0, 0, 1];
  const grain = p.mat === 'wood' ? longest : undefined;
  switch (p.s) {
    case 'box':
      prismBetween(g, lift(ngon(4, w, d), 0), lift(ngon(4, w, d), h), grain);
      break;
    case 'cyl': {
      if (p.sides <= 8) {
        const r = ngon(p.sides, w, d);
        prismBetween(g, lift(r, 0), p.top > 0 ? lift(r.map(([x, y]) => [x * p.top, y * p.top]), h) : r.map(() => [0, 0, h] as V3), grain, true);
        break;
      }
      const c = new THREE.CylinderGeometry(p.top, 1, h, p.sides, 1, true);
      c.scale(w / 2, 1, d / 2).translate(0, h / 2, 0);
      take(g, c, [(Math.PI * (w + d)) / 2, h]);
      // 上下兩面另外鋪（紋路照公尺，不會被拉長）；角的位置跟側面一樣
      const rim = Array.from({ length: p.sides }, (_, k): Pt => [(Math.sin((-k / p.sides) * Math.PI * 2) * w) / 2, (-Math.cos((k / p.sides) * Math.PI * 2) * d) / 2]).reverse();
      if (p.top > 0) flat(g, lift(rim.map(([x, y]) => [x * p.top, y * p.top]), h), grain);
      flat(g, lift(rim, 0).reverse(), grain);
      break;
    }
    case 'ball':
      take(g, new THREE.SphereGeometry(1, p.sides, ballRows(p.sides)).scale(w / 2, h / 2, d / 2).translate(0, h / 2, 0), [(Math.PI * (w + d)) / 2, h]);
      break;
    case 'dome':
      take(g, new THREE.SphereGeometry(1, p.sides, Math.ceil(ballRows(p.sides) / 2), 0, Math.PI * 2, 0, Math.PI / 2).scale(w / 2, h, d / 2), [(Math.PI * (w + d)) / 2, h]);
      flat(g, lift(ngon(p.sides, w, d), 0).reverse());
      break;
    case 'gable': {
      const [a, b, c, e]: V3[] = lift(ngon(4, w, d), 0);
      const [r, l]: V3[] = [[w / 2, 0, h], [-w / 2, 0, h]];
      flat(g, [b, c, l, r]);
      flat(g, [e, a, r, l]);
      flat(g, [a, b, r], grain);
      flat(g, [c, e, l], grain);
      flat(g, [a, e, c, b], grain);
      break;
    }
    case 'roof': {
      // 一圈圈往上縮：往內凹（curve）、角往上翹（lift），厚 THICK 的屋簷
      const base = ngon(p.sides, w, d);
      const [K, M, THICK] = [6, 6, 0.14];
      const at = (i: number, t: number, u: number, dz: number): V3 => {
        const [a, b] = [base[i], base[(i + 1) % p.sides]];
        const s = 1 - t * (1 - p.top);
        const q = Math.abs(u * 2 - 1);
        const flare = p.lift * (1 - t) ** 2 * q ** 3;
        const out = 1 + (flare * 0.25) / Math.max(1, Math.hypot(a[0], a[1]));
        return [(a[0] + (b[0] - a[0]) * u) * s * out, (a[1] + (b[1] - a[1]) * u) * s * out, h * t ** (1 + p.curve) + flare + dz];
      };
      for (let i = 0; i < p.sides; i++) {
        // 上面的瓦：一道道跟屋簷垂直、一層層往上（照斜面走多遠算，彎的屋頂也接得起來）
        const [a, b] = [base[i], base[(i + 1) % p.sides]];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const run = [0];
        for (let k = 1; k <= K; k++) {
          const [q, r] = [at(i, (k - 1) / K, 0.5, 0), at(i, k / K, 0.5, 0)];
          run.push(run[k - 1] + Math.hypot(r[0] - q[0], r[1] - q[1], r[2] - q[2]));
        }
        const uvOf = (q: V3, k: number): Pt => [((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / L, run[k]];
        const top = (...v: Array<[number, number]>): void => {
          const ps = v.map(([k, u]) => at(i, k / K, u, THICK));
          flat(g, ps, undefined, ps.map((q, n) => uvOf(q, v[n][0])));
        };
        for (let k = 0; k < K; k++)
          for (let m = 0; m < M; m++) {
            const [t0, t1, u0, u1] = [k / K, (k + 1) / K, m / M, (m + 1) / M];
            top([k, u0], [k, u1], [k + 1, u1]);
            top([k, u0], [k + 1, u1], [k + 1, u0]);
            flat(g, [at(i, t1, u1, 0), at(i, t0, u1, 0), at(i, t0, u0, 0)]);
            flat(g, [at(i, t1, u0, 0), at(i, t1, u1, 0), at(i, t0, u0, 0)]);
          }
        for (let m = 0; m < M; m++) flat(g, [at(i, 0, m / M, 0), at(i, 0, (m + 1) / M, 0), at(i, 0, (m + 1) / M, THICK), at(i, 0, m / M, THICK)]);
      }
      if (p.top > 0) flat(g, base.map((_, i) => at(i, 1, 0, THICK)));
      break;
    }
    case 'arch': {
      const [ow, oh] = p.open;
      const r = Math.min(ow / 2, oh);
      const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(-ow / 2, 0), new THREE.Vector2(-ow / 2, oh - r)]);
      s.absellipse(0, oh - r, ow / 2, r, Math.PI, 0, true);
      for (const [x, y] of [[ow / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]) s.lineTo(x, y);
      take(g, new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -d / 2), [1, 1]);
      break;
    }
    case 'bow': {
      const x = w / 2;
      const len: V3 = [1, 0, 0];
      for (let k = 0; k < BOW_SEGS; k++) {
        const [y0, y1] = [(k / BOW_SEGS - 0.5) * d, ((k + 1) / BOW_SEGS - 0.5) * d];
        const [z0, z1] = [bowZ(d, h, y0), bowZ(d, h, y1)];
        flat(g, [[x, y0, z0], [x, y1, z1], [-x, y1, z1], [-x, y0, z0]], len);
        flat(g, [[-x, y0, z0 - p.thick], [-x, y1, z1 - p.thick], [x, y1, z1 - p.thick], [x, y0, z0 - p.thick]], len);
        flat(g, [[x, y0, z0 - p.thick], [x, y1, z1 - p.thick], [x, y1, z1], [x, y0, z0]]);
        flat(g, [[-x, y1, z1 - p.thick], [-x, y0, z0 - p.thick], [-x, y0, z0], [-x, y1, z1]]);
      }
      for (const s of [1, -1]) flat(g, [[-x * s, (s * d) / 2, -p.thick], [x * s, (s * d) / 2, -p.thick], [x * s, (s * d) / 2, 0], [-x * s, (s * d) / 2, 0]].reverse() as V3[]);
      break;
    }
    case 'prism': {
      const s = new THREE.Shape(p.pts.map(([x, y]) => new THREE.Vector2(x, y)));
      take(g, new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2), [1, 1]);
      break;
    }
    case 'lathe':
      take(g, new THREE.LatheGeometry(p.pts.map(([r, z]) => new THREE.Vector2(r, z)), 24), [Math.PI * 2 * Math.max(...p.pts.map((q) => q[0])), 1]);
      break;
    case 'tube': {
      const v = p.pts.map((q) => new THREE.Vector3(...T(q as V3)));
      if (p.smooth) {
        take(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v), Math.min(96, v.length * 6), w / 2, 6), [4, w * 3]);
        break;
      }
      for (let i = 1; i < v.length; i++) {
        const dir = v[i].clone().sub(v[i - 1]);
        const l = dir.length();
        if (l < 1e-3) continue;
        const c = new THREE.CylinderGeometry(w / 2, w / 2, l + w * 0.4, 7, 1);
        c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
        const mid = v[i].clone().add(v[i - 1]).multiplyScalar(0.5);
        take(g, c.translate(mid.x, mid.y, mid.z), [w * 3, l]);
      }
      break;
    }
    case 'tree': {
      const [rx, ry] = [w / 2, d / 2];
      const crownH = Math.min(h * 0.7, Math.max(w, d) * 0.9);
      const base = h - crownH;
      blob(g, [0, 0, base + crownH * 0.58], [rx * 0.72, ry * 0.72, crownH * 0.44], seed);
      // 大一點的樹多幾團、每一團小一點，才蓬鬆
      const n = treeBlobs(p);
      for (let k = 0; k < n; k++) {
        const a = n > 4 ? k * 2.39996 + hash(seed) * 6 : (k / 4) * Math.PI * 2 + hash(seed * 13 + k) * 0.9;
        const s = (n > 4 ? 0.34 : 0.44) + hash(seed * 17 + k) * 0.14;
        const out = n > 4 ? 0.62 - 0.3 * (k / n) : 0.5;
        const z = n > 4 ? 0.3 + 0.5 * (k / n) : 0.3 + hash(seed * 19 + k) * 0.25;
        blob(g, [Math.cos(a) * rx * out, Math.sin(a) * ry * out, base + crownH * z], [rx * s, ry * s, crownH * s * (n > 4 ? 0.8 : 0.62)], seed + k + 1);
      }
      const t = newGeo();
      const r = 0.08 + w * 0.028;
      take(t, new THREE.CylinderGeometry(r * 0.6, r, base + crownH * 0.5, 7, 1).translate(0, (base + crownH * 0.5) / 2, 0), [1, h]);
      return { main: g, extra: { geo: t, mat: 'wood', color: '#8a6a50' } };
    }
    case 'pine': {
      for (let k = 0; k < 3; k++) {
        const r = ngon(9, w * (1 - k * 0.24), d * (1 - k * 0.24));
        const z = h * (0.16 + k * 0.24);
        prismBetween(g, lift(r, z), r.map(() => [0, 0, z + h * 0.36] as V3), undefined, false);
        flat(g, lift(r, z).reverse());
      }
      const t = newGeo();
      take(t, new THREE.CylinderGeometry(0.06 + w * 0.02, 0.08 + w * 0.03, h * 0.3, 7, 1).translate(0, h * 0.15, 0), [1, h * 0.3]);
      return { main: g, extra: { geo: t, mat: 'wood', color: '#8a6a50' } };
    }
    case 'bush':
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + hash(seed * 23 + k) * 2;
        blob(g, [Math.cos(a) * w * 0.17, Math.sin(a) * d * 0.17, h * 0.45], [w * 0.34, d * 0.34, h * (0.46 + hash(seed * 29 + k) * 0.1)], seed + k);
      }
      break;
    case 'flowers': {
      // 一朵：五片花瓣的平面（兩層高一點的中間）、一根細莖
      const t = newGeo();
      const n = flowerCount(p);
      for (let k = 0; k < n; k++) {
        const [x, y] = [(hash(seed * 41 + k * 3) - 0.5) * w, (hash(seed * 41 + k * 3 + 1) - 0.5) * d];
        const z = h * (0.55 + 0.45 * hash(seed * 43 + k));
        const r = 0.06 + 0.04 * hash(seed * 47 + k);
        const a0 = hash(seed * 53 + k) * 6;
        for (let q = 0; q < 5; q++) {
          const a = a0 + (q / 5) * Math.PI * 2;
          const tip = (b: number, s: number, dz: number): V3 => [x + Math.cos(a + b) * r * s, y + Math.sin(a + b) * r * s, z + dz];
          flat(g, [[x, y, z], tip(-0.5, 0.8, 0.02), tip(0, 1.15, 0.035), tip(0.5, 0.8, 0.02)]);
        }
        for (const b of [0, 1]) {
          const [cx, cy] = [Math.cos(a0 + b * 1.57) * 0.012, Math.sin(a0 + b * 1.57) * 0.012];
          flat(t, [[x - cx, y - cy, 0], [x + cx, y + cy, 0], [x, y, z]]);
        }
        // 兩片葉子
        for (const b of [0, 2.4]) {
          const [lx, ly] = [Math.cos(a0 + b), Math.sin(a0 + b)];
          flat(t, [[x, y, 0], [x + lx * 0.09 - ly * 0.03, y + ly * 0.09 + lx * 0.03, z * 0.35], [x + lx * 0.16, y + ly * 0.16, z * 0.45], [x + lx * 0.09 + ly * 0.03, y + ly * 0.09 - lx * 0.03, z * 0.35]]);
        }
      }
      return { main: g, extra: { geo: t, mat: 'leaf', color: '#79a94f' } };
    }
    case 'creature':
      // 會動的另外做（woof-creature3d.ts）
      break;
    case 'mesh':
      // 自由形狀：每一面兩面都畫（不管點是順時針還是逆時針繞）
      for (const f of p.faces) {
        const ps = f.map((k) => p.pts[k] as V3);
        flat(g, ps, grain);
        flat(g, [...ps].reverse(), grain);
      }
      break;
    case 'reeds': {
      const n = reedCount(p);
      for (let k = 0; k < n; k++) {
        const [x, y] = [(hash(seed * 59 + k * 3) - 0.5) * w, (hash(seed * 59 + k * 3 + 1) - 0.5) * d];
        const a = hash(seed * 61 + k) * Math.PI * 2;
        const z = h * (0.6 + 0.4 * hash(seed * 67 + k));
        const lean = z * 0.22 * hash(seed * 71 + k);
        const [cx, cy] = [Math.cos(a) * 0.018, Math.sin(a) * 0.018];
        const mid: V3 = [x - Math.sin(a) * lean * 0.35, y + Math.cos(a) * lean * 0.35, z * 0.6];
        flat(g, [[x - cx, y - cy, 0], [x + cx, y + cy, 0], [mid[0] + cx * 0.7, mid[1] + cy * 0.7, mid[2]], [x - Math.sin(a) * lean, y + Math.cos(a) * lean, z]]);
      }
      break;
    }
  }
  return { main: g };
}

/** 畫一張重複鋪的淡淡紋路（底是接近白的灰，顏色另外乘上去） */
function tex(S: number, anisotropy: number, meters: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [S, S];
  const g = cv.getContext('2d')!;
  g.fillStyle = '#f4f3f0';
  g.fillRect(0, 0, S, S);
  draw(g);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / meters, 1 / meters);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}
const speckle = (g: CanvasRenderingContext2D, S: number, n: number, seed: number, dark: string, light: string, r: number): void => {
  for (let k = 0; k < n; k++) {
    g.fillStyle = hash(seed + k * 3) < 0.55 ? dark : light;
    const s = r * (0.5 + hash(seed + k * 7));
    g.fillRect(hash(seed + k * 11) * S, hash(seed + k * 13) * S, s, s);
  }
};

const OVER = { transparent: true, depthWrite: false, opacity: 0, visible: false } as const;
function makeMats(anisotropy: number): { get: (m: BuildMat, skinned?: boolean) => THREE.MeshLambertMaterial; self: { value: number }; night: (k: number) => void; halo: (size: number) => THREE.PointsMaterial; pool: THREE.MeshBasicMaterial } {
  const S = 256;
  const maps: Partial<Record<BuildMat, () => THREE.CanvasTexture>> = {
    stone: () =>
      tex(S, anisotropy, 1.6, (g) => {
        speckle(g, S, 900, 11, 'rgba(120,116,106,0.16)', 'rgba(255,255,255,0.5)', 3);
        // 石塊的縫：四排、每排錯開
        g.strokeStyle = 'rgba(96,92,84,0.38)';
        g.lineWidth = 2;
        for (let j = 0; j < 4; j++) {
          const y = j * 64 + 0.5;
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(S, y);
          for (let i = 0; i < 2; i++) {
            const x = ((i * 128 + (j % 2) * 64 + hash(j * 5 + i) * 18) % S) + 0.5;
            g.moveTo(x, y);
            g.lineTo(x, y + 64);
          }
          g.stroke();
        }
      }),
    concrete: () =>
      tex(S, anisotropy, 3, (g) => {
        // 細細的砂、雨水流下來的淡淡痕跡
        speckle(g, S, 1800, 29, 'rgba(110,106,98,0.1)', 'rgba(255,255,255,0.35)', 1.6);
        for (let k = 0; k < 26; k++) {
          const [x, y, l] = [hash(k * 3 + 130) * S, hash(k * 3 + 131) * S, 30 + hash(k * 3 + 132) * 90];
          const lg = g.createLinearGradient(0, y, 0, y + l);
          lg.addColorStop(0, 'rgba(104,104,88,0.13)');
          lg.addColorStop(1, 'rgba(104,104,88,0)');
          g.fillStyle = lg;
          g.fillRect(x, y, 3 + hash(k + 140) * 9, l);
        }
      }),
    plaster: () => tex(S, anisotropy, 2.4, (g) => speckle(g, S, 500, 37, 'rgba(150,140,120,0.07)', 'rgba(255,255,255,0.5)', 9)),
    wood: () =>
      tex(S, anisotropy, 0.8, (g) => {
        // 四片木板（紋路直的），板子之間一條縫
        for (let i = 0; i < 4; i++) {
          g.fillStyle = `rgba(120,90,60,${0.04 + hash(i + 70) * 0.12})`;
          g.fillRect(i * 64, 0, 64, S);
          g.strokeStyle = 'rgba(90,62,38,0.16)';
          g.lineWidth = 1.3;
          for (let k = 0; k < 7; k++) {
            const x = i * 64 + 5 + hash(i * 9 + k + 80) * 54;
            const a = (hash(i * 9 + k + 90) - 0.5) * 5;
            g.beginPath();
            g.moveTo(x, 0);
            g.bezierCurveTo(x + a, S / 3, x - a, (S * 2) / 3, x, S);
            g.stroke();
          }
          g.fillStyle = 'rgba(70,46,28,0.4)';
          g.fillRect(i * 64, 0, 2, S);
        }
      }),
    brick: () =>
      tex(S, anisotropy, 1, (g) => {
        g.fillStyle = '#e9e2d6';
        g.fillRect(0, 0, S, S);
        for (let j = 0; j < 12; j++)
          for (let i = 0; i < 5; i++) {
            const v = 205 + Math.floor(hash(j * 7 + (i % 4)) * 45);
            g.fillStyle = `rgb(${v},${v - 3},${v - 6})`;
            g.fillRect(i * 64 - (j % 2) * 32 + 2, (j * S) / 12 + 1.5, 60, S / 12 - 3);
          }
      }),
    tile: () =>
      tex(S, anisotropy, 1.2, (g) => {
        // 一道道直的瓦壟、一層層橫的瓦
        for (let i = 0; i < 6; i++) {
          const x = (i * S) / 6;
          const lg = g.createLinearGradient(x, 0, x + S / 6, 0);
          lg.addColorStop(0, 'rgba(30,38,42,0.5)');
          lg.addColorStop(0.3, 'rgba(255,255,255,0.25)');
          lg.addColorStop(0.62, 'rgba(255,255,255,0)');
          lg.addColorStop(1, 'rgba(30,38,42,0.42)');
          g.fillStyle = lg;
          g.fillRect(x, 0, S / 6 + 1, S);
        }
        g.fillStyle = 'rgba(30,38,42,0.28)';
        for (let j = 0; j < 4; j++) g.fillRect(0, j * 64, S, 4);
      }),
    thatch: () =>
      tex(S, anisotropy, 1.2, (g) => {
        for (let k = 0; k < 900; k++) {
          g.strokeStyle = hash(k + 300) < 0.5 ? 'rgba(110,84,40,0.28)' : 'rgba(255,248,220,0.5)';
          const [x, y] = [hash(k * 3 + 301) * S, hash(k * 3 + 302) * S];
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (hash(k + 303) - 0.5) * 8, y + 26);
          g.stroke();
        }
      }),
    grass: () => tex(S, anisotropy, 2, (g) => speckle(g, S, 2600, 53, 'rgba(70,110,40,0.2)', 'rgba(255,255,220,0.4)', 4)),
    soil: () => tex(S, anisotropy, 1.6, (g) => speckle(g, S, 1500, 59, 'rgba(60,42,26,0.2)', 'rgba(255,240,220,0.3)', 5)),
    sand: () => tex(S, anisotropy, 1.6, (g) => speckle(g, S, 1800, 61, 'rgba(140,116,70,0.14)', 'rgba(255,255,255,0.5)', 2.4)),
    metal: () => tex(S, anisotropy, 1, (g) => speckle(g, S, 300, 67, 'rgba(80,60,40,0.08)', 'rgba(255,255,255,0.3)', 5)),
  };
  const made = new Map<string, THREE.MeshLambertMaterial>();
  let dark = 0;
  const glow = (a: string, b: string): THREE.CanvasTexture => {
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [64, 64];
    const g = cv.getContext('2d')!;
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, a);
    rg.addColorStop(0.35, b);
    rg.addColorStop(1, 'rgba(255,200,130,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const haloMap = glow('rgba(255,236,190,0.85)', 'rgba(255,214,150,0.3)');
  const halos = new Map<number, THREE.PointsMaterial>();
  const pool = new THREE.MeshBasicMaterial({ map: glow('rgba(255,214,150,0.42)', 'rgba(255,200,130,0.2)'), blending: THREE.AdditiveBlending, ...OVER });
  // 背光的那一面會被草地的反光染成橄欖色：油漆、葉子自己也帶一點顏色（晚上少一點，遠遠看得出輪廓）
  const self = { paint: { value: 0 }, leaf: { value: 0 } };
  const selfUp = (): void => {
    self.paint.value = 0.26 - 0.1 * dark;
    self.leaf.value = 0.14 - 0.08 * dark;
  };
  selfUp();
  const selfColor = (m: THREE.MeshLambertMaterial, u: { value: number }): void => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSelf = u;
      sh.fragmentShader = `uniform float uSelf;\n${sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uSelf;')}`;
    };
    m.customProgramCacheKey = () => 'woof-build-self';
  };
  const lightUp = (m: THREE.MeshLambertMaterial): void => void (m.emissiveIntensity = 0.35 + 0.95 * dark);
  const shine = (m: THREE.Material): void => {
    m.opacity = dark;
    m.visible = dark > 0.02;
  };
  return {
    halo(size) {
      let m = halos.get(size);
      if (!m) {
        halos.set(size, (m = new THREE.PointsMaterial({ map: haloMap, size, sizeAttenuation: true, blending: THREE.AdditiveBlending, ...OVER })));
        shine(m);
      }
      return m;
    },
    pool,
    self: self.paint,
    // 跟著骨頭動的（生物身上長的）另外一份：同一份材質輪流畫兩種，每一格都要重新設定
    get(k, skinned = false) {
      const key = skinned ? `${k}|skin` : k;
      let m = made.get(key);
      if (m) return m;
      m = new THREE.MeshLambertMaterial({ vertexColors: true, map: made.get(skinned ? k : `${k}|skin`)?.map ?? maps[k]?.() ?? null });
      if (k === 'glass') Object.assign(m, { transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
      if (k === 'water') {
        Object.assign(m, { transparent: true, opacity: 0.86 });
        flowingWater(m);
      }
      if (k === 'cloth' || k === 'leaf') m.side = THREE.DoubleSide;
      if (k === 'paint' || k === 'leaf') selfColor(m, self[k]);
      if (k === 'light') {
        m.emissive.setHex(0xffd694);
        lightUp(m);
      }
      made.set(key, m);
      return m;
    },
    night(k) {
      dark = k;
      selfUp();
      for (const l of [made.get('light'), made.get('light|skin')]) if (l) lightUp(l);
      for (const m of [...halos.values(), pool]) shine(m);
    },
  };
}
type Mats = ReturnType<typeof makeMats>;

/** 會流的水：三角形切細一點（順著彎彎的河道），每一點記往哪裡流（aFlow） */
function waterFlow(p: Piece, g: Geo): { geo: Geo; flow: Float32Array } {
  const f = flowOf(p);
  const src = g.pos.length / 9;
  const out = newGeo();
  type V = number[];
  const stack: V[][] = [];
  for (let i = src - 1; i >= 0; i--)
    stack.push([0, 1, 2].map((k) => [...g.pos.slice((i * 3 + k) * 3, (i * 3 + k) * 3 + 3), ...g.nrm.slice((i * 3 + k) * 3, (i * 3 + k) * 3 + 3), ...g.uv.slice((i * 3 + k) * 2, (i * 3 + k) * 2 + 2)]));
  while (stack.length) {
    const t = stack.pop()!;
    const len = [0, 1, 2].map((k) => Math.hypot(...[0, 1, 2].map((c) => t[k][c] - t[(k + 1) % 3][c])));
    const k = len.indexOf(Math.max(...len));
    if (f.split && len[k] > f.split && t.every((v) => v[4] > 0.3)) {
      const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
      const m = a.map((v, q) => (v + b[q]) / 2);
      stack.push([a, m, c], [m, b, c]);
      continue;
    }
    for (const v of t) {
      out.pos.push(v[0], v[1], v[2]);
      out.nrm.push(v[3], v[4], v[5]);
      out.uv.push(v[6], v[7]);
    }
  }
  const flow = new Float32Array((out.pos.length / 3) * 4);
  for (let i = 0; i < out.pos.length / 3; i++) {
    const [x, y, z] = out.pos.slice(i * 3, i * 3 + 3);
    const [a, b, c] = out.nrm.slice(i * 3, i * 3 + 3);
    flow.set(f.at([x, -z, y], [a, -c, b]), i * 4);
  }
  return { geo: out, flow };
}
/** 一個零件做好放在作品裡的位置（一種材質一份；three 的座標） */
export function bakePart(p: Piece, seed: number): Array<{ mat: BuildMat; geo: THREE.BufferGeometry }> {
  const made = shapeOf(p, seed + 1);
  // 花、草葉很小，照每一片的方向打光會一片黑一片白：都當成朝上
  if (p.s === 'flowers' || p.s === 'reeds') for (const g of [made.main, made.extra?.geo]) g?.nrm.forEach((_, k) => (g.nrm[k] = k % 3 === 1 ? 1 : 0));
  const c = new THREE.Color();
  // 跟 woof-build.ts 的 place 一樣的轉法：三個軸轉好以後的方向
  const o = p.at;
  const ax = (v: V3): THREE.Vector3 => {
    const q = place(p, v);
    return new THREE.Vector3(...T([q[0] - o[0], q[1] - o[1], q[2] - o[2]]));
  };
  const m4 = new THREE.Matrix4().makeBasis(ax([1, 0, 0]), ax([0, 0, 1]), ax([0, -1, 0])).setPosition(new THREE.Vector3(...T(o)));
  return [{ geo: made.main, mat: p.mat, color: p.color }, ...(made.extra ? [made.extra] : [])].flatMap(({ geo: raw, mat, color }) => {
    if (!raw.pos.length) return [];
    const wet = mat === 'water' ? waterFlow(p, raw) : null;
    const g = wet?.geo ?? raw;
    const n = g.pos.length / 3;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    // 每一塊深淺差一點點，不會像塑膠；花、草葉每一片再差一點
    c.set(color);
    const k = 0.95 + 0.1 * hash(seed * 7 + 5);
    const tiny = p.s === 'flowers' || p.s === 'reeds' || p.s === 'tree' || p.s === 'bush' || p.s === 'pine';
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const s = k * (tiny ? 0.9 + 0.2 * hash(Math.floor(i / (p.s === 'reeds' ? 6 : 3)) * 13 + seed) : 1);
      col.set([c.r * s, c.g * s, c.b * s], i * 3);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (wet) geo.setAttribute('aFlow', new THREE.BufferAttribute(wet.flow, 4));
    return [{ mat, geo: geo.applyMatrix4(m4) }];
  });
}

/** 光暈多大（公尺） */
const GLOW_SIZES = [1.2, 1.8, 2.6, 4, 6];
const POOL_GEO = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
/** 一個作品的模型：同一種材質合成一份（零件再多也只畫幾次） */
/** ground：燈在底下地上照出一圈光（飛起來的部分不要） */
function modelOf(pieces: Piece[], solids: BuildSolids, mats: Mats, ground = true): { root: THREE.Group; glows: THREE.Object3D[] } {
  const root = new THREE.Group();
  const byMat = new Map<BuildMat, THREE.BufferGeometry[]>();
  const glows: THREE.Object3D[] = [];
  const halos = new Map<number, number[]>();
  const pools: THREE.BufferGeometry[] = [];
  pieces.forEach((p, i) => {
    for (const { mat, geo } of bakePart(p, i)) {
      const l = byMat.get(mat);
      if (l) l.push(geo);
      else byMat.set(mat, [geo]);
    }
    if (p.mat === 'light') {
      // 晚上的光暈、底下地上的一圈光
      const mid = place(p, [0, 0, p.size[2] / 2]);
      const big = Math.max(...p.size);
      // 光暈照大小分成幾種（同一種一次畫完，上百盞燈也只畫幾次）
      const size = GLOW_SIZES.find((x) => x >= 0.8 + big * 3) ?? GLOW_SIZES[GLOW_SIZES.length - 1];
      const l = halos.get(size) ?? [];
      halos.set(size, [...l, ...T(mid)]);
      const floor = floorSpan(solids.at(mid[0], mid[1]).filter((x) => x.piece.part !== p.part), mid[2] - 0.35)?.hi ?? 0;
      if (ground && p.pool && mid[2] - floor < 7) {
        const k = Math.min(6, 1.2 + (mid[2] - floor) * 0.9 + big);
        pools.push(POOL_GEO.clone().scale(k, 1, k).translate(mid[0], Math.max(0, floor) + 0.04, -mid[1]));
      }
    }
  });
  for (const [size, pos] of halos) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Points(g, mats.halo(size));
    root.add(m);
    glows.push(m);
  }
  if (pools.length) {
    const m = new THREE.Mesh(mergeGeometries(pools)!, mats.pool);
    for (const g of pools) g.dispose();
    m.userData.glow = true;
    root.add(m);
    glows.push(m);
  }
  for (const [mat, list] of byMat) {
    const geo = mergeGeometries(list);
    for (const g of list) g.dispose();
    if (!geo) continue;
    const m = new THREE.Mesh(geo, mats.get(mat));
    m.receiveShadow = true;
    m.castShadow = mat !== 'glass' && mat !== 'water' && mat !== 'light';
    m.renderOrder = mat === 'glass' ? 2 : mat === 'water' ? 1 : 0;
    root.add(m);
  }
  return { root, glows };
}

interface Placed {
  b: WoofBuild;
  c: Pt;
  pieces: Piece[];
  solids: BuildSolids;
  /** 佔的地（汪星的公尺座標） */
  ring: Pt[];
  far: number;
  base: number;
  made: { root: THREE.Group; glows: THREE.Object3D[] } | null;
  /** 裡面的生物（走近才長出來）：哪個零件、上次動是幾秒前 */
  beast: { p: Piece; live: Living | null; since: number } | null;
  /** 可以駕駛的：飛起來的那些零件 */
  fly: Flyer | null;
}
interface Flyer {
  c: Craft;
  solids: BuildSolids;
  pieces: Piece[];
  /** 停在原地的樣子、現在在哪（在原地是 null）、往哪歪（側傾、仰頭，弧度） */
  home: FlyPose;
  at: FlyPose | null;
  tilt: [number, number];
  /** 牽著的小法坐哪（第一次搭才算） */
  mate?: MateSpot;
  /** 正在飛：不擋路、點不到、不畫影子 */
  aloft: boolean;
  made: { root: THREE.Group; body: THREE.Object3D } | null;
}
/** 一台可以駕駛的作品現在在哪 */
export interface CraftNow {
  id: number;
  name: string;
  c: Craft;
  home: FlyPose;
  at: FlyPose;
}
export interface BuildSeat {
  at: Pt;
  /** 面向哪（弧度，0 北、順時針） */
  yaw: number;
  /** 座面離腳下多高、腳下在多高（作品的地板可能比地面高） */
  seat: number;
  floor: number;
  front: Pt;
}
export interface WoofBuilds {
  group: THREE.Group;
  /** 換成這些作品；回傳佔的地（街道那邊的樹、車讓開） */
  set(list: WoofBuild[]): Pt[][];
  /** 照你在哪做出來、不畫遠的；有變回傳 true */
  update(you: Pt, night: number): boolean;
  /** 生物照現在的時間動：你在哪、眼睛多高、鏡頭看不看得到；有動回傳 true（要重畫，影子不用）。still 是拍照用的：在家站著、睡著 */
  animate(v: { ms: number; dt: number; you: Pt; eye: number; camera?: THREE.Camera; night: number; still?: 'stand' | 'sleep'; pal?: [number, number, number] | null }): boolean;
  /** 點了生物：搖尾巴、看你 */
  pet(id: number): void;
  /** p 附近 r 公尺內會動的生物：現在在哪、頭多高（汪星的高度）、身體多大（跟著你的小法看牠用） */
  beasts(p: Pt, r: number): Array<{ id: number; at: Pt; z: number; r: number; body: { tail: Pt; nose: Pt; w: number } }>;
  /** 這一點上下實心的地方（汪星的高度；生物現在站的地方也算） */
  spansAt(p: Pt): Span[];
  /** 畫面上點到哪一個作品（坐得下的地方另外給） */
  pick(r: THREE.Raycaster, you: Pt): { build: WoofBuild; distance: number; seat: BuildSeat | null; alive?: boolean } | null;
  /** 作品在哪（地圖上標） */
  spots(): Array<{ c: Pt; name: string; public: boolean }>;
  /** 離 p（腳在 z）m 公尺內最近的一台可以駕駛的（正在飛的不算）；craft 是照編號找 */
  craftNear(p: Pt, z: number, m: number): CraftNow | null;
  craft(id: number): CraftNow | null;
  /** 把一台可以駕駛的擺到那裡（null 是停回原地）；tilt 往右歪、仰頭多少（弧度），aloft 正在飛 */
  poseCraft(id: number, at: FlyPose | null, tilt?: [number, number], aloft?: boolean): void;
  /** 坐在駕駛座上眼睛在哪（three.js 的座標） */
  pilotEye(id: number, out: THREE.Vector3): boolean;
  /** 牽著的小法坐在船上哪裡（狗的座標：往前、往左、往上 → three.js，跟著船轉、傾斜）；onLap：要坐腿上（旁邊沒地方也是）；right：在你的右邊 */
  mateAt(id: number, out: THREE.Matrix4, onLap: boolean): { right: boolean; lap: boolean } | null;
  /** 一個作品在哪、面向哪、地面多高、佔多遠、最低最高離地面多少（建造小幫手拍照、站旁邊用）；沒有回傳 null */
  frame(id: number): BuildFrame | null;
}
export interface BuildFrame {
  build: WoofBuild;
  c: Pt;
  base: number;
  far: number;
  lo: number;
  hi: number;
  /** 裡面的生物：家在哪、腳下離地多高、多大、多高、面向哪（度） */
  beast?: { c: Pt; z: number; r: number; hi: number; heading: number };
}
export function createBuilds(o: { heightAt: (p: Pt) => number; anisotropy: number }): WoofBuilds {
  const group = new THREE.Group();
  group.name = 'woof-builds';
  const mats = makeMats(o.anisotropy);
  let list: Placed[] = [];
  let dark = -1;
  const frustum = new THREE.Frustum();
  const m4 = new THREE.Matrix4();
  /** 生物的 at 在汪星哪裡 */
  const homeOf = (x: Placed, p: Piece): Pt => {
    const [e, n] = toWorld(x.b.heading, p.at[0], p.at[1]);
    return [x.c[0] + e, x.c[1] + n];
  };
  /** 長出生物：走過的地面照作品的地板、地形 */
  const grow = (x: Placed, p: Piece): Living => {
    const floor = (a: number, b: number): number => {
      const q = place(p, [a, b, 0]);
      const on = floorSpan(x.solids.at(q[0], q[1]), q[2])?.hi ?? -Infinity;
      const [e, n] = toWorld(x.b.heading, q[0], q[1]);
      return Math.max(on, o.heightAt([x.c[0] + e, x.c[1] + n]) - x.base) - p.at[2];
    };
    return createLiving(p, x.b.id, { bake: bakePart, mat: (k) => mats.get(k, true), self: mats.self, free: freeFor(p, x.solids), floor });
  };
  /** 生物現在走到汪星哪裡（還沒動過是 null） */
  const whereOf = (x: Placed): Pt | null => {
    const p = x.beast?.p;
    const w = p && x.beast?.live?.where();
    if (!p || !w) return null;
    return worldOf(x, p, w.p);
  };
  /** 生物的 [右, 前]（從 at 算）→ 汪星的位置 */
  const worldOf = (x: Placed, p: Piece, at: Pt): Pt => {
    const q = toWorld(p.turn, at[0], at[1]);
    const [e, n] = toWorld(x.b.heading, q[0] + p.at[0], q[1] + p.at[1]);
    return [x.c[0] + e, x.c[1] + n];
  };
  /** 汪星的位置 → 從生物的 at 算 */
  const fromBeast = (x: Placed, p: Piece, at: Pt): Pt => {
    const q = toLocal(x.b.heading, at[0] - x.c[0], at[1] - x.c[1]);
    return toLocal(p.turn, q[0] - p.at[0], q[1] - p.at[1]);
  };
  const drop = (x: Placed): void => {
    if (!x.made) return;
    x.beast?.live?.dispose();
    if (x.beast) x.beast.live = null;
    group.remove(x.made.root);
    if (x.fly?.made) group.remove(x.fly.made.root);
    for (const r of [x.made.root, x.fly?.made?.root]) r?.traverse((m) => (m instanceof THREE.Mesh || m instanceof THREE.Points) && m.geometry.dispose());
    x.made = null;
    if (x.fly) x.fly.made = null;
  };
  /** 飛起來的那些零件擺到現在的位置：繞著中間轉、歪 */
  const poseFlyer = ({ made, at, home, c, tilt }: Flyer): void => {
    if (!made) return;
    const q = at ?? home;
    made.root.position.set(q.at[0], q.z + (c.lo + c.hi) / 2, -q.at[1]);
    made.root.rotation.set(tilt[1], -q.h, -tilt[0], 'YXZ');
    made.root.updateMatrixWorld();
  };
  /** 你離這個作品（有開走的，算它現在在的地方）多近 */
  const distOf = (x: Placed, you: Pt): number => {
    const d = Math.hypot(x.c[0] - you[0], x.c[1] - you[1]) - x.far;
    const f = x.fly;
    return f?.at ? Math.min(d, Math.hypot(f.at.at[0] - you[0], f.at.at[1] - you[1]) - f.c.r) : d;
  };
  const nowOf = (x: Placed): CraftNow | null => x.fly && { id: x.b.id, name: x.b.name, c: x.fly.c, home: x.fly.home, at: x.fly.at ?? x.fly.home };
  /** 作品裡的座標 */
  const local = (x: Placed, p: Pt): Pt => toLocal(x.b.heading, p[0] - x.c[0], p[1] - x.c[1]);
  const spansIn = (x: Placed, p: Pt): Span[] => {
    const q = local(x, p);
    const out = x.solids.at(q[0], q[1]).map((s) => ({ ...s, lo: s.lo + x.base, hi: s.hi + x.base, id: x.b.id * 100_000 + s.id }));
    const f = x.fly;
    if (!f || f.aloft) return out;
    const w = f.at ?? f.home;
    const l = craftLocal(f.c, w, p);
    for (const s of f.solids.at(l[0], l[1])) out.push({ ...s, lo: s.lo + w.z, hi: s.hi + w.z, id: x.b.id * 100_000 + 50_000 + s.id });
    return out;
  };
  return {
    group,
    set(next) {
      const old = new Map(list.map((x) => [x.b.id, x]));
      list = next.map((b) => {
        const had = old.get(b.id);
        if (had && had.b.version === b.version && had.b.lat === b.lat && had.b.lng === b.lng && had.b.heading === b.heading) {
          old.delete(b.id);
          return Object.assign(had, { b });
        }
        const c = toEN(b.lat, b.lng);
        const pieces = expandParts(b.parts);
        const ring = worldFootprint(b, c, pieces);
        const beast = pieces.find((p) => p.life);
        const craft = craftOf(pieces);
        const moving = craft ? pieces.filter(flies) : [];
        const base = o.heightAt(c);
        const fly: Flyer | null = craft && { c: craft, solids: new BuildSolids(moving), pieces: moving, home: craftHome(craft, c, b.heading, base), at: null, tilt: [0, 0], aloft: false, made: null };
        return { b, c, pieces, fly, solids: new BuildSolids(craft ? pieces.filter((p) => !flies(p)) : pieces), ring, far: Math.max(0, ...ring.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1]))), base, made: null, beast: beast ? { p: beast, live: null, since: 0 } : null };
      });
      for (const x of old.values()) drop(x);
      return list.map((x) => x.ring);
    },
    update(you, night) {
      let changed = false;
      if (night !== dark) {
        dark = night;
        mats.night(night);
        changed = list.length > 0;
      }
      for (const x of list) {
        const d = distOf(x, you);
        if (!x.made && d < MAKE_M) {
          const f = x.fly;
          x.made = modelOf(f ? x.pieces.filter((p) => !flies(p)) : x.pieces, x.solids, mats);
          x.made.root.rotation.y = (-x.b.heading * Math.PI) / 180;
          group.add(x.made.root);
          if (f) {
            const m = modelOf(f.pieces, f.solids, mats, false);
            const root = new THREE.Group();
            root.add(m.root);
            // 中間轉到原點、座位的前面轉到往前
            const turn = (f.c.turn * Math.PI) / 180;
            m.root.rotation.y = turn;
            m.root.position.set(-f.c.c[0], -(f.c.lo + f.c.hi) / 2, f.c.c[1]).applyAxisAngle(UP, turn);
            for (const q of m.root.children) q.userData.shade = q.castShadow;
            f.made = { root, body: m.root };
            x.made.glows.push(...m.glows);
            group.add(root);
          }
          x.base = NaN;
        }
        if (!x.made) continue;
        const show = d < FAR_M;
        if (x.made.root.visible !== show) {
          x.made.root.visible = show;
          if (x.fly?.made) x.fly.made.root.visible = show;
          changed = true;
        }
        if (d > FAR_M * 1.5) {
          drop(x);
          continue;
        }
        // 那一塊的地形載入以後高度會變準
        const base = o.heightAt(x.c);
        if (base !== x.base) {
          x.base = base;
          x.made.root.position.set(x.c[0], base, -x.c[1]);
          if (x.fly) {
            x.fly.home = craftHome(x.fly.c, x.c, x.b.heading, base);
            poseFlyer(x.fly);
          }
          changed = true;
        }
        if (x.beast && !x.beast.live && d < LIVE_M) {
          x.beast.live = grow(x, x.beast.p);
          x.beast.since = Infinity;
          x.made.root.add(x.beast.live.root);
          changed = true;
        }
        const glow = d < GLOW_M;
        for (const g of x.made.glows)
          if (g.visible !== glow) {
            g.visible = glow;
            changed = true;
          }
      }
      return changed;
    },
    animate({ ms, dt, you, eye, camera, night, still, pal }) {
      let moved = false;
      for (const x of list) {
        const l = x.beast?.live;
        if (!l || !x.beast || !x.made?.root.visible) continue;
        const p = x.beast.p;
        const home = homeOf(x, p);
        const d = Math.hypot(home[0] - you[0], home[1] - you[1]);
        x.beast.since += dt;
        const first = x.beast.since === Infinity;
        if (!first && !still) {
          if (d > MOVE_M || (d > SMOOTH_M && x.beast.since < SLOW_S)) continue;
          // 在背後、看不到的不用動（近的照樣動，轉過來才不會跳一下）
          if (camera && d > 12) {
            frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
            const r = (p.life!.roam ?? 0) + Math.max(...p.size);
            if (!frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(home[0], x.base + p.at[2] + 1, -home[1]), r))) continue;
          }
        }
        // 跟著你的小法比你近：看小法
        const now = whereOf(x);
        const by = now ?? home;
        const dog = pal && !still && Math.hypot(pal[0] - by[0], pal[1] - by[1]) + 1 < Math.hypot(you[0] - by[0], you[1] - by[1]);
        const [vp, ve] = dog ? ([[pal[0], pal[1]], pal[2]] as [Pt, number]) : [you, eye];
        l.pose({ ms, dt: first ? 0 : x.beast.since, you: [...fromBeast(x, p, vp), ve - x.base - p.at[2]], night, still });
        x.beast.since = still ? Infinity : 0;
        moved = true;
      }
      return moved;
    },
    pet: (id) => list.find((x) => x.b.id === id)?.beast?.live?.pet(),
    beasts(at, r) {
      const out: ReturnType<WoofBuilds['beasts']> = [];
      for (const x of list) {
        const p = x.beast?.p;
        const w = x.made?.root.visible && p && x.beast?.live?.where();
        if (!p || !w) continue;
        const c = whereOf(x)!;
        if (Math.hypot(c[0] - at[0], c[1] - at[1]) > r + Math.max(p.size[0], p.size[1])) continue;
        out.push({ id: x.b.id, at: c, z: x.base + p.at[2] + w.head, r: (p.size[0] + p.size[1]) / 4, body: { tail: worldOf(x, p, w.tail), nose: worldOf(x, p, w.nose), w: w.w } });
      }
      return out;
    },
    spansAt: (p) =>
      list.flatMap((x) => {
        if (distOf(x, p) > 1) return [];
        const spans = spansIn(x, p);
        const beast = x.beast;
        const in_ = beast?.live?.body(...fromBeast(x, beast.p, p));
        if (beast && in_) spans.push({ lo: in_[0] + x.base + beast.p.at[2], hi: in_[1] + x.base + beast.p.at[2], water: false, id: x.b.id * 100_000 + 99_999, piece: beast.p });
        return spans;
      }),
    pick(r, you) {
      let best: { x: Placed; hit: THREE.Intersection } | null = null;
      for (const x of list) {
        if (!x.made?.root.visible) continue;
        const hit = r.intersectObjects([...x.made.root.children, ...(x.fly?.aloft ? [] : (x.fly?.made?.body.children ?? []))].filter((m) => m instanceof THREE.Mesh && !m.userData.glow), false)[0];
        if (hit && (!best || hit.distance < best.hit.distance)) best = { x, hit };
      }
      let beast: { build: WoofBuild; distance: number } | null = null;
      for (const x of list) {
        const d = x.made?.root.visible ? (x.beast?.live?.hit(r.ray) ?? null) : null;
        if (d !== null && d < Math.min(best?.hit.distance ?? Infinity, beast?.distance ?? Infinity)) beast = { build: x.b, distance: d };
      }
      if (beast) return { ...beast, seat: null, alive: true };
      if (!best) return null;
      const { x, hit } = best;
      const p: Pt = [hit.point.x, -hit.point.z];
      const z = hit.point.y;
      // 點到的地方往裡面一點點找是哪一個零件
      const dir = r.ray.direction;
      const q: Pt = [p[0] + dir.x * 0.05, p[1] - dir.z * 0.05];
      // 開走、停在別的地方的飛船：上面的椅子先不能坐
      const s = x.fly?.at ? undefined : [...spansIn(x, p), ...spansIn(x, q)].filter((t) => t.piece.sit && z <= t.hi + 0.05 && z >= t.lo - 0.05).sort((a, b) => b.hi - a.hi)[0];
      let seat: BuildSeat | null = null;
      if (s) {
        // 面向零件的前面；坐在你點的那一段，離兩頭留一點
        const f = place({ ...s.piece, pitch: 0, roll: 0 }, [0, 1, 0]);
        const fwd = toWorld(x.b.heading, f[0] - s.piece.at[0], f[1] - s.piece.at[1]);
        const [cx, cy] = toWorld(x.b.heading, s.piece.at[0], s.piece.at[1]);
        const mid: Pt = [x.c[0] + cx, x.c[1] + cy];
        const ax: Pt = [fwd[1], -fwd[0]];
        const room = Math.max(0, s.piece.size[0] / 2 - 0.3);
        const along = Math.max(-room, Math.min(room, (p[0] - mid[0]) * ax[0] + (p[1] - mid[1]) * ax[1]));
        const at: Pt = [mid[0] + ax[0] * along, mid[1] + ax[1] * along];
        const out = s.piece.size[1] / 2 + 0.45;
        const front: Pt = [at[0] + fwd[0] * out, at[1] + fwd[1] * out];
        const ground = Math.max(o.heightAt(front), floorSpan(spansIn(x, front), s.hi - 0.35)?.hi ?? -Infinity);
        if (Math.hypot(at[0] - you[0], at[1] - you[1]) < 30) seat = { at, yaw: Math.atan2(fwd[0], fwd[1]), seat: s.hi - ground, floor: ground, front };
      }
      return { build: x.b, distance: hit.distance, seat };
    },
    craftNear(p, z, m) {
      let best: { x: Placed; d: number } | null = null;
      for (const x of list) {
        const f = x.fly;
        if (!f || f.aloft || distOf(x, p) > m + 1) continue;
        const q = f.at ?? f.home;
        if (z < q.z + f.c.lo - 1.6 || z > q.z + f.c.hi) continue;
        const [a, b] = craftLocal(f.c, q, p);
        const d = Math.hypot(Math.max(0, f.c.box[0] - a, a - f.c.box[2]), Math.max(0, f.c.box[1] - b, b - f.c.box[3]));
        if (d < m && (!best || d < best.d)) best = { x, d };
      }
      return best && nowOf(best.x);
    },
    craft(id) {
      const x = list.find((q) => q.b.id === id);
      return x ? nowOf(x) : null;
    },
    poseCraft(id, at, tilt = [0, 0], aloft = false) {
      const f = list.find((q) => q.b.id === id)?.fly;
      if (!f) return;
      Object.assign(f, { at, tilt, aloft });
      // 飛的時候影子不跟著重算（每一格重算太慢），地上的影子 park3d.ts 另外畫
      for (const m of f.made?.body.children ?? []) m.castShadow = !aloft && m.userData.shade;
      poseFlyer(f);
    },
    pilotEye(id, out) {
      const f = list.find((q) => q.b.id === id)?.fly;
      if (!f?.made) return false;
      f.made.root.updateMatrixWorld(true);
      f.made.body.localToWorld(out.set(f.c.seat[0], f.c.seat[2] + PILOT_EYE, -f.c.seat[1]));
      return true;
    },
    mateAt(id, out, onLap) {
      const f = list.find((q) => q.b.id === id)?.fly;
      if (!f?.made) return null;
      f.mate ??= mateSpot(f.pieces)!;
      const lap = onLap || !f.mate.side;
      const at = lap ? f.mate.lap : f.mate.side!;
      const t = (f.c.turn * Math.PI) / 180;
      const [s, c] = [Math.sin(t), Math.cos(t)];
      out.makeBasis(new THREE.Vector3(s, 0, -c), new THREE.Vector3(-c, 0, -s), UP).setPosition(at[0], at[2], -at[1]);
      f.made.root.updateMatrixWorld(true);
      out.premultiply(f.made.body.matrixWorld);
      return { right: (at[0] - f.c.seat[0]) * c - (at[1] - f.c.seat[1]) * s > 0, lap };
    },
    spots: () => list.map((x) => ({ c: x.c, name: x.b.name, public: x.b.public })),
    frame(id) {
      const x = list.find((q) => q.b.id === id);
      if (!x) return null;
      const boxes = x.pieces.map(pieceBox);
      // 拍照照看得到的東西多大（生物的地盤不算）
      const far = x.beast ? Math.max(1, ...boxes.flatMap(([a, b]) => [Math.hypot(a[0], a[1]), Math.hypot(b[0], b[1]), Math.hypot(a[0], b[1]), Math.hypot(b[0], a[1])])) : x.far;
      const p = x.beast?.p;
      const beast = p && { c: homeOf(x, p), z: p.at[2], r: Math.max(p.size[0], p.size[1]) / 2, hi: p.size[2], heading: x.b.heading + p.turn };
      return { build: x.b, c: x.c, base: o.heightAt(x.c), far, ...(beast ? { beast } : {}), lo: Math.min(0, ...boxes.map((b) => b[0][2])), hi: Math.max(0, ...boxes.map((b) => b[1][2])) };
    },
  };
}
