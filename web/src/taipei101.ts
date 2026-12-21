/**
 * 3D 國館看得到的台北 101（2026-11-30 使用者說「幫我把國館的101畫出來」，晚上照使用者給的照片）：只在地球的 3D 國館（汪星是荒廢的城市，不畫）。
 * 位置、各段的高度和外框照 OpenStreetMap（© OpenStreetMap contributors，101 的 building:part）：
 * - 中心在 park3d 原點（O）往東 525.4、往北 -633.8 公尺，整棟比正南北轉了 -1.46 度
 * - 主體 0～386 公尺，外框約 54 公尺見方、四個角各兩階缺角（CORNER_IN、CORNER_MID 照外框量的比例）；386～391 公尺一圈平台約 49 公尺
 * - 頂部 391～439 公尺約 21.5 公尺見方；439～448 公尺約 14 公尺寬；448～508 公尺尖塔
 * OSM 的主體是直直一根：八節（每節 8 層樓、往外斜 7 度，公開資料）是照這個畫的，一層樓當 4.2 公尺，八節在 117.2～386 公尺，
 * 每節上面照 386 公尺的平台約 50 公尺寬、底下照 7 度算約 41.7 公尺；底座從地面 54 公尺往上收到第一節的底（估的）。
 * 白天是藍綠色玻璃；晚上照使用者的照片：八節冰藍白色（每節上緣一圈白邊、一層層樓板的線、零星亮著的窗），
 * 轉角缺角一條線（每節底下最濃，看得到的那個轉角是一條線、兩邊的轉角只看得到底下的點），平台白色、轉角那頭有顏色，
 * 頂部方塊每面兩排白色橫條，上面一節白色，尖塔白色、最頂端暖黃色的燈。照片上是紅色（週一），線、平台兩頭、頂部方塊照星期幾換顏色（DAY_COLORS）。
 * 離國館八百多公尺：不用場景的霧（700 公尺外就整片白了），自己照天邊的顏色淡淡蒙一層（越低越濃，底下融進地平線），晚上燈光蒙得少
 */
import * as THREE from 'three';

type Pt = [number, number];
/** 中心（公尺，往東、往北，跟 park3d 同一個原點） */
const CENTER: Pt = [525.4, -633.8];
/** 整棟轉了幾度（往東、往北的平面上逆時針為正） */
const TURN = (-1.46 * Math.PI) / 180;
/** 一層樓幾公尺、一節幾層、幾節 */
const FLOOR = 4.2;
const SEG_FLOORS = 8;
const SEG_N = 8;
const SEG_H = SEG_FLOORS * FLOOR;
/** 八節的最上面（OSM 主體的高度）、最下面（底座的頂） */
const SEG_TOP = 386;
const BASE_TOP = SEG_TOP - SEG_N * SEG_H;
/** 半寬（公尺）：地面（OSM 主體外框）、每節上面（照 386 公尺的平台）、每節底下（往外斜 7 度） */
const HALF_GROUND = 27;
const HALF_SEG_TOP = 25;
const HALF_SEG_BOTTOM = HALF_SEG_TOP - SEG_H * Math.tan((7 * Math.PI) / 180);
/** 平台、頂部、上面那節：[底, 頂, 半寬] */
const DECK: [number, number, number] = [SEG_TOP, 391, 24.5];
const CROWN: [number, number, number] = [391, 439, 10.75];
const CAP: [number, number, number] = [439, 448, 7];
/** 霧從離鏡頭多遠開始蒙、多遠蒙滿（公尺，水平距離；國館中間離 101 約 830 公尺） */
const HAZE_NEAR = 120;
const HAZE_FAR = 650;
/** 尖塔：底、頂、底下和上面的半徑 */
const SPIRE: [number, number, number, number] = [448, 508, 1.6, 0.45];
/** 轉角兩階缺角（半寬的比例）：第一階往內到 CORNER_IN、第二階到 CORNER_MID（OSM 外框：21.2、23.6 公尺／27 公尺） */
const CORNER_IN = 0.79;
const CORNER_MID = 0.875;

