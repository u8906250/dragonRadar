/**
 * 地球 3D 裡的市政問題（公民雷達；2026-12-21 使用者說「整合公民雷達的市政問題到3D 裡面 先幫我做信義區行人遮陽傘 把目前進度畫上去」）。
 * - 公民雷達上的市政問題，在 3D 國館外面那一塊裡的：頭上一個跟雷達一樣的類型圖示，點了打開卡片（標題、地點、後續進度；資料跟雷達同一份，進 3D 時讀）
 * - 信義區行人遮陽傘（2514）照新聞、貼文的照片畫 2026-12-14 的進度（SUNSHADE）：
 *   市府路、基隆路一段、松高路口的 3 座立好了（遠雄金融中心南側 2 座、對面市民廣場那角 1 座；座數照原貼文）：白色細柱子往上張開、
 *   多邊形的平頂傘面，底下一片片三角形的板子、小圓孔、深色的三角形開口；柱子看得到焊道，市民廣場那座柱子有一段還沒漆、傘底有補土；
 *   還圍著施工圍籬（綠色網子、下面藍底白雲的圍板、紅色警示燈），市民廣場那邊有施工告示和三角錐。
 *   其他 3 處（市政大樓東北角、世貿展覽大樓東南角、101 西南角，共 5 座，新工處說照契約 2027 年 1 月中旬前完成）還沒蓋：地上淡淡的虛線圈。
 *   位置是照 OpenStreetMap 的路口、房子和照片估的（不是施工圖）；傘的大小照照片估（約 7.6 公尺寬、6 公尺高）
 * 座標都是公尺 [往東, 往北]（跟 park3d.ts 同一個原點），three.js 裡是 (東, 高, -北)。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { CIVIC_SITES, type Fence, SUNSHADE_BUILT, SUNSHADE_FENCES, SUNSHADE_PLANNED } from './civic-sites';
import { ALL_STORE_TYPES, glyphSvg, typeColor } from './topic-icons';
import type { EventOut, IssueUpdate } from './types';
import type { WoofBuild } from './woof-build';
import { hash, toEN, type Pt } from './woof-land';

/** 一個市政問題在 3D 裡怎麼畫 */
interface CivicModel {
  /** 照哪一天的進度畫 */
  asOf: string;
  /** 卡片上寫 3D 裡畫了什麼 */
  note: string;
  /** 圖示放哪（沒寫就照雷達上的位置） */
  pin?: Pt;
  build(m: Mats): { root: THREE.Object3D; blocks: Fence[] };
}

