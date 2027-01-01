/**
 * 小遊戲「守住果菜市場」的畫面（2027-01-01 使用者說「好 放塔防守 先做果菜市場這個」）：從南邊斜斜往下看市場和前面的巷子，
 * 點屋頂請蔬果、點路上放高麗菜、派小法拿事實卡片。規則在 td-sim.ts（伺服器照同一份重算），模型在 td-models3d.ts；
 * 面板、排行榜的樣子跟「滅鼠行動」同一套（styles.css .rg）
 */
import * as THREE from 'three';
import { ratBoard, ratFinish, ratStart } from './api';
import { FramePace } from './frame-pace';
import { boardHtml, esc } from './game-board';
import { canvasTex, plainMaterial, softTex } from './rat-models3d';
import { FIRST_COINS, type GamePrize, type RatBoard, WEEK_COINS } from './rat-rules';
import { RatSounds } from './rat-sound';
import { TD_FACTS } from './td-facts';
import { cardGeometry, foeGeometry, pupGeometry, recycledGeometry, ribbons, stallGeometry, type TdMap, townGeometry, vegGeometry } from './td-models3d';
import { TD_STAGES, TD_TITLE, type TdStageId } from './td-rules';
import { FASTEST, type FoeKind, FOES, HEARTS, HZ, TD_POINTS, TdSim, type TdResult, type TdStage, type Veg, VEGS, WAVE_DEFS, WAVES } from './td-sim';
import market from './td-stages/market.json';

const STAGE_DATA: Record<TdStageId, TdStage> = { market };
type TdFinish = TdResult & GamePrize;

export interface TdGameOptions {
  stage: TdStageId;
  /** 管理 token（還沒開放的時候要） */
  token?: string;
  onReady: () => void;
  onExit: () => void;
  onCoins: (have: number) => void;
  onCard: (card: NonNullable<GamePrize['card']>) => void;
  onIssue: (id: number) => void;
}

/** 房子畫多高（真的幾成；太高會擋住後面的巷子） */
const LIFT = 0.42;
/** 一定要看得到的範圍：西、南、東、北（離中間幾公尺） */
const VIEW = [-89, -142, 82, 140];
const PITCH = (57 * Math.PI) / 180;
/** 蔬果、話術、小法放大幾倍畫 */
const SIZE: Record<FoeKind | 'veg' | 'dog' | 'card', number> = { veg: 1.7, horn: 1.75, paper: 2, banner: 1.5, balloon: 1.7, boss: 2.7, dog: 1.75, card: 1.6 };
/** 往後仰多少：從上面看得到臉 */
const TILT = 0.45;
/** 氣球飄多高 */
const FLY_Y = 17;
/** 下一波有什麼：寫短一點，從哪裡來看地圖上的箭頭 */
const SHORT: Record<FoeKind, string> = { horn: '大聲公', paper: '紙團', banner: '布條', balloon: '氣球', boss: '特大號大聲公' };
const KINDS: readonly FoeKind[] = ['horn', 'paper', 'banner', 'balloon', 'boss'];
const ROOF_VEGS: readonly Veg[] = ['potato', 'onion', 'chili'];
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const STALL_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18l1 5a3 3 0 0 1-5 2 3.400 3.400 0 0 1-5 0 3.400 3.400 0 0 1-5 0 3 3 0 0 1-5-2z" fill="#e5604d"/><path d="M4.500 12.500V21h15v-8.500" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const BASKET_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10a5 5 0 0 1 10 0" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.500 10h19L19.500 20.500h-15z" fill="#d79a4c" stroke="currentColor" stroke-width="1.500"/><path d="M8 13v5M12 13v5M16 13v5" stroke="currentColor" stroke-width="1.500"/></svg>';