/** 外框的一段：正面（四邊）或轉角（缺角的四小段），u 從這一段的頭到尾 0～1 */
type Run = { pts: Pt[]; corner: boolean };
/** 有缺角的正方形（半寬 1），逆時針：右邊、右上角、上面、左上角…（四個角照順時針方向的兩階） */
const notched = (): Run[] => {
  const [a, t] = [CORNER_IN, CORNER_MID];
  const runs: Run[] = [];
  // 四個方向：從右邊開始逆時針，每一邊後面接一個角
  for (let k = 0; k < 4; k++) {
    const rot = (p: Pt): Pt => {
      const [c, s] = [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)];
      return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
    };
    runs.push({ pts: [rot([1, -a]), rot([1, a])], corner: false });
    runs.push({ pts: [rot([1, a]), rot([t, a]), rot([t, t]), rot([a, t]), rot([a, 1])], corner: true });
  }
  return runs;
};
/** 正方形（半寬 1）：四邊，沒有轉角 */
const square = (): Run[] => [0, 1, 2, 3].map((k) => {
  const p = (q: number): Pt => [Math.cos(((k + q) * Math.PI) / 2 - Math.PI / 4) * Math.SQRT2, Math.sin(((k + q) * Math.PI) / 2 - Math.PI / 4) * Math.SQRT2];
  return { pts: [p(0), p(1)], corner: false };
});
/** 八角形（半徑 1） */
const octagon = (): Run[] => Array.from({ length: 8 }, (_, k) => {
  const p = (q: number): Pt => [Math.cos(((k + q) * Math.PI) / 4 + Math.PI / 8), Math.sin(((k + q) * Math.PI) / 4 + Math.PI / 8)];
  return { pts: [p(0), p(1)], corner: false };
});

/** 平面（半寬 1 的形狀）放大、轉向、移到 101 的位置 → three 的 x（往東）、z（往南） */
const place = ([a, b]: Pt, s: number): Pt => {
  const [c, n] = [Math.cos(TURN), Math.sin(TURN)];
  const e = CENTER[0] + (a * c - b * n) * s;
  const north = CENTER[1] + (a * n + b * c) * s;
  return [e, -north];
};

/** 一段上下（y0～y1）、下面半寬 s0、上面 s1 的柱子：正面、轉角分開（不同的貼圖），v 從 v0 到 v1（貼圖重複幾次） */
function frustum(runs: Run[], y0: number, y1: number, s0: number, s1: number, v1 = 1): { face: THREE.BufferGeometry; corner: THREE.BufferGeometry | null; lid: THREE.BufferGeometry } {
  const out = { face: { p: [] as number[], uv: [] as number[] }, corner: { p: [] as number[], uv: [] as number[] } };
  for (const r of runs) {
    const o = r.corner ? out.corner : out.face;
    const lens = r.pts.slice(1).map((p, i) => Math.hypot(p[0] - r.pts[i][0], p[1] - r.pts[i][1]));
    const total = lens.reduce((x, y) => x + y, 0);
    let at = 0;
    r.pts.slice(1).forEach((p, i) => {
      const q = r.pts[i];
      const [u0, u1] = [at / total, (at + lens[i]) / total];
      at += lens[i];
      const [b0, b1, t0, t1] = [place(q, s0), place(p, s0), place(q, s1), place(p, s1)];
      o.p.push(b0[0], y0, b0[1], b1[0], y0, b1[1], t1[0], y1, t1[1], b0[0], y0, b0[1], t1[0], y1, t1[1], t0[0], y1, t0[1]);
      o.uv.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
    });
  }
  const geo = (o: { p: number[]; uv: number[] }): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
    g.computeVertexNormals();
    return g;
  };
  // 上面的蓋子：從中心拉扇形（形狀對中心是星形的）
  const ring = runs.flatMap((r) => r.pts.slice(0, -1)).map((p) => place(p, s1));
  const [cx, cz] = place([0, 0], 1);
  const lid: number[] = [];
  const luv: number[] = [];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    lid.push(cx, y1, cz, q[0], y1, q[1], p[0], y1, p[1]);
    luv.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
  });
  return { face: geo(out.face), corner: out.corner.p.length ? geo(out.corner) : null, lid: geo({ p: lid, uv: luv }) };
}