// ---- 材質（一份，大家共用）
interface Mats {
  white: THREE.MeshLambertMaterial;
  /** 傘底：從下面看只照得到地面反射的綠光（HemisphereLight 的地面色），照片上是白的，所以不照光、直接用淺灰白（晚上照 night 變暗，update） */
  under: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  seam: THREE.MeshLambertMaterial;
  rust: THREE.MeshLambertMaterial;
  green: THREE.MeshLambertMaterial;
  feet: THREE.MeshLambertMaterial;
  board: THREE.MeshLambertMaterial;
  net: THREE.MeshLambertMaterial;
  red: THREE.MeshLambertMaterial;
  cone: THREE.MeshLambertMaterial;
  coneBand: THREE.MeshLambertMaterial;
  tarp: THREE.MeshLambertMaterial;
  bag: THREE.MeshLambertMaterial;
  sign: THREE.MeshLambertMaterial;
  plan: THREE.MeshBasicMaterial;
}
const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [w, h];
  return [cv, cv.getContext('2d')!];
};
const texOf = (cv: HTMLCanvasElement, aniso: number, repeat = false): THREE.CanvasTexture => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
/** 傘底的一片（一個面一張，左右重複 CAP_SEG 次）：白色的三角形板子、細縫、小圓孔、深色的三角形開口；filler：補土的淡黃灰色塊 */
function underTex(aniso: number, filler: boolean): THREE.CanvasTexture {
  const [cv, g] = canvas(128, 128);
  g.fillStyle = '#f1f0eb';
  g.fillRect(0, 0, 128, 128);
  // 畫布上面（v=1）是傘的外緣、下面（v=0）靠柱子
  if (filler)
    for (let k = 0; k < 5; k++) {
      g.fillStyle = 'rgba(214, 205, 178, 0.75)';
      g.beginPath();
      g.ellipse(14 + hash(k + 71) * 100, 10 + hash(k + 81) * 100, 6 + hash(k + 91) * 10, 4 + hash(k + 61) * 6, hash(k + 51) * 3, 0, Math.PI * 2);
      g.fill();
    }
  g.strokeStyle = 'rgba(150, 148, 140, 0.8)';
  g.lineWidth = 1.5;
  g.beginPath();
  // 三角形板子的縫：從靠柱子的中間到外緣兩角，外緣、中間一圈
  g.moveTo(64, 128);
  g.lineTo(0, 0);
  g.moveTo(64, 128);
  g.lineTo(128, 0);
  g.moveTo(0, 60);
  g.lineTo(128, 60);
  g.moveTo(0, 60);
  g.lineTo(64, 0);
  g.lineTo(128, 60);
  g.stroke();
  // 深色的三角形開口（尖的朝柱子）
  g.fillStyle = '#34383d';
  g.beginPath();
  g.moveTo(64, 104);
  g.lineTo(44, 66);
  g.lineTo(84, 66);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(0, 40);
  g.lineTo(18, 6);
  g.lineTo(0, 6);
  g.closePath();
  g.moveTo(128, 40);
  g.lineTo(110, 6);
  g.lineTo(128, 6);
  g.closePath();
  g.fill();
  // 小圓孔
  g.fillStyle = '#4a4e54';
  for (let k = 0; k < 46; k++) {
    const [x, y] = [6 + hash(k * 2 + 7) * 116, 4 + hash(k * 2 + 8) * 120];
    if (y > 62 && y < 106 && Math.abs(x - 64) < (106 - y) * 0.55 + 4) continue;
    g.beginPath();
    g.arc(x, y, 1 + hash(k + 300) * 1.6, 0, Math.PI * 2);
    g.fill();
  }
  const t = texOf(cv, aniso, true);
  t.repeat.set(CAP_SEG, 1);
  return t;
}
/** 圍板：藍底、下面一排白雲和小樹、上面一條白邊（一片 2 公尺寬、0.95 公尺高） */
function boardTex(aniso: number): THREE.CanvasTexture {
  const [cv, g] = canvas(256, 128);
  g.fillStyle = '#2f7fd0';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#f4f7fb';
  g.fillRect(0, 0, 256, 10);
  g.fillStyle = '#58b04a';
  g.fillRect(0, 10, 256, 4);
  g.fillRect(0, 116, 256, 12);
  for (let k = 0; k < 4; k++) {
    const x = 20 + k * 64 + hash(k + 11) * 16;
    g.fillStyle = '#ffffff';
    for (const [dx, dy, r] of [
      [0, 92, 14],
      [16, 84, 17],
      [34, 90, 13],
      [18, 98, 12],
    ])
      g.beginPath(), g.arc(x + dx, dy, r, 0, Math.PI * 2), g.fill();
    // 小樹
    g.fillStyle = '#3f9a3c';
    g.beginPath();
    g.arc(x + 48, 96, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7a5a3a';
    g.fillRect(x + 47, 102, 2.5, 12);
  }
  // 小鳥
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  for (let k = 0; k < 3; k++) {
    const [x, y] = [30 + hash(k + 40) * 200, 30 + hash(k + 50) * 26];
    g.beginPath();
    g.moveTo(x - 5, y);
    g.quadraticCurveTo(x - 2, y - 4, x, y);
    g.quadraticCurveTo(x + 2, y - 4, x + 5, y);
    g.stroke();
  }
  const t = texOf(cv, aniso, true);
  return t;
}
/** 圍籬的網子：透明、綠色的方格 */
function netTex(aniso: number): THREE.CanvasTexture {
  const [cv, g] = canvas(64, 64);
  g.strokeStyle = '#4e9e36';
  g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    g.beginPath();
    g.moveTo(i * 16, 0);
    g.lineTo(i * 16, 64);
    g.moveTo(0, i * 16);
    g.lineTo(64, i * 16);
    g.stroke();
  }
  return texOf(cv, aniso, true);
}
/** 施工告示（照片上的：遮陽傘施工流程、五步、預計完成的日期） */
function signTex(aniso: number): THREE.CanvasTexture {
  const [cv, g] = canvas(192, 256);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 192, 256);
  g.fillStyle = '#1f6fb5';
  g.font = 'bold 20px sans-serif';
  g.textAlign = 'center';
  g.fillText('遮陽傘施工流程', 96, 30);
  const rows = ['#e8891a', '#4caf50', '#2f86d6', '#9c6ade', '#e0566b'];
  rows.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(14, 44 + i * 34, 164, 26);
  });
  g.fillStyle = '#c2272d';
  g.font = 'bold 17px sans-serif';
  g.fillText('預計115年12月底完成', 96, 232);
  return texOf(cv, aniso);
}
/** 還沒蓋的：地上淡淡的粉橘色虛線圈（傘面多大） */
function planTex(aniso: number): THREE.CanvasTexture {
  const [cv, g] = canvas(256, 256);
  g.strokeStyle = 'rgba(232, 137, 26, 0.85)';
  g.lineWidth = 7;
  g.setLineDash([20, 16]);
  g.beginPath();
  g.arc(128, 128, 118, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = 'rgba(232, 137, 26, 0.5)';
  g.beginPath();
  g.arc(128, 128, 9, 0, Math.PI * 2);
  g.fill();
  return texOf(cv, aniso);
}

/** 傘面幾個邊（照片上是多邊形）、柱子幾個邊（方柱倒角） */
const CAP_SEG = 16;
/** 傘底的顏色（陰影裡的白） */
const UNDER_COLOR = 0xd2d0ca;
const STEM_SEG = 8;
/** 傘的樣子（照片估的）：[半徑, 高]——柱子往上張開，接到傘底；傘底往外微微翹到外緣；外緣、平頂 */
const STEM: Array<[number, number]> = [
  [0.27, 0],
  [0.25, 1.4],
  [0.25, 2.7],
  [0.33, 3.5],
  [0.6, 4.2],
  [1.2, 4.7],
];
const UNDER: Array<[number, number]> = [
  [1.1, 4.68],
  [3.8, 5.55],
];
const TOP: Array<[number, number]> = [
  [3.8, 5.55],
  [3.85, 5.63],
  [3.85, 5.95],
  [3.6, 6.0],
  [0.001, 6.03],
];
const lathe = (pts: Array<[number, number]>, seg: number): THREE.LatheGeometry => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/** 一座遮陽傘：at 東北、tone 1 是柱子還有一段沒漆、傘底有補土（照片上市民廣場那座） */
function umbrella(m: Mats, at: Pt, tone: 0 | 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(at[0], 0, -at[1]);
  // 每座轉一點點（照片上傘面的角不是對齊的）
  g.rotation.y = hash(Math.round(at[0] * 7 + at[1] * 13)) * Math.PI;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  add(lathe(STEM, STEM_SEG), m.white);
  add(lathe(UNDER, CAP_SEG), m.under[tone]);
  add(lathe(TOP, CAP_SEG), m.white);
  // 焊道：柱子上一條直的、一圈橫的（深色）
  const a = Math.PI / STEM_SEG;
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.3, 0.02), m.seam);
  seam.position.set(Math.sin(a) * 0.252, 1.5, Math.cos(a) * 0.252);
  seam.rotation.y = a;
  g.add(seam);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.262, 0.262, 0.04, STEM_SEG, 1, true), m.seam);
  ring.position.y = 2.7;
  g.add(ring);
  if (tone === 1) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.75, STEM_SEG, 1, true), m.rust);
    band.position.y = 3.25;
    g.add(band);
  }
  return g;
}