export function openTdGame(o: TdGameOptions): () => void {
  const S = STAGE_DATA[o.stage];
  const info = TD_STAGES[o.stage];
  const touch = matchMedia('(pointer: coarse)').matches;
  const root = document.createElement('div');
  root.className = `rg td${touch ? ' rg-touch' : ''}`;
  root.innerHTML = `
    <div class="td-hud" hidden>
      <div class="td-stats"><span class="td-hearts" title="還在的菜攤">${STALL_SVG}<b></b></span><span class="td-cash" title="菜籃">${BASKET_SVG}<b></b></span></div>
      <div class="td-score"></div>
      <div class="td-pops"></div>
      <button type="button" class="td-card" hidden></button>
      <div class="rg-say" hidden></div>
      <div class="td-bar"></div>
    </div>
    <div class="rg-corner"><button type="button" class="chip td-fast" hidden aria-pressed="false">2 倍速</button><button type="button" class="chip rg-pause" hidden>暫停</button><button type="button" class="chip rg-mute"></button></div>
    <div class="rg-panel" role="dialog" aria-modal="true" hidden></div>
    <small class="rg-attrib">街道、房子：<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></small>`;
  document.body.appendChild(root);
  const $ = <T extends Element>(s: string): T => root.querySelector(s) as T;
  const sound = new RatSounds();

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch {
    root.remove();
    o.onExit();
    alert('這個瀏覽器不能顯示 3D（沒有 WebGL）');
    return () => {};
  }
  const canvas = renderer.domElement;
  root.prepend(canvas);
  const pace = new FramePace();
  const finePx = Math.min(devicePixelRatio, 2);
  const setFine = (): void => renderer.setPixelRatio(Math.min(finePx, Math.max(1, finePx * pace.scale)));
  setFine();
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.shadowMap.enabled = true;
  // 影子只有房子和攤子的，不會動：蓋好畫一次
  renderer.shadowMap.autoUpdate = false;

  // ---- 場景：早上的市場
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#efe6d2');
  const camera = new THREE.PerspectiveCamera(24, 1, 20, 4000);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xe2cfae, 1.75);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.position.set(-130, 230, 90);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 10, far: 600 });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.5;
  scene.add(hemi, sun);
  const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
  const toy = plainMaterial(0.16);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#e6dabf' }));
  ground.receiveShadow = true;
  scene.add(ground);
  const shadeTex = softTex('rgba(60,40,30,0.5)', 'rgba(60,40,30,0)', 0.25);
  const flat = (color: string, opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });

  let sim = new TdSim(S, 1);
  let closed = false;
  const M4 = new THREE.Matrix4();
  const [P3, S3, Q4] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion()];
  const UP = new THREE.Vector3(0, 1, 0);
  const many = (g: THREE.BufferGeometry, m: THREE.Material, n: number): THREE.InstancedMesh => {
    const x = new THREE.InstancedMesh(g, m, n);
    x.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    x.frustumCulled = false;
    x.count = 0;
    scene.add(x);
    return x;
  };

  // ---- 話術走的路上淡淡的底色、下一波的箭頭
  const wayMesh = new THREE.Mesh(ribbons(S.routes.map((p) => ({ w: 8.5, p })), 0.1), flat('#f4ead6', 0.85));
  wayMesh.renderOrder = 1;
  scene.add(wayMesh);
  const arrowGeo = new THREE.ShapeGeometry(new THREE.Shape([[-2.4, -1.6], [0, 1.2], [2.4, -1.6], [2.4, 0.4], [0, 3.2], [-2.4, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2);
  const arrows = many(arrowGeo, flat('#e5604d', 0.9), 160);
  arrows.renderOrder = 2;
  const lenOf = (f: readonly number[]): number[] => f.reduce<number[]>((l, _, i) => (i % 2 ? l : [...l, i ? l[l.length - 1] + Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]) : 0]), []);
  const lens = S.routes.map(lenOf);
  /** 路上第 d 公尺在哪、往哪裡 */
  function onWay(r: number, d: number): { x: number; y: number; dx: number; dy: number } {
    const [f, l] = [S.routes[r], lens[r]];
    let k = 0;
    while (k < l.length - 2 && d > l[k + 1]) k++;
    const t = clamp((d - l[k]) / (l[k + 1] - l[k] || 1), 0, 1);
    const [dx, dy] = [f[k * 2 + 2] - f[k * 2], f[k * 2 + 3] - f[k * 2 + 1]];
    return { x: f[k * 2] + dx * t, y: f[k * 2 + 1] + dy * t, dx, dy };
  }
  function drawArrows(now: number): void {
    let n = 0;
    if (state === 'build')
      for (const r of WAVE_DEFS[sim.wave].routes) {
        const all = lens[r][lens[r].length - 1];
        for (let d = (now / 90) % 15; d < all - 4 && n < 160; d += 15) {
          const p = onWay(r, d);
          M4.compose(P3.set(p.x, 0.35, -p.y), Q4.setFromAxisAngle(UP, Math.atan2(-p.dx, p.dy)), S3.setScalar(1.25));
          arrows.setMatrixAt(n++, M4);
        }
      }
    arrows.count = n;
    arrows.instanceMatrix.needsUpdate = true;
  }

  // ---- 菜攤：市場門口兩邊，遠的先被帶走
  const gate = S.routes[0].slice(-2);
  const stallAt = Array.from({ length: HEARTS }, (_, i) => gate[0] + (i % 2 ? 1 : -1) * (13 + Math.floor(i / 2) * 11.5));
  const stalls = stallAt.map((x, i) => {
    const m = new THREE.Mesh(stallGeometry(i), lit);
    m.position.set(x, 0, -(gate[1] - 7));
    m.castShadow = true;
    scene.add(m);
    return m;
  });

  // ---- 可以放的地方：屋頂、路上
  const at = (i: number): { x: number; y: number; z: number } => {
    const r = S.spots.length;
    return i < r ? { x: S.spots[i][0], y: S.spots[i][1], z: S.spots[i][2] * LIFT } : { x: S.walls[i - r][0], y: S.walls[i - r][1], z: 0.2 };
  };
  const nSpots = S.spots.length + S.walls.length;
  const padTex = (wall: boolean): THREE.CanvasTexture =>
    canvasTex(128, 128, (g) => {
      g.fillStyle = wall ? 'rgba(122,184,80,0.5)' : 'rgba(255,255,255,0.62)';
      g.strokeStyle = wall ? '#4d8a35' : '#8a6a4c';
      g.lineWidth = 7;
      g.setLineDash([17, 11]);
      g.beginPath();
      g.arc(64, 64, 54, 0, 7);
      g.fill();
      g.stroke();
      g.setLineDash([]);
      g.lineWidth = 11;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(64, 42);
      g.lineTo(64, 86);
      g.moveTo(42, 64);
      g.lineTo(86, 64);
      g.stroke();
    });
  const padMat = [false, true].map((w) => new THREE.MeshBasicMaterial({ map: padTex(w), transparent: true, depthWrite: false }));
  const padGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pads = Array.from({ length: nSpots }, (_, i) => {
    const p = at(i);
    const wall = i >= S.spots.length;
    const m = new THREE.Mesh(padGeo, padMat[wall ? 1 : 0]);
    m.position.set(p.x, p.z + 0.35, -p.y);
    m.scale.setScalar(wall ? 9 : 11);
    m.renderOrder = 3;
    scene.add(m);
    return m;
  });
  const vegGeo = new Map<string, THREE.BufferGeometry>();
  const geoOf = (v: Veg, level: number): THREE.BufferGeometry => {
    const k = `${v}${level}`;
    if (!vegGeo.has(k)) vegGeo.set(k, vegGeometry(v, level));
    return vegGeo.get(k)!;
  };
  /** 每一點上面的蔬果：丟東西時彈一下、剛來時跳一下 */
  const veg = pads.map((pad) => {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), toy);
    m.position.copy(pad.position);
    m.visible = false;
    scene.add(m);
    const shade = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false }));
    shade.position.copy(pad.position);
    shade.position.y += 0.05;
    shade.scale.setScalar(13);
    shade.renderOrder = 3;
    shade.visible = false;
    scene.add(shade);
    return { m, shade, key: '', hop: 0, kick: 0, turn: 0 };
  });
  const ringGeo = new THREE.RingGeometry(0.975, 1, 72).rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2);
  const ring = new THREE.Group();
  const ringMat = [flat('#2c6e9b', 0.95), flat('#4aa3d8', 0.13)];
  for (const m of ringMat) m.depthTest = false;
  ring.add(new THREE.Mesh(ringGeo, ringMat[0]), new THREE.Mesh(discGeo, ringMat[1]));
  ring.children.forEach((c) => (c.renderOrder = 20));
  ring.visible = false;
  scene.add(ring);
  const pickMat = flat('#ffb02e', 0.95);
  pickMat.depthTest = false;
  const pick = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 40).rotateX(-Math.PI / 2), pickMat);
  pick.renderOrder = 21;
  pick.visible = false;
  scene.add(pick);
  // 洋蔥的味道：一圈淡黃
  const smell = many(discGeo, flat('#f5d65a', 0.17), S.spots.length);
  smell.renderOrder = 2;

  function drawPlots(dt: number, now: number): void {
    let smells = 0;
    sim.plots.forEach((p, i) => {
      const v = veg[i];
      const key = p.veg ? `${p.veg}${p.level}` : '';
      if (key !== v.key) {
        if (key) {
          v.m.geometry = geoOf(p.veg!, p.level);
          v.hop = 1;
        }
        v.key = key;
        v.m.visible = v.shade.visible = !!key;
      }
      pads[i].visible = !key && (state === 'build' || state === 'play' || state === 'pause');
      if (!key) return;
      v.hop = Math.max(0, v.hop - dt * 2.6);
      v.kick = Math.max(0, v.kick - dt * 5);
      const stun = p.stun > 0;
      const breath = Math.sin(now / 420 + i * 1.7) * 0.025;
      const sq = v.kick * 0.2 - Math.sin(v.hop * Math.PI) * 0.22;
      const hurt = p.veg === 'cabbage' ? 0.72 + 0.28 * (p.hp / VEGS.cabbage.lv[p.level].hit) : 1;
      v.m.scale.set((1 + sq) * SIZE.veg * hurt, (1 - sq + breath) * SIZE.veg * hurt, (1 + sq) * SIZE.veg * hurt);
      v.m.position.y = pads[i].position.y + Math.sin(v.hop * Math.PI) * 5;
      v.turn += -v.turn * Math.min(1, dt * 1.4);
      v.m.rotation.set(-TILT, v.turn, stun ? Math.sin(now / 50) * 0.16 : 0);
      if (p.veg === 'onion' && !stun) {
        const r = VEGS.onion.lv[p.level].range * (0.97 + Math.sin(now / 600 + i) * 0.03);
        M4.compose(P3.set(S.spots[i][0], 0.25, -S.spots[i][1]), Q4.identity(), S3.set(r, 1, r));
        smell.setMatrixAt(smells++, M4);
      }
    });
    smell.count = smells;
    smell.instanceMatrix.needsUpdate = true;
  }

  // ---- 話術
  const MOST = 80;
  const herd = Object.fromEntries(KINDS.map((k) => [k, many(foeGeometry(k), toy, k === 'boss' ? 4 : MOST)])) as Record<FoeKind, THREE.InstancedMesh>;
  const shades = many(padGeo, new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false }), MOST + 2);
  shades.renderOrder = 4;
  const barGeo = new THREE.PlaneGeometry(1, 1);
  const barMat = (c: string): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true });
  const [barBack, barFill] = [many(barGeo, barMat('#3a2f36'), MOST + 10), many(barGeo, barMat('#7ed957'), MOST + 10)];
  barBack.renderOrder = 30;
  barFill.renderOrder = 31;
  const was = new Map<number, [number, number]>();
  const turnOf = new Map<number, number>();
  const WHITE = new THREE.Color(1, 1, 1);
  const SLOWED = new THREE.Color(0.72, 0.84, 1);
  let bars = 0;
  function bar(x: number, y: number, z: number, w: number, k: number): void {
    if (bars >= MOST + 10) return;
    M4.compose(P3.set(x, y, z), camera.quaternion, S3.set(w + 0.8, 2, 1));
    barBack.setMatrixAt(bars, M4);
    const full = Math.max(0.02, k) * w;
    P3.set(-(w - full) / 2, 0, 0.1).applyQuaternion(camera.quaternion).add(S3.set(x, y, z));
    M4.compose(P3, camera.quaternion, S3.set(full, 1.2, 1));
    barFill.setMatrixAt(bars++, M4);
  }
  function drawFoes(k: number, dt: number, now: number): void {
    const n = { horn: 0, paper: 0, banner: 0, balloon: 0, boss: 0 };
    let sh = 0;
    bars = 0;
    for (const f of sim.foes) {
      const m = herd[f.kind];
      const i = n[f.kind];
      if (i >= m.instanceMatrix.count) continue;
      n[f.kind]++;
      const p = was.get(f.id) ?? [f.x, f.y];
      const [x0, y0] = [p[0] + (f.x - p[0]) * k, p[1] + (f.y - p[1]) * k];
      const [dx, dy] = [f.x - p[0], f.y - p[1]];
      // 臉儘量朝著你：往旁邊走才側過去
      const want = Math.hypot(dx, dy) < 0.01 ? 0 : clamp(Math.atan2(dx, Math.abs(dy) + 0.15), -1.05, 1.05);
      const turn = (turnOf.get(f.id) ?? want) + (want - (turnOf.get(f.id) ?? want)) * Math.min(1, dt * 7);
      turnOf.set(f.id, turn);
      // 每個走在路的不同邊，才不會疊成一條線
      const side = (((f.id * 7) % 5) - 2) * 1.05;
      const [x, y] = [x0 + side * (Math.abs(dy) > Math.abs(dx) ? 1 : 0), y0 + side * (Math.abs(dy) > Math.abs(dx) ? 0 : 1)];
      const fly = f.kind === 'balloon';
      const step = now / (f.kind === 'paper' ? 105 : f.kind === 'boss' ? 260 : 150) + f.id * 1.9;
      const size = SIZE[f.kind] * (f.extra ? 0.85 : 1);
      const hop = fly ? FLY_Y * Math.min(1, f.d / 20) + Math.sin(now / 500 + f.id) * 1.2 : Math.abs(Math.sin(step)) * (f.stop >= 0 ? 0.35 : f.kind === 'paper' ? 1.7 : 0.9) * size;
      Q4.setFromEuler(new THREE.Euler(-TILT + (f.stop >= 0 ? 0.18 * Math.sin(step * 2) : 0), turn, f.kind === 'paper' ? 0.25 * Math.sin(step) : 0.09 * Math.sin(step)));
      M4.compose(P3.set(x, hop + 0.2, -y), Q4, S3.setScalar(size));
      m.setMatrixAt(i, M4);
      m.setColorAt(i, f.slow ? SLOWED : WHITE);
      M4.compose(P3.set(x, 0.3, -y), Q4.identity(), S3.setScalar((f.kind === 'banner' ? 9 : 6.5) * size * (fly ? 0.6 : 0.95)));
      if (sh < MOST) shades.setMatrixAt(sh++, M4);
      if (f.hp < f.max - 0.01 || f.kind === 'boss') bar(x, hop + (fly ? 9.8 : f.kind === 'paper' ? 5.2 : 7.6) * size, -y, f.kind === 'boss' ? 16 : 8, f.hp / f.max);
    }
    sim.plots.forEach((p, i) => {
      if (p.veg === 'cabbage' && p.hp < VEGS.cabbage.lv[p.level].hit - 0.01) bar(veg[i].m.position.x, 13, veg[i].m.position.z, 11, p.hp / VEGS.cabbage.lv[p.level].hit);
    });
    for (const kind of KINDS) {
      const m = herd[kind];
      m.count = n[kind];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    // 小法的影子也在這裡
    M4.compose(P3.set(dog.position.x, 0.3, dog.position.z), Q4.identity(), S3.setScalar(11));
    if (dog.visible) shades.setMatrixAt(sh++, M4);
    shades.count = sh;
    shades.instanceMatrix.needsUpdate = true;
    barBack.count = barFill.count = bars;
    barBack.instanceMatrix.needsUpdate = barFill.instanceMatrix.needsUpdate = true;
  }

  // ---- 丟出去的東西
  const ammo = { potato: many(new THREE.SphereGeometry(1.35, 10, 8), new THREE.MeshLambertMaterial({ color: '#e8954a', emissive: '#7a3d10' }), 60), chili: many(new THREE.SphereGeometry(1.8, 10, 8), new THREE.MeshLambertMaterial({ color: '#ff5a36', emissive: '#a12a10' }), 40) };
  function drawShots(k: number): void {
    const n = { potato: 0, chili: 0 };
    for (const s of sim.shots) {
      const kind = s.splash ? 'chili' : 'potato';
      const m = ammo[kind];
      if (n[kind] >= m.instanceMatrix.count) continue;
      const t = clamp(1 - (s.left - k) / s.total, 0, 1);
      const a = at(s.from);
      const foe = sim.foes.find((f) => f.id === s.foe);
      const high = (foe?.kind === 'balloon' ? FLY_Y + 6 : 4) * t + (a.z + 7) * (1 - t);
      M4.makeTranslation(a.x + (s.x - a.x) * t, high + Math.sin(t * Math.PI) * (s.splash ? 15 : 6), -(a.y + (s.y - a.y) * t));
      m.setMatrixAt(n[kind]++, M4);
    }
    for (const kind of ['potato', 'chili'] as const) {
      ammo[kind].count = n[kind];
      ammo[kind].instanceMatrix.needsUpdate = true;
    }
  }

  // ---- 小法、卡片
  const dog = new THREE.Group();
  const pup = pupGeometry();
  const dogBody = new THREE.Mesh(pup.body, toy);
  dog.add(dogBody);
  const legs = [[-0.7, 1], [0.7, 1], [-0.7, -1.3], [0.7, -1.3]].map(([x, z]) => {
    const l = new THREE.Mesh(pup.leg, toy);
    l.position.set(x, 1.6, z);
    dog.add(l);
    return l;
  });
  const carried = new THREE.Mesh(cardGeometry(), toy);
  carried.scale.setScalar(0.55);
  carried.position.set(0, 1.6, 4.6);
  dog.add(carried);
  dog.scale.setScalar(SIZE.dog);
  scene.add(dog);
  const card = new THREE.Mesh(cardGeometry(), toy);
  card.scale.setScalar(SIZE.card);
  card.visible = false;
  scene.add(card);
  const dogWas = [0, 0];
  let dogTurn = 0;
  function drawDog(k: number, dt: number, now: number): void {
    const g = sim.dog;
    const [x, y] = [dogWas[0] + (g.x - dogWas[0]) * k, dogWas[1] + (g.y - dogWas[1]) * k];
    const [dx, dy] = [g.x - dogWas[0], g.y - dogWas[1]];
    const home = g.state === 'home';
    const run = !home && !g.bark && g.state !== 'grab';
    if (run && Math.hypot(dx, dy) > 0.01) {
      const want = Math.atan2(dx, -dy);
      let a = want - dogTurn;
      a -= Math.round(a / (Math.PI * 2)) * Math.PI * 2;
      dogTurn += a * Math.min(1, dt * 12);
    } else if (home) dogTurn += -dogTurn * Math.min(1, dt * 5);
    const step = now / 70;
    dog.position.set(x + (home ? 6 : 0), run ? Math.abs(Math.sin(step)) * 1 : g.bark ? Math.abs(Math.sin(now / 90)) * 0.8 : 0, -y + (home ? 7 : 0));
    dog.rotation.set((home ? -TILT : -0.15) - (g.bark ? 0.12 * Math.abs(Math.sin(now / 90)) : 0), dogTurn, 0);
    legs.forEach((l, i) => (l.rotation.x = run ? Math.sin(step + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.8 : 0));
    carried.visible = g.state === 'back';
    card.visible = sim.card.on && !sim.card.home && (g.state === 'home' || g.state === 'go' || g.state === 'grab');
    if (card.visible) {
      card.position.set(sim.card.x, 1.2 + Math.sin(now / 320) * 0.9, -sim.card.y);
      card.rotation.set(-TILT, Math.sin(now / 900) * 0.7, 0);
    }
  }

  // ---- 一下子就不見的：噗的一團、回收紙、炸開的圈
  interface Show { x: THREE.Object3D; t: number; life: number; run: (k: number) => void; mats: THREE.Material[] }
  let shows: Show[] = [];
  const puffTex = softTex('rgba(255,255,255,0.95)', 'rgba(255,255,255,0)', 0.45);
  const add = (x: THREE.Object3D, life: number, mats: THREE.Material[], run: (k: number) => void): void => {
    scene.add(x);
    shows.push({ x, t: 0, life, run, mats });
  };
  function puff(x: number, y: number, z: number, size: number, color = 0xffffff): void {
    const g = new THREE.Group();
    const mat = new THREE.SpriteMaterial({ map: puffTex, color, transparent: true, depthWrite: false });
    for (let i = 0; i < 5; i++) g.add(new THREE.Sprite(mat));
    add(g, 0.45, [mat], (k) => {
      const e = 1 - (1 - k) ** 2;
      g.children.forEach((s, i) => {
        const a = (i / 5) * Math.PI * 2;
        s.position.set(x + Math.cos(a) * 3.4 * e * size, z + 3 + 2 * e * size, -y + Math.sin(a) * 3.4 * e * size);
        s.scale.setScalar((3 + 4 * e) * size);
      });
      mat.opacity = 1 - k ** 2;
    });
  }
  const paperGeo = recycledGeometry();
  function recycled(x: number, y: number, z: number): void {
    const mat = toy.clone();
    mat.onBeforeCompile = toy.onBeforeCompile;
    mat.transparent = true;
    const m = new THREE.Mesh(paperGeo, mat);
    add(m, 1.1, [mat], (k) => {
      m.position.set(x, z * Math.max(0, 1 - k * 2.4) + Math.abs(Math.sin(Math.min(1, k * 2.4) * Math.PI)) * 5, -y);
      m.rotation.y = k * 3;
      m.scale.setScalar(1.35);
      mat.opacity = Math.min(1, (1 - k) * 3);
    });
  }
  function blast(x: number, y: number, r: number, color: string): void {
    const mats = [flat(color, 0.6), flat(color, 0.9)];
    const g = new THREE.Group();
    g.add(new THREE.Mesh(discGeo, mats[0]), new THREE.Mesh(ringGeo, mats[1]));
    g.position.set(x, 0.6, -y);
    add(g, 0.42, mats, (k) => {
      g.scale.setScalar(r * (0.35 + 0.65 * (1 - (1 - k) ** 3)));
      mats[0].opacity = 0.5 * (1 - k);
      mats[1].opacity = 0.9 * (1 - k);
    });
  }
  function drawShows(dt: number): void {
    shows = shows.filter((s) => {
      s.t += dt;
      if (s.t < s.life) {
        s.run(s.t / s.life);
        return true;
      }
      scene.remove(s.x);
      for (const m of s.mats) m.dispose();
      return false;
    });
  }

  // ---- 鏡頭：把整個範圍放進上面的數字和下面那排按鈕中間；可以兩指放大、拖著看
  let [w, h] = [1, 1];
  let zoom = 1;
  const pan = new THREE.Vector2();
  const base = { x: 0, z: 0, d: 700 };
  const DIR = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
  const look = (): void => {
    const t = P3.set(base.x + pan.x, 0, base.z + pan.y);
    camera.position.copy(t).addScaledVector(DIR, base.d / zoom);
    camera.lookAt(t);
    camera.updateMatrixWorld();
  };
  const V = new THREE.Vector3();
  const toScreen = (x: number, y: number, z: number): [number, number] => {
    V.set(x, z, -y).project(camera);
    return [((V.x + 1) / 2) * w, ((1 - V.y) / 2) * h];
  };
  /** 一公尺在螢幕上幾點 */
  const perM = (): number => h / (2 * Math.tan((camera.fov * Math.PI) / 360) * (base.d / zoom));
  const wide = (): boolean => w > h && h < 520;
  function fit(): void {
    const [z0, px, py] = [zoom, pan.x, pan.y];
    zoom = 1;
    pan.set(0, 0);
    // 橫的手機：按鈕在右邊
    const room = wide() ? [8, 46, w - 264, h - 10] : [6, 58, w - 6, h - (w < 700 ? 158 : 136)];
    for (let i = 0; i < 14; i++) {
      look();
      const pts = [[VIEW[0], VIEW[1], 0], [VIEW[2], VIEW[1], 0], [VIEW[0], VIEW[3], 9], [VIEW[2], VIEW[3], 9]].map(([x, y, z]) => toScreen(x, y, z));
      const [x0, x1] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
      const [y0, y1] = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
      const k = Math.max((x1 - x0) / (room[2] - room[0]), (y1 - y0) / (room[3] - room[1]));
      const m = perM();
      base.x += ((x0 + x1) / 2 - (room[0] + room[2]) / 2) / m;
      base.z += ((y0 + y1) / 2 - (room[1] + room[3]) / 2) / m / Math.sin(PITCH);
      base.d *= k;
    }
    zoom = z0;
    pan.set(px, py);
    hold();
  }
  /** 放大後不要拖出去 */
  function hold(): void {
    zoom = clamp(zoom, 1, 2.6);
    const k = (1 - 1 / zoom) / 2;
    pan.x = clamp(pan.x, -(VIEW[2] - VIEW[0]) * k, (VIEW[2] - VIEW[0]) * k);
    pan.y = clamp(pan.y, -(VIEW[3] - VIEW[1]) * k, (VIEW[3] - VIEW[1]) * k);
    look();
  }
  const resize = (): void => {
    [w, h] = [root.clientWidth || 1, root.clientHeight || 1];
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit();
  };

  // ---- 按鈕上的小圖：同一個模型畫一張
  const icons: Record<string, string> = {};
  function drawIcons(): void {
    const px = 112;
    const cam = new THREE.PerspectiveCamera(24, 1, 1, 100);
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xffffff, 0xe2cfae, 1.75), sun.clone());
    renderer.setPixelRatio(1);
    renderer.setSize(px, px, false);
    renderer.setClearColor(0x000000, 0);
    for (const v of [...ROOF_VEGS, 'cabbage'] as Veg[]) {
      const m = new THREE.Mesh(geoOf(v, 0), toy);
      s.add(m);
      cam.position.set(0, 7.5, 24);
      cam.lookAt(0, 4, 0);
      renderer.render(s, cam);
      icons[v] = canvas.toDataURL();
      s.remove(m);
    }
    setFine();
  }

  // ---- 狀態
  type State = 'menu' | 'build' | 'play' | 'pause' | 'facts' | 'end';
  let state: State = 'menu';
  let fast = false;
  let spot = -1;
  const hud = $<HTMLElement>('.td-hud');
  const panel = $<HTMLElement>('.rg-panel');
  const barEl = $<HTMLElement>('.td-bar');
  const sayEl = $<HTMLElement>('.rg-say');
  const cardBtn = $<HTMLButtonElement>('.td-card');
  const set = (el: Element, t: string): void => {
    if (el.textContent !== t) el.textContent = t;
  };
  let sayTill = 0;
  function say(t: string, ms = 1300): void {
    sayEl.hidden = !t;
    sayEl.textContent = t;
    sayTill = performance.now() + ms;
  }
  /** 地圖上飄起來的字 */
  function pop(t: string, x: number, y: number, z: number, cls = ''): void {
    const box = $<HTMLElement>('.td-pops');
    if (box.childElementCount > 26) return;
    const [sx, sy] = toScreen(x, y, z);
    const el = document.createElement('b');
    el.className = cls;
    el.textContent = t;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    el.addEventListener('animationend', () => el.remove());
    box.append(el);
  }

  // ---- 下面那一排：下一波、選蔬果、升級、小法
  let barKey = '';
  const coin = (n: number): string => `<i class="td-n">${BASKET_SVG}${n}</i>`;
  function waveText(): string {
    const d = WAVE_DEFS[sim.wave];
    const [left, right] = [d.routes.includes(0), d.routes.some((r) => r > 0)];
    return `<span>從${left && right ? '兩邊' : left ? '左邊' : '右邊'}來</span><small>${d.foes.map(([k, n]) => (k === 'boss' ? SHORT[k] : `${SHORT[k]} ${n}`)).join('、')}</small>`;
  }
  function dogText(): string {
    const g = sim.dog;
    if (sim.card.home) return '事實拿到了，把剩下的話術打完';
    if (!sim.card.on) return '事實卡片快出現了';
    if (g.state === 'home') return '派小法去拿事實卡片，話術才會停';
    if (g.bark) return '小法旁邊有話術，先清掉';
    return g.state === 'back' ? '小法帶著卡片跑回來了' : '小法出發了';
  }
  function levelText(v: Veg, k: number): string {
    const [a, b] = [VEGS[v].lv[k], VEGS[v].lv[k + 1]];
    if (!b) return '最高級了';
    if (v === 'onion') return `更慢（${Math.round((1 - a.slow) * 100)}% → ${Math.round((1 - b.slow) * 100)}%）、聞得更遠`;
    if (v === 'cabbage') return `耐力 ${a.hit} → ${b.hit}，補滿`;
    return `一下 ${a.hit} → ${b.hit}，丟更遠${v === 'chili' ? '、炸更大' : ''}`;
  }
  function drawBar(): void {
    const p = spot >= 0 ? sim.plots[spot] : null;
    const key = p ? `${spot}|${p.veg}|${p.level}|${p.veg ? sim.cash >= (sim.upCost(spot) ?? Infinity) : ROOF_VEGS.map((v) => sim.cash >= VEGS[v].lv[0].cost).join()}|${p.veg ? sim.sellCash(spot) : ''}|${sim.cash >= VEGS.cabbage.lv[0].cost}` : state === 'build' ? `b${sim.wave}` : `w${dogText()}|${sim.waiting}`;
    if (key === barKey) return;
    barKey = key;
    if (p?.veg) {
      const v = VEGS[p.veg];
      const up = sim.upCost(spot);
      barEl.innerHTML = `<div class="td-one"><img src="${icons[p.veg]}" alt=""><div><b>${v.name}　${p.level + 1} 級</b><small>${levelText(p.veg, p.level)}</small></div><button type="button" class="td-x" data-do="close" aria-label="關閉">✕</button></div>
        <div class="td-acts">${up === null ? '' : `<button type="button" class="td-btn main" data-do="up"${sim.cash < up ? ' disabled' : ''}>升級 ${coin(up)}</button>`}<button type="button" class="td-btn" data-do="sell">收掉 ${coin(sim.sellCash(spot))}</button></div>`;
    } else if (p) {
      const list: readonly Veg[] = sim.isWall(spot) ? ['cabbage'] : ROOF_VEGS;
      barEl.innerHTML = `<div class="td-pick n${list.length}">${list
        .map((v) => `<button type="button" data-veg="${v}"${sim.cash < VEGS[v].lv[0].cost ? ' disabled' : ''}><img src="${icons[v]}" alt=""><b>${VEGS[v].name}</b><small>${VEGS[v].note}</small>${coin(VEGS[v].lv[0].cost)}</button>`)
        .join('')}</div><button type="button" class="td-x" data-do="close" aria-label="關閉">✕</button>`;
    } else if (state === 'build') barEl.innerHTML = `<div class="td-next"><div>${waveText()}</div><button type="button" class="rg-go" data-do="next">開始第 ${sim.wave + 1} 波</button></div>`;
    else barEl.innerHTML = `<div class="td-next"><div><small>還有 ${sim.waiting} 個話術</small><span>${dogText()}</span></div></div>`;
  }
  function choose(i: number): void {
    spot = i;
    const on = i >= 0;
    pick.visible = on;
    ring.visible = false;
    if (on) {
      const p = at(i);
      pick.position.set(p.x, p.z + 0.5, -p.y);
      pick.scale.setScalar(i >= S.spots.length ? 11 : 14);
      const q = sim.plots[i];
      if (!sim.isWall(i)) {
        ring.visible = true;
        ring.position.set(p.x, 0.5, -p.y);
        ring.scale.setScalar(q.veg ? VEGS[q.veg].lv[q.level].range : VEGS.potato.lv[0].range);
      }
    }
    drawBar();
  }
  barEl.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-do], [data-veg]');
    if (!t || t.disabled) return;
    if (t.dataset.veg) {
      if (sim.build(spot, t.dataset.veg as Veg)) choose(-1);
    } else if (t.dataset.do === 'up') {
      if (sim.upgrade(spot)) choose(spot);
    } else if (t.dataset.do === 'sell') {
      if (sim.sell(spot)) choose(-1);
    } else if (t.dataset.do === 'close') choose(-1);
    else if (t.dataset.do === 'next' && sim.next()) {
      state = 'play';
      choose(-1);
    }
    react();
  });
  const send = (): void => {
    if (state === 'play' && sim.fetch()) {
      sound.play('bark');
      react();
    }
  };
  cardBtn.addEventListener('click', send);

  // ---- 點地圖、拖、兩指放大
  const downs = new Map<number, [number, number]>();
  let moved = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    downs.set(e.pointerId, [e.clientX, e.clientY]);
    if (downs.size === 1) moved = 0;
    else moved = 99;
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = downs.get(e.pointerId);
    if (!p) return;
    const [dx, dy] = [e.clientX - p[0], e.clientY - p[1]];
    if (downs.size === 1) {
      moved += Math.hypot(dx, dy);
      if (moved > 9) {
        pan.x -= dx / perM();
        pan.y -= dy / perM() / Math.sin(PITCH);
      }
    } else if (downs.size === 2) {
      const other = [...downs.entries()].find(([id]) => id !== e.pointerId)![1];
      const a = Math.hypot(p[0] - other[0], p[1] - other[1]);
      const b = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      if (a > 10) zoomAt(b / a, (e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2);
      pan.x -= dx / 2 / perM();
      pan.y -= dy / 2 / perM() / Math.sin(PITCH);
    }
    downs.set(e.pointerId, [e.clientX, e.clientY]);
    hold();
  });
  function zoomAt(k: number, x: number, y: number): void {
    const z = clamp(zoom * k, 1, 2.6);
    // 手指（滑鼠）下面的地方留在原地
    const d = (1 / perM()) * (1 - zoom / z);
    pan.x += (x - w / 2) * d;
    pan.y += ((y - h / 2) * d) / Math.sin(PITCH);
    zoom = z;
    hold();
  }
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY);
  }, { passive: false });
  const up = (e: PointerEvent): void => {
    const was1 = downs.size === 1 && downs.has(e.pointerId);
    downs.delete(e.pointerId);
    if (e.type !== 'pointerup' || !was1 || moved > 9 || (state !== 'build' && state !== 'play')) return;
    const near = (x: number, y: number, z: number): number => {
      const [sx, sy] = toScreen(x, y, z);
      return Math.hypot(sx - e.clientX, sy - e.clientY);
    };
    // 手指比較粗：附近的都算，選最近的
    const reach = Math.max(24, 9 * perM());
    if (card.visible && sim.dog.state === 'home' && near(sim.card.x, sim.card.y, 5) < reach) return send();
    let [best, bestD] = [-1, reach];
    for (let i = 0; i < nSpots; i++) {
      const p = at(i);
      const d = near(p.x, p.y, p.z + (sim.plots[i].veg ? 5 : 0));
      if (d < bestD) [best, bestD] = [i, d];
    }
    choose(best === spot ? -1 : best);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  // ---- 面板
  let run: string | null = null;
  let board: RatBoard | null = null;
  let boardMsg = '';
  let tab: 'week' | 'all' = 'week';
  const pauseBtn = $<HTMLElement>('.rg-pause');
  const fastBtn = $<HTMLElement>('.td-fast');
  function show(html: string): void {
    panel.innerHTML = `<div class="rg-card">${html}</div>`;
    panel.hidden = false;
    pauseBtn.hidden = fastBtn.hidden = true;
  }
  function hide(): void {
    panel.hidden = true;
    panel.innerHTML = '';
    hud.hidden = false;
    pauseBtn.hidden = fastBtn.hidden = false;
  }
  const redrawBoard = (): void => {
    const el = panel.querySelector('.rg-board');
    if (el) el.outerHTML = boardHtml(board, tab, boardMsg);
  };
  const factHtml = (i: number): string => `<div class="td-fact"><b>${esc(TD_FACTS[i].q)}</b><p>${esc(TD_FACTS[i].a)}</p><a href="${TD_FACTS[i].url}" target="_blank" rel="noopener">${esc(TD_FACTS[i].from)}</a></div>`;
  function menu(): void {
    state = 'menu';
    const how = [['屋頂', '點白圈請蔬果來站：蕃薯丟得遠、洋蔥讓它們走慢、辣椒炸一片'], ['路上', '點綠圈放高麗菜，把話術擋住'], ['小法', '每一波會出現一張事實卡片。派小法去拿，話術才會停']];
    show(`<h2>${TD_TITLE}</h2><p class="rg-where">${info.name}和前面的巷子</p>
      <p>大聲公、紙團、布條、氣球，一波波話術往市場來了。<b>至少留住一個菜攤、拿回 ${WAVES} 張事實卡片</b>就過關。</p>
      <ul class="rg-how">${how.map(([k, t]) => `<li><b>${k}</b><span>${t}</span></li>`).join('')}</ul>
      <div class="rg-row"><button type="button" class="rg-go" data-act="start">開始</button><button type="button" class="chip" data-act="exit">離開</button></div>
      <p class="rg-err" role="alert" hidden></p>
      <p class="rg-prize">第一次過關 <b>${FIRST_COINS}</b> 枚順幣，之後每週第一次過關 <b>${WEEK_COINS}</b> 枚</p>
      ${boardHtml(board, tab, boardMsg)}
      <small class="rg-note">街道、房子照真的地圖；話術、菜攤是遊戲編的，不是在說現場的任何人。事實卡片照新聞寫，附出處。</small>`);
  }
  async function loadBoard(): Promise<void> {
    const r = await ratBoard(o.stage, o.token);
    if (closed) return;
    if (r.ok) board = r.data;
    else boardMsg = '排行榜暫時讀不到';
    redrawBoard();
  }
  let busy = false;
  async function start(practice = false): Promise<void> {
    if (busy) return;
    busy = true;
    sound.unlock();
    run = null;
    let seed = Math.floor(Math.random() * 2 ** 31);
    if (!practice) {
      const r = await ratStart(o.stage, o.token);
      if (closed) return;
      if (!r.ok) {
        busy = false;
        const err = panel.querySelector<HTMLElement>('.rg-err');
        if (err) {
          err.hidden = false;
          err.innerHTML = `${esc(r.message)} <button type="button" class="chip" data-act="practice">先練習（不算分）</button>`;
        }
        return;
      }
      ({ run, seed } = r.data);
    }
    busy = false;
    sim = new TdSim(S, seed);
    was.clear();
    turnOf.clear();
    stalls.forEach((m) => (m.visible = true));
    renderer.shadowMap.needsUpdate = true;
    dogWas.splice(0, 2, sim.dog.x, sim.dog.y);
    hide();
    toBuild();
    say('點屋頂的白圈，請蔬果來站', 2600);
  }
  function toBuild(): void {
    state = 'build';
    hide();
    barKey = '';
    choose(-1);
  }
  function pause(): void {
    if (state !== 'play' && state !== 'build') return;
    const back = state;
    state = 'pause';
    show(`<h2>暫停</h2><p>第 ${Math.min(WAVES, sim.wave + 1)} 波，目前 <b>${sim.score.toLocaleString()}</b> 分</p><div class="rg-row"><button type="button" class="rg-go" data-act="resume">繼續</button><button type="button" class="chip" data-act="exit">離開</button></div>`);
    resumeTo = back;
  }
  let resumeTo: 'play' | 'build' = 'build';
  function resume(): void {
    if (state !== 'pause') return;
    hide();
    state = resumeTo;
  }
  pauseBtn.addEventListener('click', pause);
  fastBtn.addEventListener('click', () => {
    fast = !fast;
    fastBtn.setAttribute('aria-pressed', String(fast));
  });
  /** 一波守住了：看小法拿回來的那張 */
  function facts(wave: number): void {
    state = 'facts';
    choose(-1);
    show(`<h2>第 ${wave + 1} 波守住了</h2><p>還有 <b>${sim.hearts}</b> 個菜攤，目前 <b>${sim.score.toLocaleString()}</b> 分</p>
      <p class="td-got">小法拿回來的事實</p>${factHtml(wave)}
      <div class="rg-row"><button type="button" class="rg-go" data-act="next">準備第 ${wave + 2} 波</button></div>`);
  }
  let resend: (() => Promise<void>) | null = null;
  async function finish(): Promise<void> {
    state = 'end';
    const s = sim;
    const won = s.phase === 'won';
    const title = won ? '市場守住了！' : s.hearts > 0 ? '時間到' : '菜攤都被帶走了';
    const why = won ? `還有 ${s.hearts} 個菜攤，${WAVES} 張事實卡片都拿回來了` : s.card.home ? `撐到第 ${s.wave + 1} 波` : `撐到第 ${s.wave + 1} 波。事實卡片沒拿回來，話術就不會停`;
    const draw = (mid: string): void =>
      show(`<h2>${title}</h2><p>${why}</p>
        <div class="rg-final"><b>${s.score.toLocaleString()}</b><span>分</span></div>
        <ul class="rg-stats"><li><b>${s.kills}</b>個話術變回收紙</li><li><b>${s.facts}</b>張事實卡片</li></ul>
        ${mid}
        <div class="rg-row"><button type="button" class="rg-go" data-act="start">再玩一次</button><button type="button" class="chip" data-act="exit">離開</button></div>
        <p class="rg-err" role="alert" hidden></p>
        ${run === null && !mid ? '' : boardHtml(board, tab, boardMsg)}
        <div class="rg-real"><b>這件事目前知道的（查到 2026/12/30）</b>${TD_FACTS.map((_, i) => factHtml(i)).join('')}<button type="button" class="chip" data-act="issue">看公民雷達上的這一則</button></div>`);
    if (!run) return draw('<p class="rg-got">這場是練習，成績沒有記</p>');
    draw('<p class="rg-got">成績送出中…</p>');
    const post = async (): Promise<void> => {
      const r = await ratFinish<TdFinish>(run!, s.log.join(','), o.token);
      if (closed || state !== 'end' || sim !== s) return;
      if (!r.ok) {
        draw(`<p class="rg-got bad">${esc(r.message)}${r.status ? '' : ' <button type="button" class="chip" data-act="resend">再送一次</button>'}</p>`);
        resend = post;
        return;
      }
      const d = r.data;
      board = d.board;
      tab = 'week';
      o.onCoins(d.have);
      if (d.coins) sound.play('buy');
      if (d.card) o.onCard(d.card);
      draw(`<p class="rg-got${d.coins ? ' coin' : ''}">${d.coins ? `<img src="${import.meta.env.BASE_URL}items/coin.webp" alt=""><b>+${d.coins} 枚順幣</b>` : esc(d.why ?? '')}</p>${d.score ? `<p class="rg-rank">${d.best ? '你這週最好的成績，' : '你這週最好的一場'}排第 <b>${d.rank}</b> 名</p>` : ''}`);
    };
    await post();
  }
  panel.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act], [data-tab]');
    if (!t) return;
    if (t.dataset.tab) {
      tab = t.dataset.tab as 'week' | 'all';
      return redrawBoard();
    }
    switch (t.dataset.act) {
      case 'start':
        return void start();
      case 'practice':
        return void start(true);
      case 'resume':
        return resume();
      case 'next':
        return toBuild();
      case 'resend':
        t.remove();
        return void resend?.();
      case 'issue':
        close();
        return o.onIssue(info.issue);
      case 'exit':
        return close();
    }
  });
  const muteBtn = $<HTMLButtonElement>('.rg-mute');
  const muteText = (): void => {
    muteBtn.textContent = sound.muted ? '聲音關' : '聲音開';
    muteBtn.setAttribute('aria-pressed', String(!sound.muted));
  };
  muteText();
  muteBtn.addEventListener('click', () => {
    sound.toggle();
    muteText();
    muteBtn.blur();
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (state === 'pause') resume();
    else if (spot >= 0) choose(-1);
    else pause();
  };
  window.addEventListener('keydown', onKey, true);
  const onHide = (): void => {
    if (document.hidden && state === 'play') pause();
  };
  document.addEventListener('visibilitychange', onHide);

  // ---- 模擬裡發生的事：畫面、聲音
  let lastPop = 0;
  function react(): void {
    for (const e of sim.take()) {
      switch (e.type) {
        case 'built':
        case 'up': {
          const p = at(e.spot);
          puff(p.x, p.y, p.z, 1);
          sound.play('buy');
          break;
        }
        case 'sold':
          sound.play('bag');
          break;
        case 'wave':
          say(`第 ${e.wave + 1} 波`);
          sound.play('go');
          break;
        case 'shot': {
          const v = veg[e.spot];
          v.kick = 1;
          const f = sim.foes.find((x) => x.id === e.foe);
          if (f) v.turn = clamp(Math.atan2(f.x - S.spots[e.spot][0], Math.abs(f.y - S.spots[e.spot][1]) + 8), -0.9, 0.9);
          break;
        }
        case 'hit':
          if (e.splash) {
            blast(e.x, e.y, e.splash, '#ff7a45');
            sound.play('puff', 0.5);
          } else if (performance.now() - lastPop > 90) {
            lastPop = performance.now();
            sound.play('pop', 0.6);
          }
          break;
        case 'down': {
          const z = e.foe.kind === 'balloon' ? FLY_Y : 0;
          puff(e.foe.x, e.foe.y, z, e.foe.kind === 'boss' ? 2.4 : 1);
          recycled(e.foe.x, e.foe.y, z);
          pop(`+${e.cash}`, e.foe.x, e.foe.y, z + 9);
          sound.play('puff', e.foe.kind === 'boss' ? 1 : 0.35);
          break;
        }
        case 'leak': {
          stalls.forEach((m, i) => {
            if (!m.visible || i < e.hearts) return;
            m.visible = false;
            puff(m.position.x, -m.position.z, 2, 1.8);
          });
          renderer.shadowMap.needsUpdate = true;
          pop(`-${FOES[e.foe.kind].leak} 攤`, gate[0], gate[1], 14, 'bad');
          sound.play('bite');
          break;
        }
        case 'broke': {
          const p = at(e.spot);
          puff(p.x, p.y, 1, 1.4, 0xbfe59a);
          if (spot === e.spot) choose(-1);
          sound.play('bag');
          break;
        }
        case 'shout':
          blast(e.foe.x, e.foe.y, 34, '#b8324a');
          sound.play('shout');
          break;
        case 'card':
          sound.play('tick');
          break;
        case 'bark':
          sound.play('bark');
          break;
        case 'grab':
          sound.play('buy');
          break;
        case 'fact':
          say(TD_FACTS[e.wave].q.replace('？', '，查到了'), 1900);
          pop(`+${TD_POINTS.card + e.fast} 分`, gate[0], gate[1], 16, 'good');
          sound.play('seal');
          break;
        case 'cleared':
          sound.play('win');
          // 最後一波直接看結果
          if (e.wave + 1 < WAVES) {
            state = 'facts';
            window.setTimeout(() => !closed && state === 'facts' && facts(e.wave), 900);
          }
          break;
        case 'won':
        case 'lost':
          state = 'end';
          choose(-1);
          if (e.type === 'lost') sound.play('lose');
          say(e.type === 'won' ? '市場守住了！' : '沒守住…', 1500);
          window.setTimeout(() => !closed && void finish(), 1500);
          break;
      }
    }
  }

  // ---- 畫
  let frame = 0;
  let last = performance.now();
  let owe = 0;
  let clock = 0;
  function tick(now: number): void {
    if (closed) return;
    frame = requestAnimationFrame(tick);
    const gap = now - last;
    last = now;
    const dt = Math.min(0.1, gap / 1000);
    if (pace.frame(gap)) {
      setFine();
      renderer.setSize(w, h);
    }
    const speed = fast ? FASTEST : 1;
    if (state === 'play') {
      owe += dt * speed * HZ;
      while (owe >= 1 && state === 'play') {
        owe--;
        for (const f of sim.foes) was.set(f.id, [f.x, f.y]);
        [dogWas[0], dogWas[1]] = [sim.dog.x, sim.dog.y];
        sim.step();
        react();
      }
    } else if (state === 'build') [dogWas[0], dogWas[1], owe] = [sim.dog.x, sim.dog.y, 0];
    // 暫停的時候東西停住，其他時候慢慢晃
    if (state !== 'pause') clock += dt * (state === 'play' ? speed : 1) * 1000;
    const k = state === 'play' ? owe : 1;
    drawArrows(now);
    drawPlots(dt, clock);
    drawDog(k, dt, clock);
    drawFoes(k, dt, clock);
    drawShots(state === 'play' ? owe : 0);
    drawShows(state === 'pause' ? 0 : dt);
    if (!hud.hidden) {
      set($('.td-hearts b'), String(sim.hearts));
      set($('.td-cash b'), String(sim.cash));
      set($('.td-score'), `第 ${Math.min(WAVES, sim.wave + 1)}／${WAVES} 波　${sim.score.toLocaleString()} 分`);
      if (state === 'build' || state === 'play') drawBar();
      const call = card.visible && sim.dog.state === 'home' && state === 'play';
      cardBtn.hidden = !call;
      if (call) {
        const [x, y] = toScreen(sim.card.x, sim.card.y, 15);
        cardBtn.style.transform = `translate(${clamp(x, 52, w - 52).toFixed(1)}px, ${Math.max(70, y).toFixed(1)}px) translate(-50%, -100%)`;
        set(cardBtn, '派小法去拿');
      }
      if (!sayEl.hidden && now > sayTill) sayEl.hidden = true;
    }
    renderer.render(scene, camera);
  }

  function close(): void {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onHide);
    sound.close();
    scene.traverse((x) => {
      const m = x as THREE.Mesh;
      m.geometry?.dispose();
      for (const q of m.material ? [m.material].flat() : []) {
        (q as THREE.MeshBasicMaterial).map?.dispose();
        q.dispose();
      }
      if (x instanceof THREE.InstancedMesh) x.dispose();
    });
    vegGeo.forEach((g) => g.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    root.remove();
    o.onExit();
  }

  // ---- 開始：房子、路載好才把「載入中」收起來
  void (async () => {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}earth3d/td/${o.stage}.json`);
      if (!r.ok) throw new Error(String(r.status));
      const map = (await r.json()) as TdMap;
      if (closed) return;
      const { town, roads } = townGeometry(map, LIFT);
      const t = new THREE.Mesh(town, lit);
      t.castShadow = t.receiveShadow = true;
      const road = new THREE.Mesh(roads, new THREE.MeshLambertMaterial({ color: '#cdbfa6' }));
      road.receiveShadow = true;
      // 市場的招牌：斜斜立在門口上面
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(46, 11.5),
        new THREE.MeshBasicMaterial({
          transparent: true,
          map: canvasTex(512, 128, (g) => {
            g.fillStyle = '#2f7d55';
            g.beginPath();
            g.roundRect(4, 4, 504, 120, 26);
            g.fill();
            g.strokeStyle = '#fff6e0';
            g.lineWidth = 7;
            g.stroke();
            g.fillStyle = '#fff6e0';
            g.font = '800 74px system-ui, "Noto Sans TC", sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('果菜市場', 256, 68);
          }),
        }),
      );
      sign.position.set(gate[0], 14, -(gate[1] + 17));
      sign.rotation.x = -0.7;
      scene.add(t, road, sign);
      drawIcons();
      resize();
      window.addEventListener('resize', resize);
      renderer.shadowMap.needsUpdate = true;
      menu();
      last = performance.now();
      frame = requestAnimationFrame(tick);
      o.onReady();
      void loadBoard();
    } catch {
      if (closed) return;
      close();
      alert('地圖讀不到，請檢查網路再試一次');
    }
  })();
  if (import.meta.env.DEV) (window as unknown as { tdDev: unknown }).tdDev = { sim: () => sim, state: () => state, screen: (i: number) => { const p = at(i); return toScreen(p.x, p.y, p.z); }, hurry: (n: number) => { for (let i = 0; i < n && state === 'play'; i++) { sim.step(); react(); } }, info: () => renderer.info.render };
  return close;
}