/** 畫一張貼圖（w×h，畫的時候 y 往下；貼圖的 v = 0 在下面） */
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [w, h];
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
/** 台北現在星期幾（0 是週日） */
const taipeiDay = (): number => new Date(Date.now() + 8 * 3600_000).getUTCDay();
/** 固定的亂數（亮著的窗每次都一樣） */
const rand = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** 白天的玻璃：藍綠色，一層層樓板的線、直的窗框；floors 是一張貼圖幾層樓，rim 是最上面一圈淺色的邊 */
const glassDay = (floors: number, rim: boolean): THREE.CanvasTexture =>
  canvasTex(128, 256, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#6f9e9b');
    grd.addColorStop(1, '#4f807f');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(30,60,62,0.45)';
    for (let i = 0; i < floors; i++) g.fillRect(0, Math.round((i * 256) / floors), 128, 3);
    g.fillStyle = 'rgba(30,60,62,0.25)';
    for (let x = 0; x < 128; x += 16) g.fillRect(x, 0, 1, 256);
    if (rim) {
      g.fillStyle = '#b9c9c6';
      g.fillRect(0, 0, 128, 8);
    }
  });
/** 晚上的一節（照片）：冰藍白色、上面亮一點，上緣一圈白邊和一個個小凸起，樓板的線暗一點，零星亮著的窗 */
const segNight = (): THREE.CanvasTexture =>
  canvasTex(128, 256, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#d8fbff');
    grd.addColorStop(0.25, '#a8eef6');
    grd.addColorStop(1, '#5fb6c8');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(20,60,80,0.4)';
    for (let i = 1; i < SEG_FLOORS; i++) g.fillRect(0, Math.round((i * 256) / SEG_FLOORS), 128, 3);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 70; i++) if (rand(i) < 0.6) g.fillRect(Math.floor(rand(i + 100) * 120), Math.floor(rand(i + 200) * 31) * 8 + 10, 6, 3);
    g.fillRect(0, 0, 128, 7);
    for (let x = 8; x < 128; x += 24) {
      g.beginPath();
      g.arc(x, 8, 5, 0, Math.PI * 2);
      g.fill();
    }
  });
/**
 * 每天的顏色（2026-11-30 使用者說照星期幾換顏色）：101 一週七天照彩虹的七個顏色，週一紅、週二橙、週三黃、週四綠、週五藍、週六靛、週日紫
 * （照台北時間的星期幾；陣列照 getUTCDay，0 是週日）。照片上紅色的地方（轉角的線、平台兩頭、頂部方塊）都換成當天的顏色，這是我判斷的，
 * 冰藍白的八節、頂部的白色橫條不換
 */