/** 施工圍籬：每 2 公尺一片，下面藍底白雲的圍板、上面綠色網子、綠色的柱子和腳座，隔一支柱子一個紅色警示燈 */
function fence(m: Mats, f: Fence): THREE.Group {
  const g = new THREE.Group();
  const [cx, cy] = f.c;
  const [hw, hd] = [f.w / 2, f.d / 2];
  const corners: Pt[] = [
    [cx - hw, cy - hd],
    [cx + hw, cy - hd],
    [cx + hw, cy + hd],
    [cx - hw, cy + hd],
  ];
  const boards: THREE.BufferGeometry[] = [];
  const nets: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  const feet: THREE.BufferGeometry[] = [];
  const lights: THREE.BufferGeometry[] = [];
  let k = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [corners[i], corners[(i + 1) % 4]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(L / 2));
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const plane = (y0: number, h: number, rep: [number, number]): THREE.BufferGeometry => {
      const p = new THREE.PlaneGeometry(L, h);
      const uv = p.attributes.uv as THREE.BufferAttribute;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * rep[0], uv.getY(j) * rep[1]);
      p.rotateY(ang);
      p.translate(mid[0], y0 + h / 2, -mid[1]);
      return p;
    };
    boards.push(plane(0.05, 0.95, [n, 1]));
    nets.push(plane(1.0, 0.85, [L, 0.85]));
    const rail = new THREE.BoxGeometry(L, 0.05, 0.05);
    rail.rotateY(ang);
    rail.translate(mid[0], 1.86, -mid[1]);
    posts.push(rail);
    for (let j = 0; j < n; j++) {
      const p: Pt = [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n];
      const post = new THREE.BoxGeometry(0.06, 1.9, 0.06);
      post.translate(p[0], 0.95, -p[1]);
      posts.push(post);
      const foot = new THREE.BoxGeometry(0.2, 0.12, 0.6);
      foot.rotateY(ang);
      foot.translate(p[0], 0.06, -p[1]);
      feet.push(foot);
      if (k++ % 2 === 0) {
        const lamp = new THREE.SphereGeometry(0.07, 8, 6);
        lamp.translate(p[0], 1.97, -p[1]);
        lights.push(lamp);
      }
    }
  }
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, shadow = true): void => {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  add(boards, m.board);
  add(nets, m.net, false);
  add(posts, m.green);
  add(feet, m.feet);
  add(lights, m.red, false);
  return g;
}

/** 地上的雜物：藍色防水布、白色太空包、鋼板（圍籬裡面） */
function clutter(m: Mats, f: Fence, seed: number): THREE.Group {
  const g = new THREE.Group();
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, p: Pt, y: number, rot: number): void => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p[0], y, -p[1]);
    mesh.rotation.y = rot;
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  };
  const at = (k: number): Pt => [f.c[0] + (hash(seed + k * 2) - 0.5) * (f.w - 2.4), f.c[1] + (hash(seed + k * 2 + 1) - 0.5) * (f.d - 2.4)];
  put(new THREE.BoxGeometry(1.8, 0.14, 1.1), m.tarp, at(1), 0.07, hash(seed + 9) * 3);
  put(new THREE.BoxGeometry(1.2, 0.1, 0.9), m.tarp, at(2), 0.05, hash(seed + 10) * 3);
  put(new THREE.BoxGeometry(0.8, 0.65, 0.8), m.bag, at(3), 0.33, hash(seed + 11) * 3);
  put(new THREE.BoxGeometry(2.0, 0.04, 1.0), m.seam, at(4), 0.02, hash(seed + 12) * 3);
  return g;
}

/** 三角錐（橘色、白色反光帶、黑色底座） */
function cone(m: Mats, p: Pt): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p[0], 0, -p[1]);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.4), m.feet);
  base.position.y = 0.02;
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 12), m.cone);
  body.position.y = 0.39;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.12, 12, 1, true), m.coneBand);
  band.position.y = 0.42;
  for (const x of [base, body, band]) {
    x.castShadow = true;
    g.add(x);
  }
  return g;
}

/** 還沒蓋的地方：地上一圈虛線（傘面多大） */
function planned(m: Mats, p: Pt): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(7.8, 7.8);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, m.plan);
  mesh.position.set(p[0], 0.04, -p[1]);
  mesh.renderOrder = 2;
  return mesh;
}

// ---- 信義區行人遮陽傘（2514）：位置在 civic-sites.ts（worker 的市政小幫手也要知道）
const MODELS: Record<number, CivicModel> = {
  2514: {
    ...CIVIC_SITES[2514],
    build(m) {
      const root = new THREE.Group();
      for (const u of SUNSHADE_BUILT) root.add(umbrella(m, u.at, u.tone));
      SUNSHADE_FENCES.forEach((f, i) => {
        root.add(fence(m, f));
        root.add(clutter(m, f, 500 + i * 40));
      });
      // 市民廣場那邊：圍籬外面的施工告示、三角錐（照片）
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.45), m.sign);
      // 圍籬北邊外面、朝北（對著松高路的人行道）
      sign.position.set(383, 1.2, 41.36);
      sign.rotation.y = Math.PI;
      root.add(sign);
      for (const p of [
        [378.5, -41],
        [381, -40.9],
        [383.8, -41],
      ] as Pt[])
        root.add(cone(m, p));
      for (const p of SUNSHADE_PLANNED) root.add(planned(m, p));
      return { root, blocks: SUNSHADE_FENCES };
    },
  },
};