const DAY_COLORS = ['#a64dff', '#ff2236', '#ff8a1f', '#ffd21f', '#2fe05a', '#2f7dff', '#4b3cff'];
/** 兩個顏色照比例混（t = 0 是 a） */
const mix = (a: string, b: string, t: number): string => {
  const n = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t)).join(',')})`;
};
/** 晚上的轉角缺角（照片）：兩邊跟正面一樣冰藍，中間一條當天顏色的線（上面淡、每一節底下最濃），上緣白邊 */
const cornerNight = (color: string): THREE.CanvasTexture =>
  canvasTex(64, 256, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#d8fbff');
    grd.addColorStop(0.25, '#a8eef6');
    grd.addColorStop(1, '#5fb6c8');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 256);
    const line = g.createLinearGradient(0, 0, 0, 256);
    line.addColorStop(0, mix(color, '#ffffff', 0.45));
    line.addColorStop(0.55, mix(color, '#ffffff', 0.3));
    line.addColorStop(1, mix(color, '#ffffff', 0.08));
    g.fillStyle = line;
    g.fillRect(22, 0, 20, 256);
    g.fillStyle = color;
    g.fillRect(19, 176, 26, 80);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 6);
  });
/**
 * 晚上的底座：跟八節一樣冰藍白、往下暗一點（不要比八節亮；照片上從國館看被樹擋住）。
 * 2026-12-21 走得到 101 腳下了，使用者說「101可以亮起來嗎」：原本淡淡的深藍（#2f6f82），靠近看下半截像沒開燈，改亮
 */
const baseNight = (): THREE.CanvasTexture =>
  canvasTex(64, 256, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#a8eef6');
    grd.addColorStop(0.5, '#78c9d8');
    grd.addColorStop(1, '#4f9fb3');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 256);
    g.fillStyle = 'rgba(20,60,80,0.4)';
    for (let i = 0; i < 26; i++) g.fillRect(0, Math.round((i * 256) / 26), 64, 2);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 40; i++) if (rand(i + 400) < 0.5) g.fillRect(Math.floor(rand(i + 500) * 58), Math.floor(rand(i + 600) * 26) * (256 / 26) + 3, 5, 2);
  });
/** 晚上的平台：白色，兩頭（轉角那邊）當天的顏色 */
const deckNight = (color: string): THREE.CanvasTexture =>
  canvasTex(128, 16, (g) => {
    g.fillStyle = '#f2fbff';
    g.fillRect(0, 0, 128, 16);
    g.fillStyle = mix(color, '#ffffff', 0.12);
    g.fillRect(0, 0, 12, 16);
    g.fillRect(116, 0, 12, 16);
  });
/** 晚上的頂部：當天顏色的方塊，每面中間偏上兩排白色橫條（左右各一組） */
const crownNight = (color: string): THREE.CanvasTexture =>
  canvasTex(128, 256, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = mix(color, '#ffffff', 0.9);
    for (let i = 0; i < 8; i++) {
      const y = 46 + i * 18;
      g.fillRect(14, y, 44, 7);
      g.fillRect(70, y, 44, 7);
    }
    g.fillStyle = mix(color, '#ffffff', 0.3);
    g.fillRect(0, 0, 128, 10);
  });
const flat = (color: string): THREE.CanvasTexture => canvasTex(4, 4, (g) => {
  g.fillStyle = color;
  g.fillRect(0, 0, 4, 4);
});
/** 尖塔最頂端的燈：暖黃色的光暈 */
const glowTex = (): THREE.CanvasTexture =>
  canvasTex(64, 64, (g) => {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,250,230,1)');
    grd.addColorStop(0.25, 'rgba(255,214,140,0.85)');
    grd.addColorStop(0.6, 'rgba(255,170,80,0.25)');
    grd.addColorStop(1, 'rgba(255,150,60,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  });

export interface Taipei101 {
  group: THREE.Group;
  /** 天色變了：night 0～1（晚上燈亮）、天邊的顏色（遠處蒙上這個顏色） */
  update: (night: number, horizon: THREE.Color) => void;
}

export function buildTaipei101(): Taipei101 {
  const group = new THREE.Group();
  group.name = 'taipei101';
  // 汪星彎的時候不要把這幾個大三角形切小（汪星也不畫）
  group.userData.noCut = true;
  const haze = { color: { value: new THREE.Color() }, amt: { value: 0.4 }, low: { value: 0.75 } };
  /** 遠處的霧：跟場景的霧同一個地方蒙上天邊的顏色，越低越濃（地面那邊整片融進地平線） */
  const hazed = <M extends THREE.Material>(m: M): M => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uHaze = haze.color;
      sh.uniforms.uHazeAmt = haze.amt;
      sh.uniforms.uHazeLow = haze.low;
      // 2026-12-21 走得到 101 腳下了（earth-city3d.ts）：霧照離鏡頭多遠（水平）蒙，從國館看（八百多公尺）跟原本一樣，走近就清楚
      sh.vertexShader = `varying float vHazeY;\nvarying float vHazeD;\n${sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vec4 hazeW = modelMatrix * vec4(transformed, 1.0);\n  vHazeY = hazeW.y;\n  vHazeD = length(hazeW.xz - cameraPosition.xz);')}`;
      sh.fragmentShader = `uniform vec3 uHaze;\nuniform float uHazeAmt;\nuniform float uHazeLow;\nvarying float vHazeY;\nvarying float vHazeD;\n${sh.fragmentShader.replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, clamp(uHazeAmt + uHazeLow * (1.0 - smoothstep(0.0, 110.0, vHazeY)), 0.0, 1.0) * smoothstep(${HAZE_NEAR.toFixed(1)}, ${HAZE_FAR.toFixed(1)}, vHazeD));`,
      )}`;
    };
    m.customProgramCacheKey = () => 'taipei101-haze-d';
    return m;
  };
  const lit: THREE.MeshLambertMaterial[] = [];
  /** 白天照光的玻璃（day），晚上自己發光（night，emissiveIntensity 照天色調） */
  const glass = (day: THREE.Texture, night: THREE.Texture, side: THREE.Side = THREE.FrontSide): THREE.MeshLambertMaterial => {
    const m = hazed(new THREE.MeshLambertMaterial({ map: day, emissiveMap: night, emissive: 0xffffff, emissiveIntensity: 0, fog: false, side }));
    lit.push(m);
    return m;
  };
  const add = (g: THREE.BufferGeometry | null, m: THREE.Material): void => {
    if (!g) return;
    const mesh = new THREE.Mesh(g, m);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  };

  const day8 = glassDay(SEG_FLOORS, true);
  const dayCorner = glassDay(SEG_FLOORS, false);
  const segMat = glass(day8, segNight(), THREE.DoubleSide);
  const cornerMat = glass(dayCorner, flat('#000000'), THREE.DoubleSide);
  const lidMat = glass(flat('#7d9896'), flat('#cdeff4'));
  // 底座：地面往上收到第一節的底，26 層樓
  const base = frustum(notched(), 0, BASE_TOP, HALF_GROUND, HALF_SEG_BOTTOM);
  const baseMat = glass(glassDay(26, false), baseNight(), THREE.DoubleSide);
  add(base.face, baseMat);
  add(base.corner, glass(glassDay(26, false), baseNight(), THREE.DoubleSide));
  // 八節：每節底下窄、上面寬（往外斜 7 度）
  for (let i = 0; i < SEG_N; i++) {
    const y0 = BASE_TOP + i * SEG_H;
    const f = frustum(notched(), y0, y0 + SEG_H, HALF_SEG_BOTTOM, HALF_SEG_TOP);
    add(f.face, segMat);
    add(f.corner, cornerMat);
    add(f.lid, lidMat);
  }
  // 平台
  const deck = frustum(notched(), DECK[0], DECK[1], DECK[2], DECK[2]);
  const deckMat = glass(flat('#9fb3b1'), flat('#000000'), THREE.DoubleSide);
  add(deck.face, deckMat);
  const deckCornerMat = glass(flat('#9fb3b1'), flat('#000000'), THREE.DoubleSide);
  add(deck.corner, deckCornerMat);
  add(deck.lid, lidMat);
  // 頂部（晚上紅色）、上面那節（白色）
  const crown = frustum(square(), CROWN[0], CROWN[1], CROWN[2], CROWN[2]);
  const crownMat = glass(glassDay(12, false), flat('#000000'), THREE.DoubleSide);
  add(crown.face, crownMat);
  add(crown.lid, lidMat);
  const cap = frustum(octagon(), CAP[0], CAP[1], CAP[2], CAP[2] * 0.82);
  const whiteMat = glass(flat('#a9b6b5'), flat('#f4fbff'), THREE.DoubleSide);
  add(cap.face, whiteMat);
  add(cap.lid, whiteMat);
  // 尖塔：細細的白色，最頂端一顆暖黃色的燈
  const [sx, sz] = place([0, 0], 1);
  const spireGeo = new THREE.CylinderGeometry(SPIRE[3], SPIRE[2], SPIRE[1] - SPIRE[0], 10);
  spireGeo.translate(sx, (SPIRE[0] + SPIRE[1]) / 2, sz);
  add(spireGeo, glass(flat('#b8c0c2'), flat('#f6fbff')));
  const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }));
  tip.position.set(sx, SPIRE[1] - 4, sz);
  tip.scale.set(22, 22, 1);
  tip.visible = false;
  group.add(tip);
  group.updateMatrixWorld(true);

  /** 換成那一天的燈（每天的貼圖畫過就留著） */
  const dayTex = new Map<number, THREE.Texture[]>();
  let shownDay = -1;
  const setDay = (d: number): void => {
    if (d === shownDay) return;
    shownDay = d;
    let t = dayTex.get(d);
    if (!t) dayTex.set(d, (t = [cornerNight(DAY_COLORS[d]), deckNight(DAY_COLORS[d]), flat(mix(DAY_COLORS[d], '#ffffff', 0.12)), crownNight(DAY_COLORS[d])]));
    [cornerMat.emissiveMap, deckMat.emissiveMap, deckCornerMat.emissiveMap, crownMat.emissiveMap] = t;
  };
  setDay(taipeiDay());

  return {
    group,
    update(night, horizon) {
      setDay(taipeiDay());
      haze.color.value.copy(horizon);
      // 白天蒙多一點（遠的樓看起來淡淡的），晚上燈光蒙得少（2026-11-30 使用者說太亮：燈 1.1 → 0.7、晚上多蒙一點）
      haze.amt.value = 0.42 - 0.22 * night;
      haze.low.value = 0.75 - 0.25 * night;
      for (const m of lit) m.emissiveIntensity = 0.7 * night;
      tip.material.opacity = 0.7 * night;
      tip.visible = night > 0.02;
    },
  };
}