/** 3D 裡的一個市政問題 */
interface Pin {
  ev: EventOut;
  at: Pt;
  sprite: THREE.Sprite;
  model: THREE.Object3D | null;
  /** 模型的施工圍籬（擋路） */
  blocks: Fence[];
  /** 圖示近看的高度 */
  y: number;
}

/** 市政提案（2026-12-22，park3d 給）：卡片列出這一則的提案、看哪一個、請小幫手想辦法 */
export interface CivicProposals {
  /** 小幫手幫得上忙的地方（先只有國館到 101；其他地方的卡片不放提案、問建議） */
  here(at: Pt): boolean;
  of(issue: number): WoofBuild[];
  /** 3D 裡現在畫的是哪一個（null 是現況） */
  shown(issue: number): number | null;
  /** 換回現況 */
  current(issue: number): void;
  view(b: WoofBuild): void;
  /** 打開小幫手的面板：mode 問建議（ask）還是請他提案（build，沒給是這個）；text 先填好的 */
  ask(issue: number, mode?: 'ask' | 'build', text?: string): void;
  /** 市政小幫手的建議（2026-12-22）：在卡片的 box 裡列出、評分（civic-advice.ts）；close 關掉卡片 */
  advice?(box: HTMLElement, ev: EventOut, close: () => void): void;
}

/** 小地圖、大地圖上的一則市政問題 */
export interface CivicSpot {
  at: Pt;
  title: string;
  color: string;
  icon: CanvasImageSource | null;
  closed: boolean;
}

export interface Civic3D {
  group: THREE.Group;
  /** 公民雷達的市政問題（只放 ok 的地方；同一個 id 不重蓋） */
  set(list: EventOut[], ok: (p: Pt) => boolean): void;
  /** 施工圍籬擋路 */
  blocks(p: Pt): boolean;
  /** 點到哪一個（圖示、傘、圍籬）：多遠；top＝遠處的圖示（250 公尺外也點得到）；被房子擋住的點不到 */
  pick(ray: THREE.Raycaster): { distance: number; open: () => void; top: boolean } | null;
  /** 地圖上標的位置（類型顏色、圖示） */
  spots(): CivicSpot[];
  /**
   * 晚上警示燈亮；eye＝相機位置：遠的圖示放大、浮高；sees＝中間沒有房子擋住嗎，擋住的圖示不畫
   * （2026-12-22 使用者說「市政問題的圖示 隔著房子就不要再出現了」）。圖示出現、不見的時候回傳 true（要重畫）
   */
  update(night: number, eye?: THREE.Vector3, sees?: (a: [number, number, number], b: [number, number, number]) => boolean): boolean;
  /** 這幾則問題的提案要換掉現在畫的東西：模型、圍籬拿掉（看別的提案再放回來） */
  replace(ids: ReadonlySet<number>): void;
  /** 放上去的市政問題（市政小幫手找最近的一則） */
  issues(): Array<{ id: number; title: string; at: Pt; closed: boolean }>;
  /** 卡片開著的話照現在的提案重寫 */
  refresh(): void;
  /** 打開這一則的卡片（沒放上去回傳 false） */
  open(id: number): boolean;
  /** 收起卡片 */
  close(): void;
  dispose(): void;
}

const dateFmt = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' });
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const issueType = (ev: EventOut): string | null => {
  const t = ev.extra?.type;
  return typeof t === 'string' ? t : null;
};

/** 頭上的圖示：白邊的圓、類型的顏色、白色的小圖示（跟雷達一樣） */
/** 結案的市政問題：灰色的小點 */
const CLOSED_COLOR = '#9aa0a6';
const isClosed = (ev: EventOut): boolean => typeof ev.extra?.closed_at === 'number';
function pinSprite(ev: EventOut): THREE.Sprite {
  const key = issueType(ev) ?? 'road';
  const closed = isClosed(ev);
  const color = closed ? CLOSED_COLOR : (typeColor(key) ?? '#e8891a');
  const [cv, g] = canvas(128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const draw = (img?: HTMLImageElement): void => {
    g.clearRect(0, 0, 128, 128);
    g.beginPath();
    g.arc(64, 64, 58, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = '#ffffff';
    g.stroke();
    if (img) g.drawImage(img, 22, 22, 84, 84);
    t.needsUpdate = true;
  };
  draw();
  const img = new Image();
  // 結案的只有一個小灰點（跟雷達一樣，2026-12-22 使用者說的）
  if (!closed) img.onload = () => draw(img);
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 20 20" width="128" height="128">${glyphSvg(key, '#ffffff')}</svg>`)}`;
  // 不受霧影響（遠的時候才看得出顏色、圖示）
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(1.6, 1.6, 1);
  s.renderOrder = 3;
  return s;
}

/**
 * 這則市政問題在 3D 的哪裡、要看多高（park3d 的「在 3D 看」站到它前面看）：有畫模型的照模型（遮陽傘看傘面），其他的看頭上的圖示
 */
export const issueView = (id: number, lat: number, lng: number): { at: Pt; y: number } => ({ at: MODELS[id]?.pin ?? toEN(lat, lng), y: MODELS[id] ? 4.5 : 2.4 });

/** game：這一則有小遊戲（滅鼠行動、守住果菜市場；2026-12-28 使用者說也可以從 3D 進入遊戲）就有名稱，卡片多一個按鈕 */
export function createCivic3d(o: { root: HTMLElement; anisotropy: number; onOpen?: () => void; floor?: (p: Pt) => number; proposals?: CivicProposals; game?: { name: (issue: number) => string | null; play: (issue: number) => void } }): Civic3D {
  const A = o.anisotropy;
  const lam = (p: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial(p);
  const m: Mats = {
    white: lam({ color: 0xf1f0eb, flatShading: true }),
    under: [new THREE.MeshBasicMaterial({ color: UNDER_COLOR, map: underTex(A, false), side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ color: UNDER_COLOR, map: underTex(A, true), side: THREE.DoubleSide })],
    seam: lam({ color: 0x4b4038 }),
    rust: lam({ color: 0x8a5a3c, flatShading: true }),
    green: lam({ color: 0x5fae3e }),
    feet: lam({ color: 0x3d7f2c }),
    board: lam({ map: boardTex(A), side: THREE.DoubleSide }),
    net: lam({ map: netTex(A), side: THREE.DoubleSide, transparent: true, alphaTest: 0.35 }),
    red: lam({ color: 0xd9271c, emissive: 0xff3322, emissiveIntensity: 0.2 }),
    cone: lam({ color: 0xf26a1b }),
    coneBand: lam({ color: 0xf4f4f0 }),
    tarp: lam({ color: 0x5b93d8 }),
    bag: lam({ color: 0xe9e7df }),
    sign: lam({ map: signTex(A), side: THREE.DoubleSide }),
    plan: new THREE.MeshBasicMaterial({ map: planTex(A), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
  };
  const group = new THREE.Group();
  group.name = 'civic';
  const pins = new Map<number, Pin>();
  let fences: Fence[] = [];
  let replaced: ReadonlySet<number> = new Set();
  let opened: Pin | null = null;
  const fencesNow = (): void => {
    fences = [...pins.entries()].flatMap(([id, p]) => (replaced.has(id) ? [] : p.blocks));
  };
  let lastNight = -1;

  // ---- 卡片
  const card = document.createElement('div');
  card.className = 'p3d-civic';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  o.root.append(card);
  const close = (): void => {
    card.hidden = true;
    opened = null;
  };
  card.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-close]')) return close();
    const pin = opened;
    const P = o.proposals;
    if (pin && t.closest('[data-game]')) {
      close();
      return o.game?.play(pin.ev.id);
    }
    if (!pin || !P) return;
    const view = t.closest<HTMLElement>('[data-view]');
    const b = view && P.of(pin.ev.id).find((x) => x.id === Number(view.dataset.view));
    if (b) {
      close();
      P.view(b);
    } else if (view?.dataset.view === '0') {
      close();
      P.current(pin.ev.id);
    } else if (t.closest('[data-ask]')) {
      close();
      P.ask(pin.ev.id);
    }
  });
  card.addEventListener('pointerdown', (e) => e.stopPropagation());
  card.addEventListener('keydown', (e) => e.stopPropagation());
  /** 市民提案：小幫手替這一則蓋的解決方案，平均幾顆星、管理員採用了沒；點「看」在 3D 裡換成這一個 */
  function proposalsHtml(id: number): string {
    const P = o.proposals;
    if (!P) return '';
    const list = P.of(id);
    const now = P.shown(id);
    const rows = list.map((b) => {
      const tag = b.decision === 'adopted' ? '・已採用' : b.decision === 'rejected' ? '・不採用' : b.public ? '' : '・草稿';
      const score = b.public ? (b.votes ? `★ ${b.stars}（${b.votes} 人）` : '還沒有人評分') : '';
      return `<li><span>${esc(b.name)}<br><small>${esc(`${score}${tag}`.replace(/^・/, ''))}</small></span>${b.id === now ? '<small>正在看</small>' : `<button type="button" class="chip" data-view="${b.id}">看</button>`}</li>`;
    });
    // 提案一律取代現在的東西（2026-12-22）：第一個是現況，換回來看
    if (rows.length) rows.unshift(`<li><span>現況<br><small>${MODELS[id] ? `照 ${esc(MODELS[id].asOf)} 的進度畫的` : '現在的樣子'}</small></span>${now === null ? '<small>正在看</small>' : '<button type="button" class="chip" data-view="0">看</button>'}</li>`);
    return `<div class="p3d-c-props"><b>市民提案${list.length ? `（${list.length}）` : ''}</b>${rows.length ? `<ul>${rows.join('')}</ul>` : '<div class="p3d-c-note">還沒有人提案。可以請小幫手想辦法、在這裡蓋出來，大家評分，最後由管理員決定採不採用。</div>'}<button type="button" class="chip primary" data-ask>請小幫手想辦法</button></div>`;
  }
  function openCard(pin: Pin): void {
    const ev = pin.ev;
    const model = MODELS[ev.id];
    const type = ALL_STORE_TYPES.find((t) => t.key === issueType(ev))?.label ?? '其他';
    const more = Array.isArray(ev.extra?.more_places) ? (ev.extra.more_places as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const ups: IssueUpdate[] = [...(ev.updates ?? [])].sort((a, b) => b.postedAt - a.postedAt);
    const when = (t: number): string => dateFmt.format(new Date(t * 1000));
    const link = (url: string, text: string): string => (/^https:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
    card.setAttribute('aria-label', ev.title);
    card.innerHTML = `<div class="p3d-b-head"><b>${esc(ev.title)}</b><button type="button" class="chip" data-close aria-label="關閉">✕</button></div>
      <div class="p3d-c-meta">公民雷達・${esc(type)}</div>
      <div><b>地點</b><ul>${[ev.placeText, ...more].map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>
      ${model ? `<div><b>3D 裡畫的進度（${esc(model.asOf)}）</b><div class="p3d-c-note">${esc(model.note)}</div></div>` : ''}
      ${o.game?.name(ev.id) ? `<button type="button" class="chip primary" data-game>玩「${o.game.name(ev.id)}」</button>` : ''}
      ${o.proposals?.here(pin.at) ? proposalsHtml(ev.id) : ''}
      ${o.proposals?.here(pin.at) && o.proposals.advice ? '<div class="p3d-c-advice"></div>' : ''}
      ${ups.length ? `<div><b>後續進度</b><ul>${ups.map((u) => `<li>${esc(when(u.postedAt))}　${link(u.permalink, u.title)}${u.username ? `<small>　@${esc(u.username)}</small>` : ''}</li>`).join('')}</ul></div>` : ''}
      <div class="p3d-c-meta">原貼文：${link(ev.post.permalink ?? '', `${ev.post.username ? `@${ev.post.username} ` : ''}${when(ev.post.postedAt)}`)}</div>`;
    opened = pin;
    const ab = card.querySelector<HTMLElement>('.p3d-c-advice');
    if (ab) o.proposals?.advice?.(ab, ev, close);
    card.hidden = false;
    o.onOpen?.();
  }

  /** 上次算擋不擋得到時鏡頭在哪裡 */
  const sawFrom = new THREE.Vector3(NaN, NaN, NaN);
  return {
    group,
    set(list, ok) {
      sawFrom.setScalar(NaN);
      for (const ev of list) {
        if (pins.has(ev.id)) {
          pins.get(ev.id)!.ev = ev;
          continue;
        }
        const model = MODELS[ev.id];
        const at = model?.pin ?? toEN(ev.lat, ev.lng);
        if (!ok(at)) continue;
        const sprite = pinSprite(ev);
        // 圖示在傘的上面（有模型的），其他的在頭上一點；沒寫地點的（放在台北市政府裡面，2026-12-22）浮在市政府的屋頂上
        const y = (model ? 8.2 : ev.extra?.no_place === true ? 54 : 3.4) + (o.floor?.(at) ?? 0);
        sprite.position.set(at[0], y, -at[1]);
        group.add(sprite);
        let root: THREE.Object3D | null = null;
        let blocks: Fence[] = [];
        if (model) {
          const b = model.build(m);
          [root, blocks] = [b.root, b.blocks];
          root.visible = !replaced.has(ev.id);
          group.add(root);
        }
        pins.set(ev.id, { ev, at, sprite, model: root, blocks, y });
      }
      fencesNow();
    },
    replace(ids) {
      replaced = ids;
      for (const [id, p] of pins) if (p.model) p.model.visible = !ids.has(id);
      fencesNow();
    },
    issues: () => [...pins.values()].map((p) => ({ id: p.ev.id, title: p.ev.title, at: p.at, closed: isClosed(p.ev) })),
    refresh() {
      if (opened && !card.hidden) openCard(opened);
    },
    open(id) {
      const pin = pins.get(id);
      if (pin) openCard(pin);
      return !!pin;
    },
    blocks: (p) => fences.some((f) => Math.abs(p[0] - f.c[0]) < f.w / 2 + 0.25 && Math.abs(p[1] - f.c[1]) < f.d / 2 + 0.25),
    pick(ray) {
      let best: { distance: number; open: () => void; top: boolean } | null = null;
      for (const pin of pins.values()) {
        const hit = ray.intersectObjects([...(pin.sprite.visible ? [pin.sprite] : []), ...(pin.model?.visible ? [pin.model] : [])], true)[0];
        if (hit && (!best || hit.distance < best.distance)) best = { distance: hit.distance, open: () => openCard(pin), top: hit.object === pin.sprite && hit.distance > 90 };
      }
      return best;
    },
    spots: () =>
      [...pins.values()].map((p) => ({ at: p.at, title: p.ev.title, color: isClosed(p.ev) ? CLOSED_COLOR : (typeColor(issueType(p.ev) ?? 'road') ?? '#e8891a'), icon: (p.sprite.material.map?.image as HTMLCanvasElement | undefined) ?? null, closed: isClosed(p.ev) })),
    update(night, eye, sees) {
      let changed = false;
      // 有沒有被房子擋住：鏡頭動了半公尺以上才重算
      const look = !!eye && !!sees && !(eye.distanceTo(sawFrom) < 0.5);
      if (look) sawFrom.copy(eye);
      // 遠的圖示（2026-12-22 使用者說小地圖、3D 都要找得到市政問題）：越遠越大、浮高一點
      if (eye) {
        for (const pin of pins.values()) {
          const d = Math.hypot(eye.x - pin.at[0], -eye.z - pin.at[1]);
          const k = isClosed(pin.ev) ? Math.min(6, Math.max(0.7, d * 0.012)) : Math.min(30, Math.max(1.6, d * 0.045));
          pin.sprite.scale.set(k, k, 1);
          pin.sprite.position.y = pin.y + Math.max(0, k - 1.6) * 0.9;
          if (!look) continue;
          const seen = sees([eye.x, -eye.z, eye.y], [pin.at[0], pin.at[1], pin.y]);
          if (seen !== pin.sprite.visible) changed = true;
          pin.sprite.visible = seen;
        }
      }
      if (Math.abs(night - lastNight) < 0.01) return changed;
      lastNight = night;
      m.red.emissiveIntensity = 0.2 + night * 0.9;
      for (const u of m.under) u.color.setHex(UNDER_COLOR).multiplyScalar(1 - night * 0.8);
      return true;
    },
    close,
    dispose() {
      card.remove();
    },
  };
}
