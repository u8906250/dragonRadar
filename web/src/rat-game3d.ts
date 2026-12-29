/**
 * 小遊戲「滅鼠行動」（2026-12-28 使用者說「幫我想一個解決台北鼠患的遊戲 例如在3D地圖裡面到鼠患的地放 類似CS的方式消滅老鼠」，
 * 「幫我提供順幣獎勵 但盡量避免刷順幣 並提供排行榜」）：第一人稱、三回合。光打老鼠不會贏，把鼠洞封起來、垃圾收掉才會贏。
 * - 街道、房子照 OpenStreetMap（跟地球的 3D 同一套 earth-city3d.ts，資料是 public/earth3d/rat/<關>/ 那一小塊）；
 *   鼠洞、垃圾的位置是遊戲編的（rat-stages/<關>.json）
 * - 老鼠怎麼跑、打中誰、封洞在 rat-sim.ts；分數、順幣、排行榜伺服器算（worker/src/rat.ts）
 * - 電腦：滑鼠瞄準、左鍵噴水、右鍵（Q）撒網、WASD 走、按住 F 封洞、R 裝水；手機：左下搖桿、右邊拖曳瞄準、右下按鈕，準星靠近會自動貼過去一點
 */
import * as THREE from 'three';
import { ratBoard, ratFinish, ratStart } from './api';
import { buildEarthCity, type EarthCell, type EarthCity, type EarthIndex } from './earth-city3d';
import { FramePace } from './frame-pace';
import { cage, fence, holeTex, netTex, pipe, plainMaterial, ratGeometry, ratMaterial, sealedTex, softTex, trashBin, trashPile, wallLamp, waterGun } from './rat-models3d';
import { BAG_S, FIRST_COINS, PRIZE_PLAYERS, PRIZES, RAT_STAGES, type RatBoard, type RatFinish, type RatRow, type RatStage, type RatStageId, ROUND_S, ROUNDS, RUN_MPS, SHOES, WEEK_COINS } from './rat-rules';
import { NET, PIPE_Z, type P2, type P3, type RatKind, RATS, RatSim, SHOP, type ShopId, WATER } from './rat-sim';
import { RatSounds } from './rat-sound';
import { skyLook } from './sky';
import minquan60 from './rat-stages/minquan60.json';

const STAGE_DATA: Record<RatStageId, RatStage> = { minquan60 };

export interface RatGameOptions {
  stage: RatStageId;
  /** 管理 token（還沒開放的時候要） */
  token?: string;
  /** 街道蓋好了：外面的「載入中」收起來 */
  onReady: () => void;
  onExit: () => void;
  /** 伺服器說現在有幾枚順幣 */
  onCoins: (have: number) => void;
  /** 第一次過關拿到收集卡（main.ts 翻開給你看） */
  onCard: (card: NonNullable<RatFinish['card']>) => void;
  /** 結束的時候看真的那則市政問題 */
  onIssue: (id: number) => void;
}

const EYE = 1.6;
const NIGHT = skyLook(-6);
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** 標示用的小圖示：鼠洞、垃圾袋、老鼠 */
const ICON = {
  hole: '<svg viewBox="0 0 24 24"><path d="M4 21V12a8 8 0 0 1 16 0v9z" fill="currentColor"/><circle cx="9.3" cy="14" r="1.7" fill="#ffe08a"/><circle cx="14.7" cy="14" r="1.7" fill="#ffe08a"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M9.5 6.5 8 3l4 1.5L16 3l-1.5 3.5C19 9 21 13 20 18c-.5 3-3 3.500-8 3.500S4.500 21 4 18C3 13 5 9 9.500 6.500z" fill="currentColor"/></svg>',
  rat: '<svg viewBox="0 0 24 24"><circle cx="7.500" cy="7.500" r="4" fill="currentColor"/><circle cx="16.500" cy="7.500" r="4" fill="currentColor"/><path d="M12 6c5 0 7.500 4 7.500 8S15 21 12 21s-7.500-3-7.500-7S7 6 12 6z" fill="currentColor"/><circle cx="9.300" cy="13" r="1.300" fill="#fff"/><circle cx="14.700" cy="13" r="1.300" fill="#fff"/></svg>',
};

/** 排行榜：這週、全部 */
function boardHtml(b: RatBoard | null, tab: 'week' | 'all', msg = ''): string {
  const rows = b?.[tab] ?? [];
  const row = (r: RatRow): string => `<li class="${r.me ? 'me' : ''}"><i class="r${r.rank}">${r.rank}</i><span>${r.name ? esc(r.name) : '沒取名字的玩家'}${r.me ? '（你）' : ''}</span><b>${r.score.toLocaleString()}</b></li>`;
  const ends = b ? new Date((b.ends + 8 * 3600) * 1000) : null;
  return `<div class="rg-board">
    <div class="rg-tabs" role="tablist"><button type="button" role="tab" data-tab="week" aria-selected="${tab === 'week'}">這週排行</button><button type="button" role="tab" data-tab="all" aria-selected="${tab === 'all'}">歷來最高</button></div>
    ${rows.length ? `<ol>${rows.map(row).join('')}</ol>` : `<p class="rg-none">${msg || (b ? '還沒有人上榜，第一名等你' : '排行榜讀取中…')}</p>`}
    ${b && tab === 'week' && ends ? `<small>${ends.getUTCMonth() + 1}/${ends.getUTCDate()}（一）0 點結算，前三名 ${PRIZES.join('、')} 枚順幣：要登入帳號，那週滿 ${PRIZE_PLAYERS} 個人玩過才發${b.account ? '' : '。在選單的「帳號」登入、取暱稱，名字就會出現在這裡'}</small>` : ''}
  </div>`;
}

export function openRatGame(o: RatGameOptions): () => void {
  const S = STAGE_DATA[o.stage];
  const info = RAT_STAGES[o.stage];
  const touch = matchMedia('(pointer: coarse)').matches;
  const root = document.createElement('div');
  root.className = `rg${touch ? ' rg-touch' : ''}`;
  root.innerHTML = `
    <div class="rg-hud" hidden>
      <canvas class="rg-map" aria-hidden="true"></canvas>
      <div class="rg-top"><div class="rg-clock"><small></small><b></b></div><div class="rg-count"></div></div>
      <div class="rg-feed" aria-live="polite"></div>
      <div class="rg-marks"></div>
      <div class="rg-cross"><i></i><i></i><i></i><i></i><u></u></div>
      <div class="rg-do" hidden><div class="rg-ring"><i></i></div><span></span></div>
      <div class="rg-say" hidden></div>
      <div class="rg-ammo"><div><b></b><small></small></div><div class="rg-nets"><b></b><small>網子</small></div></div>
      <div class="rg-score"></div>
      <div class="rg-stick" ${touch ? '' : 'hidden'}><div></div></div>
      <div class="rg-btns" ${touch ? '' : 'hidden'}>
        <button type="button" class="rg-hold" hidden></button>
        <button type="button" class="rg-net">撒網</button>
        <button type="button" class="rg-load">裝水</button>
        <button type="button" class="rg-fire">噴水</button>
      </div>
    </div>
    <div class="rg-corner"><button type="button" class="chip rg-pause" hidden>暫停</button><button type="button" class="chip rg-mute"></button></div>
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
  const finePx = Math.min(devicePixelRatio, touch ? 1.5 : 2);
  const setFine = (): void => renderer.setPixelRatio(Math.min(finePx, Math.max(0.8, finePx * pace.scale)));
  setFine();
  renderer.autoClear = false;
  renderer.debug.checkShaderErrors = import.meta.env.DEV;

  // ---- 場景：藍藍的晚上、巷子裡暖黃的燈
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.08, 900);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  scene.background = new THREE.Color(NIGHT.horizon);
  scene.fog = new THREE.Fog(NIGHT.horizon, 45, 260);
  scene.add(new THREE.HemisphereLight(NIGHT.hemiSky, 0x4a4a44, 1.25));
  const moon = new THREE.DirectionalLight(0xc4d2ff, 0.55);
  moon.position.set(-0.5, 1, 0.35);
  scene.add(moon);
  // 手電筒
  const torch = new THREE.SpotLight(0xfff0cf, 3.4, 34, 0.5, 0.8, 0.3);
  torch.position.set(0.15, -0.1, 0);
  torch.target.position.set(0, 0, -10);
  camera.add(torch, torch.target);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(800, 24, 12),
    new THREE.ShaderMaterial({
      uniforms: { a: { value: new THREE.Color(NIGHT.zenith) }, b: { value: new THREE.Color(NIGHT.horizon) } },
      vertexShader: 'varying float vY;\nvoid main() {\n  vY = normalize(position).y;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
      fragmentShader: 'uniform vec3 a;\nuniform vec3 b;\nvarying float vY;\nvoid main() {\n  gl_FragColor = vec4(mix(b, a, pow(max(vY, 0.0), 0.5)), 1.0);\n  #include <colorspace_fragment>\n}',
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  dome.renderOrder = -10;
  scene.add(dome);
  // 圓圓的月亮
  const moonBall = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,248,220,1)', 'rgba(255,244,205,0)', 0.42), fog: false, depthWrite: false }));
  moonBall.position.set(-260, 420, 330);
  moonBall.scale.setScalar(64);
  dome.add(moonBall);

  let city: EarthCity | null = null;
  let sim: RatSim | null = null;
  let closed = false;
  /** 你：位置、轉頭、抬頭、跳起來多高 */
  let at: P2 = [S.start[0], S.start[1]];
  let yaw = (-S.start[2] * Math.PI) / 180;
  let pitch = 0;
  let [hop, hopV] = [0, 0];
  const place = (x: THREE.Object3D, p: ArrayLike<number>, y: number, n?: ArrayLike<number>): void => {
    x.position.set(p[0], y, -p[1]);
    if (n) x.rotation.y = Math.atan2(n[0], -n[1]);
  };

  // ---- 固定的東西：圍欄、水管、牆上的燈
  for (const [ax, ay, bx, by] of S.fence) {
    const f = fence(Math.hypot(bx - ax, by - ay));
    place(f, [(ax + bx) / 2, (ay + by) / 2], 0);
    f.rotation.y = Math.atan2(by - ay, bx - ax);
    scene.add(f);
  }
  for (const [ax, ay, bx, by, nx, ny] of S.pipes) scene.add(pipe([ax, ay], [bx, by], [nx, ny], PIPE_Z));
  {
    const spots = [...S.trash.map(([x, y, nx, ny]) => ({ p: [x - nx * 0.75, y - ny * 0.75], n: [nx, ny] })), ...S.holes.map(([x, y, nx, ny]) => ({ p: [x, y], n: [nx, ny] }))].reduce<Array<{ p: number[]; n: number[] }>>((l, s) => (l.every((q) => Math.hypot(q.p[0] - s.p[0], q.p[1] - s.p[1]) > 13) ? [...l, s] : l), []);
    const lamp = wallLamp();
    const m = new THREE.Object3D();
    for (const part of lamp.children as THREE.Mesh[]) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, spots.length);
      spots.forEach((s, i) => {
        place(m, [s.p[0] + s.n[0] * part.position.z, s.p[1] + s.n[1] * part.position.z], 3 + part.position.y, s.n);
        m.updateMatrix();
        im.setMatrixAt(i, m.matrix);
      });
      im.frustumCulled = false;
      scene.add(im);
    }
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softTex('rgba(255,196,110,0.5)', 'rgba(255,186,90,0)', 0.05), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), spots.length);
    const m2 = new THREE.Object3D();
    spots.forEach((s, i) => {
      place(m2, [s.p[0] + s.n[0] * 1.6, s.p[1] + s.n[1] * 1.6], 0.02);
      m2.updateMatrix();
      pool.setMatrixAt(i, m2.matrix);
    });
    pool.frustumCulled = false;
    pool.renderOrder = -1;
    scene.add(pool);
  }

  // ---- 這一回合的洞、垃圾
  const stuff = new THREE.Group();
  scene.add(stuff);
  const [holeMap, sealedMap] = [holeTex(), sealedTex()];
  const holeMat = new THREE.MeshBasicMaterial({ map: holeMap, transparent: true });
  const sealedMat = new THREE.MeshLambertMaterial({ map: sealedMap, transparent: true, emissive: 0xffffff, emissiveMap: sealedMap, emissiveIntensity: 0.35 });
  const holeGeo = new THREE.PlaneGeometry(1.02, 0.9);
  let holeMesh: THREE.Mesh[] = [];
  let trashMesh: THREE.Object3D[] = [];
  function drawStuff(): void {
    stuff.clear();
    holeMesh = sim!.holes.map((h) => {
      const x = new THREE.Mesh(holeGeo, h.done ? sealedMat : holeMat);
      place(x, [h.p[0] + h.n[0] * 0.05, h.p[1] + h.n[1] * 0.05], 0.44, [h.n[0], h.n[1]]);
      stuff.add(x);
      return x;
    });
    trashMesh = sim!.trash.map((t) => {
      const x = t.done ? trashBin() : trashPile(t.i);
      place(x, t.p, 0, t.n);
      stuff.add(x);
      return x;
    });
  }

  // ---- 老鼠：兩種各一包，影子一包
  const MOST = 40;
  const ratMat = ratMaterial();
  const herd = Object.fromEntries(
    (['sewer', 'roof'] as const).map((k) => {
      const g = ratGeometry(k);
      const run = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aRun', run);
      const m = new THREE.InstancedMesh(g, ratMat, MOST);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
      return [k, { m, run }];
    }),
  ) as unknown as Record<RatKind, { m: THREE.InstancedMesh; run: THREE.InstancedBufferAttribute }>;
  const shades = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softTex('rgba(0,0,0,0.5)', 'rgba(0,0,0,0)', 0.2), transparent: true, depthWrite: false }), MOST);
  shades.frustumCulled = false;
  shades.count = 0;
  scene.add(shades);
  const strides = new Map<number, number>();
  const wetAt = new Map<number, number>();
  const [M4, X3, Y3, Z3, P3v] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function drawRats(dt: number, now: number): void {
    const n = { sewer: 0, roof: 0 };
    let sh = 0;
    for (const r of sim!.rats) {
      const h = herd[r.kind];
      const i = n[r.kind];
      if (i >= MOST) continue;
      n[r.kind]++;
      const s = Math.max(0.02, r.size) * 1.25;
      if (r.climb) {
        // 爬在直的水管上：背對牆、頭朝上或朝下
        Z3.set(0, -r.climb, 0);
        Y3.set(r.dir[0], 0, -r.dir[1]);
      } else {
        Z3.set(-r.dir[0], 0, r.dir[1]);
        Y3.set(0, 1, 0);
      }
      X3.crossVectors(Y3, Z3);
      P3v.set(r.p[0], r.z, -r.p[1]);
      M4.makeBasis(X3.multiplyScalar(s), Y3.multiplyScalar(s), Z3.multiplyScalar(s)).setPosition(P3v);
      h.m.setMatrixAt(i, M4);
      const step = (strides.get(r.id) ?? r.id) + r.speed * dt * 9;
      strides.set(r.id, step);
      // 吃東西的時候身體一點一點的
      const eat = r.mode === 'eat';
      h.run.setXYZ(i, eat ? now / 90 + r.id : step, eat ? 0.25 : Math.min(1, r.speed / 2), Math.max(0, 1 - (now - (wetAt.get(r.id) ?? -1e9)) / 160) * 0.8);
      if (r.z < 0.2) {
        M4.makeScale(s, 1, s).setPosition(r.p[0], 0.025, -r.p[1]);
        shades.setMatrixAt(sh++, M4);
      }
    }
    for (const k of ['sewer', 'roof'] as const) {
      herd[k].m.count = n[k];
      herd[k].m.instanceMatrix.needsUpdate = true;
      herd[k].run.needsUpdate = true;
    }
    shades.count = sh;
    shades.instanceMatrix.needsUpdate = true;
  }

  // ---- 水：一滴一滴飛出去，碰到東西濺開
  const DROPS = 220;
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), new THREE.MeshBasicMaterial({ color: 0x9fdcff }), DROPS);
  drops.frustumCulled = false;
  scene.add(drops);
  interface Drop { p: THREE.Vector3; v: THREE.Vector3; left: number; r: number; long: number; fall: number }
  const pool: Drop[] = [];
  const Qd = new THREE.Quaternion();
  const FWD = new THREE.Vector3(0, 0, -1);
  function drawDrops(dt: number): void {
    let n = 0;
    for (let i = pool.length - 1; i >= 0; i--) {
      const d = pool[i];
      d.left -= dt;
      if (d.left <= 0 || d.p.y < 0) {
        pool.splice(i, 1);
        continue;
      }
      d.v.y -= d.fall * dt;
      d.p.addScaledVector(d.v, dt);
    }
    for (const d of pool) {
      if (n >= DROPS) break;
      Qd.setFromUnitVectors(FWD, X3.copy(d.v).normalize());
      M4.compose(d.p, Qd, Y3.set(d.r, d.r, d.r * d.long));
      drops.setMatrixAt(n++, M4);
    }
    drops.count = n;
    drops.instanceMatrix.needsUpdate = true;
  }
  function splash(p: THREE.Vector3, n: number): void {
    for (let k = 0; k < n; k++) pool.push({ p: p.clone(), v: new THREE.Vector3((Math.random() - 0.5) * 3.4, 0.8 + Math.random() * 2.2, (Math.random() - 0.5) * 3.4), left: 0.34, r: 0.016 + Math.random() * 0.018, long: 1, fall: 9 });
  }

  // ---- 噗的一團、籠子、網子
  interface Show { x: THREE.Object3D; t: number; life: number; run: (k: number, x: THREE.Object3D) => void; end?: () => void }
  let shows: Show[] = [];
  const puffTex = softTex('rgba(255,255,255,0.95)', 'rgba(255,255,255,0)', 0.45);
  function puff(p: THREE.Vector3, size = 1): void {
    for (let k = 0; k < 5; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0xf6f1e6, transparent: true, depthWrite: false }));
      const a = (k / 5) * Math.PI * 2;
      const from = p.clone();
      scene.add(s);
      shows.push({
        x: s,
        t: 0,
        life: 0.42,
        run: (q) => {
          const e = 1 - (1 - q) ** 2;
          s.position.set(from.x + Math.cos(a) * 0.3 * e * size, from.y + 0.1 + 0.22 * e, from.z + Math.sin(a) * 0.3 * e * size);
          s.scale.setScalar((0.16 + 0.34 * e) * size);
          s.material.opacity = 0.9 * (1 - q);
        },
        end: () => s.material.dispose(),
      });
    }
  }
  const cages: Record<RatKind, THREE.Group> = { sewer: new THREE.Group(), roof: new THREE.Group() };
  const stillMat = plainMaterial(0.35);
  for (const k of ['sewer', 'roof'] as const) {
    const g = ratGeometry(k);
    const m = new THREE.Mesh(g, stillMat);
    m.position.y = 0.03;
    m.scale.setScalar(0.82);
    cages[k].add(cage(), m);
  }
  function caged(kind: RatKind, p: THREE.Vector3): void {
    const c = cages[kind].clone();
    const y0 = p.y;
    c.position.copy(p);
    c.rotation.y = yaw + Math.PI * 0.8;
    scene.add(c);
    shows.push({
      x: c,
      t: 0,
      life: 1.5,
      run: (q) => {
        const pop = q < 0.12 ? q / 0.12 : q > 0.82 ? (1 - q) / 0.18 : 1;
        c.scale.setScalar(Math.max(0.01, pop * (1 + 0.18 * Math.sin(Math.min(1, q / 0.2) * Math.PI)) * 1.1));
        // 在水管上抓到的：籠子掉到地上彈一下
        const fall = Math.min(1, q / 0.3);
        c.position.y = Math.max(0, y0 * (1 - fall * fall)) + Math.abs(Math.sin(q * 9)) * 0.12 * (1 - q);
      },
    });
  }
  const netMat = new THREE.MeshBasicMaterial({ map: netTex(), transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const netGeo = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  {
    // 圖從上面往下貼（碗倒過來蓋住）
    const [p, uv] = [netGeo.getAttribute('position'), netGeo.getAttribute('uv')];
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / 2, 0.5 + p.getZ(i) / 2);
  }
  function throwNet(from: THREE.Vector3, to: THREE.Vector3): void {
    const n = new THREE.Mesh(netGeo, netMat);
    scene.add(n);
    const hi = Math.max(0.4, from.distanceTo(to) * 0.06);
    shows.push({
      x: n,
      t: 0,
      life: 1.1,
      run: (q) => {
        const f = Math.min(1, q / 0.16);
        n.position.lerpVectors(from, to, f);
        n.position.y += Math.sin(f * Math.PI) * hi;
        const open = clamp((q - 0.06) / 0.14, 0, 1);
        const out = q > 0.8 ? (1 - q) / 0.2 : 1;
        n.scale.set(0.12 + (NET.radius - 0.12) * open, (0.1 + 0.55 * open) * out, 0.12 + (NET.radius - 0.12) * open);
      },
    });
  }
  function drawShows(dt: number): void {
    shows = shows.filter((s) => {
      s.t += dt;
      const q = s.t / s.life;
      if (q >= 1) {
        scene.remove(s.x);
        s.end?.();
        return false;
      }
      s.run(q, s.x);
      return true;
    });
  }

  // ---- 手上的水槍：另外一個場景，最後畫（不會插進牆裡）
  const hand = new THREE.Scene();
  const handCam = new THREE.PerspectiveCamera(58, 1, 0.01, 5);
  hand.add(new THREE.HemisphereLight(0xdfe6ff, 0x8a7c6a, 1.9));
  const handSun = new THREE.DirectionalLight(0xffe2b0, 1.3);
  handSun.position.set(-0.6, 1, 0.6);
  hand.add(handSun);
  const gun = waterGun();
  hand.add(gun.group);
  let [kick, netKick, sway] = [0, 0, 0];
  const muzzleAt = (from: THREE.Object3D): THREE.Vector3 => {
    // 手的場景的座標換到真的場景（兩個鏡頭看到的位置大致一樣）
    from.getWorldPosition(P3v);
    return P3v.clone().multiplyScalar(0.9).applyMatrix4(camera.matrixWorld);
  };

  // ---- 畫面上的字
  const hud = $<HTMLElement>('.rg-hud');
  const panel = $<HTMLElement>('.rg-panel');
  const [clockEl, roundEl, countEl] = [$<HTMLElement>('.rg-clock b'), $<HTMLElement>('.rg-clock small'), $<HTMLElement>('.rg-count')];
  const [ammoEl, ammoNote, netEl, scoreEl] = [$<HTMLElement>('.rg-ammo b'), $<HTMLElement>('.rg-ammo small'), $<HTMLElement>('.rg-nets b'), $<HTMLElement>('.rg-score')];
  const [crossEl, doEl, sayEl, feedEl, marksEl] = [$<HTMLElement>('.rg-cross'), $<HTMLElement>('.rg-do'), $<HTMLElement>('.rg-say'), $<HTMLElement>('.rg-feed'), $<HTMLElement>('.rg-marks')];
  const holdBtn = $<HTMLButtonElement>('.rg-hold');
  const set = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) el.textContent = text;
  };
  let sayT = 0;
  const say = (text: string, ms = 1800): void => {
    sayEl.textContent = text;
    sayEl.hidden = !text;
    window.clearTimeout(sayT);
    if (text && ms) sayT = window.setTimeout(() => (sayEl.hidden = true), ms);
  };
  const feed = (text: string, cls = ''): void => {
    const li = document.createElement('div');
    li.className = cls;
    li.textContent = text;
    feedEl.prepend(li);
    while (feedEl.children.length > 4) feedEl.lastChild!.remove();
    window.setTimeout(() => li.remove(), 2600);
  };
  // 洞、垃圾（洞都封好了換成剩下的老鼠）的標示：看得到的畫在上面，看不到的貼在畫面邊邊
  const marks: Array<{ el: HTMLElement; note: HTMLElement; kind: string }> = [];
  const V = new THREE.Vector3();
  function drawMarks(w: number, h: number): void {
    const s = sim!;
    const want: Array<{ kind: keyof typeof ICON; p: P2; y: number }> = [
      ...s.holes.filter((x) => !x.done).map((x) => ({ kind: 'hole' as const, p: x.p, y: 1.15 })),
      ...s.trash.filter((x) => !x.done).map((x) => ({ kind: 'trash' as const, p: x.p, y: 1.05 })),
    ];
    if (!s.openHoles) for (const r of [...s.rats].sort((a, b) => Math.hypot(a.p[0] - at[0], a.p[1] - at[1]) - Math.hypot(b.p[0] - at[0], b.p[1] - at[1])).slice(0, 4)) want.push({ kind: 'rat', p: r.p, y: r.z + 0.75 });
    while (marks.length < want.length) {
      const el = document.createElement('div');
      el.innerHTML = '<span></span><small></small>';
      marksEl.append(el);
      marks.push({ el, note: el.lastElementChild as HTMLElement, kind: '' });
    }
    const [mx, top, bottom] = [30, touch ? 78 : 86, touch ? (w < h ? 236 : 178) : 70];
    marks.forEach((m, i) => {
      const t = want[i];
      m.el.hidden = !t;
      if (!t) return;
      if (m.kind !== t.kind) {
        m.kind = t.kind;
        m.el.className = `rg-mk rg-mk-${t.kind}`;
        (m.el.firstElementChild as HTMLElement).innerHTML = ICON[t.kind];
      }
      V.set(t.p[0], t.y, -t.p[1]).project(camera);
      const behind = V.z > 1;
      let [x, y] = [behind ? -V.x : V.x, behind ? -V.y : V.y];
      const off = behind || Math.abs(x) > 0.96 || Math.abs(y) > 0.96;
      if (off) {
        // 往那邊轉就看得到：貼在左右兩邊
        if (behind) [x, y] = [Math.sign(x || 1), clamp(y, -0.4, 0.4)];
        [x, y] = [clamp(x, -1, 1), clamp(y, -1, 1)];
      }
      const px = clamp((x * 0.5 + 0.5) * w, mx, w - mx);
      // 左上角有小地圖，閃到下面
      const py = clamp((-y * 0.5 + 0.5) * h, px < mapW + 32 ? mapH + 44 : top, h - bottom);
      m.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
      m.el.classList.toggle('off', off);
      set(m.note, `${Math.round(Math.hypot(t.p[0] - at[0], t.p[1] - at[1]))} m`);
    });
  }

  // ---- 小地圖（左上，北朝上）
  const mapEl = $<HTMLCanvasElement>('.rg-map');
  const MPP = touch ? 1.5 : 1.15;
  const [mapW, mapH] = [(S.box[2] - S.box[0]) / MPP, (S.box[3] - S.box[1]) / MPP];
  const mapPx = Math.min(2, devicePixelRatio);
  [mapEl.width, mapEl.height] = [Math.round(mapW * mapPx), Math.round(mapH * mapPx)];
  Object.assign(mapEl.style, { width: `${Math.round(mapW)}px`, height: `${Math.round(mapH)}px` });
  let mapBase: HTMLCanvasElement | null = null;
  let mapT = 0;
  function drawMap(now: number): void {
    if (!city || !sim || now - mapT < 110) return;
    mapT = now;
    const g = mapEl.getContext('2d')!;
    const mpp = MPP / mapPx;
    if (!mapBase) {
      mapBase = document.createElement('canvas');
      [mapBase.width, mapBase.height] = [mapEl.width, mapEl.height];
      city.drawMap(mapBase.getContext('2d')!, [(S.box[0] + S.box[2]) / 2, (S.box[1] + S.box[3]) / 2], mpp, mapEl.width, mapEl.height);
    }
    g.drawImage(mapBase, 0, 0);
    const X = (p: ArrayLike<number>): [number, number] => [(p[0] - S.box[0]) / mpp, (S.box[3] - p[1]) / mpp];
    const dot = (p: ArrayLike<number>, r: number, c: string): void => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(...X(p), r * mapPx, 0, 7);
      g.fill();
    };
    for (const r of sim.rats) dot(r.p, 1.7, '#6b5548');
    for (const t of sim.trash) if (!t.done) dot(t.p, 3.4, '#4f7fb5');
    for (const h of sim.holes) {
      dot(h.p, 4.6, '#fff');
      dot(h.p, 3.6, h.done ? '#2f9e5b' : '#e5484d');
    }
    const [x, y] = X(at);
    g.save();
    g.translate(x, y);
    g.rotate(-yaw);
    g.fillStyle = '#ea611d';
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5 * mapPx;
    g.beginPath();
    g.moveTo(0, -7 * mapPx);
    g.lineTo(5 * mapPx, 5 * mapPx);
    g.lineTo(0, 2.6 * mapPx);
    g.lineTo(-5 * mapPx, 5 * mapPx);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
  }

  // ---- 操作
  type State = 'menu' | 'count' | 'play' | 'pause' | 'shop' | 'end';
  let state: State = 'menu';
  const keys = new Set<string>();
  const stick = { id: -1, x: 0, y: 0 };
  let [firing, holding] = [false, false];
  let [ammo, reload, cool, netCool] = [WATER.tank, 0, 0, 0];
  let look: { id: number; x: number; y: number } | null = null;
  const locked = (): boolean => document.pointerLockElement === canvas;
  /** 一直拿不到滑鼠鎖定（有的瀏覽器）：滑鼠移動照樣轉頭 */
  let noLock = false;
  let lockFails = 0;
  // 剛按 Esc 放開的一秒多內瀏覽器不給鎖：等一下再要一次，三次都不行才放棄
  const failed = (): void => {
    if (closed || locked()) return;
    if (++lockFails >= 3) noLock = true;
    else window.setTimeout(() => !closed && live() && grab(), 800);
  };
  const grab = (): void => {
    if (touch || locked()) return;
    try {
      const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      // 新的瀏覽器回 Promise，舊的發 pointerlockerror
      if (p?.catch) p.catch(failed);
      else document.addEventListener('pointerlockerror', failed, { once: true });
    } catch {
      failed();
    }
  };
  const letGo = (): void => {
    [firing, holding] = [false, false];
    keys.clear();
    look = null;
    sound.spraying(false);
    if (locked()) document.exitPointerLock();
  };
  const turn = (dx: number, dy: number, k: number): void => {
    yaw -= dx * k;
    pitch = clamp(pitch - dy * k, -1.35, 1.4);
  };
  const live = (): boolean => state === 'play' || state === 'count';
  function pause(): void {
    if (!live()) return;
    state = 'pause';
    letGo();
    show(`<h2>暫停</h2><p>第 ${sim!.round + 1} 回合，時間停著</p><div class="rg-row"><button type="button" class="rg-go" data-act="resume">繼續</button><button type="button" class="chip" data-act="exit">離開</button></div>`);
  }
  const onLockChange = (): void => {
    // 電腦按 Esc：滑鼠放開就暫停
    if (locked()) [lockFails, noLock] = [0, false];
    if (!locked() && !noLock && !touch) pause();
  };
  document.addEventListener('pointerlockchange', onLockChange);
  const onMouseMove = (e: MouseEvent): void => {
    if (touch || !live() || !(locked() || noLock)) return;
    turn(e.movementX, e.movementY, 0.0021);
  };
  document.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('pointerdown', (e) => {
    if (!live()) return;
    if (e.pointerType === 'mouse') {
      if (!locked() && !noLock) return grab();
      if (e.button === 0) firing = true;
      if (e.button === 2) shootNet();
      return;
    }
    if (look) return;
    look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  const drag = (e: PointerEvent): void => {
    if (!look || e.pointerId !== look.id || !live()) return;
    turn(e.clientX - look.x, e.clientY - look.y, 0.0052);
    [look.x, look.y] = [e.clientX, e.clientY];
  };
  const drop = (e: PointerEvent): void => {
    if (look?.id === e.pointerId) look = null;
  };
  canvas.addEventListener('pointermove', drag);
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  const onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) firing = false;
  };
  window.addEventListener('mouseup', onMouseUp);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  // 搖桿
  const stickEl = $<HTMLElement>('.rg-stick');
  const knob = stickEl.firstElementChild as HTMLElement;
  const stickAt = (e: PointerEvent): void => {
    const r = stickEl.getBoundingClientRect();
    const R = r.width / 2;
    let [x, y] = [(e.clientX - r.left - R) / R, (e.clientY - r.top - R) / R];
    const l = Math.hypot(x, y);
    if (l > 1) [x, y] = [x / l, y / l];
    [stick.x, stick.y] = [x, y];
    knob.style.transform = `translate(${(x * R * 0.6).toFixed(1)}px, ${(y * R * 0.6).toFixed(1)}px)`;
  };
  stickEl.addEventListener('pointerdown', (e) => {
    stick.id = e.pointerId;
    stickEl.setPointerCapture(e.pointerId);
    stickAt(e);
  });
  stickEl.addEventListener('pointermove', (e) => e.pointerId === stick.id && stickAt(e));
  for (const t of ['pointerup', 'pointercancel'] as const)
    stickEl.addEventListener(t, (e) => {
      if ((e as PointerEvent).pointerId !== stick.id) return;
      stick.id = -1;
      [stick.x, stick.y] = [0, 0];
      knob.style.transform = '';
    });
  /** 手機的按鈕：按著算，按著拖曳也會轉頭（一邊噴一邊瞄） */
  const press = (b: HTMLElement, down: () => void, up?: () => void): void => {
    let from: { id: number; x: number; y: number } | null = null;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      from = { id: e.pointerId, x: e.clientX, y: e.clientY };
      b.setPointerCapture(e.pointerId);
      down();
    });
    b.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.id || !live()) return;
      turn(e.clientX - from.x, e.clientY - from.y, 0.0052);
      [from.x, from.y] = [e.clientX, e.clientY];
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      b.addEventListener(t, (e) => {
        if (from?.id !== (e as PointerEvent).pointerId) return;
        from = null;
        up?.();
      });
  };
  press($('.rg-fire'), () => (firing = true), () => (firing = false));
  press($('.rg-net'), () => shootNet());
  press($('.rg-load'), () => startReload());
  press(holdBtn, () => (holding = true), () => (holding = false));
  const onKey = (e: KeyboardEvent): void => {
    // 上面蓋著拿到的收集卡：按鍵給它（Esc 收起來）
    if (document.querySelector('.tc-overlay')) return;
    // 選單、輸入框照常；按鍵都不交給底下的雷達
    e.stopPropagation();
    const k = e.key.toLowerCase();
    if (e.type === 'keyup') {
      keys.delete(k);
      if (k === 'f' || k === 'e') holding = false;
      return;
    }
    if (!live()) {
      if (k === 'escape' && state === 'pause') resume();
      return;
    }
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'f', 'e', 'q', 'r'].includes(k)) e.preventDefault();
    if (k === 'escape') return pause();
    if (e.repeat) return;
    keys.add(k);
    if (k === 'f' || k === 'e') holding = true;
    if (k === 'q') shootNet();
    if (k === 'r') startReload();
    if (k === ' ' && hop === 0) hopV = 3.6;
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  const onHide = (): void => {
    if (document.hidden) pause();
  };
  document.addEventListener('visibilitychange', onHide);
  const onBlur = (): void => {
    keys.clear();
    [firing, holding] = [false, false];
  };
  window.addEventListener('blur', onBlur);

  // ---- 打
  const eye = (): P3 => [at[0], at[1], EYE + hop];
  const aimDir = (): P3 => [-Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
  const v3 = (p: P3): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]);
  function startReload(): void {
    if (!sim || state !== 'play' || reload > 0 || ammo >= sim.tank) return;
    reload = WATER.reload;
    firing = firing && touch;
    sound.spraying(false);
    sound.play('reload');
  }
  function shootNet(): void {
    if (!sim || state !== 'play' || netCool > 0 || sim.work) return;
    if (sim.nets <= 0) {
      sound.play('empty');
      return say('網子用完了');
    }
    sim.nets--;
    netCool = NET.every;
    netKick = 1;
    sound.play('net');
    const hit = sim.net(eye(), aimDir());
    throwNet(muzzleAt(gun.net), v3([hit.at[0], hit.at[1], hit.at[2]]));
    if (hit.n > 1) say(`一網 ${hit.n} 隻！`);
  }
  function fire(dt: number): boolean {
    const s = sim!;
    cool -= dt;
    if (!firing || reload > 0 || s.work || cool > 0) return firing && reload <= 0 && !s.work;
    if (ammo <= 0) {
      startReload();
      return false;
    }
    cool = Math.max(cool + 1 / WATER.rate, 0);
    ammo--;
    kick = 1;
    const [e, d] = [eye(), aimDir()];
    const r = s.spray(e, d);
    const from = muzzleAt(gun.muzzle);
    const to = r.rat ? v3([r.rat.p[0], r.rat.p[1], r.rat.z + 0.14]) : v3([e[0] + d[0] * r.far, e[1] + d[1] * r.far, Math.max(0.02, e[2] + d[2] * r.far)]);
    const len = from.distanceTo(to);
    const speed = 46;
    for (let k = 0; k < 3; k++) {
      const v = to.clone().sub(from).normalize().multiplyScalar(speed);
      v.x += (Math.random() - 0.5) * 0.7;
      v.y += (Math.random() - 0.5) * 0.7;
      v.z += (Math.random() - 0.5) * 0.7;
      pool.push({ p: from.clone().addScaledVector(v, k * 0.012), v, left: Math.max(0.02, len / speed - k * 0.012), r: 0.017, long: 5.5, fall: 0 });
    }
    window.setTimeout(() => !closed && splash(to, r.rat ? 6 : 3), (len / speed) * 1000);
    if (r.rat) {
      wetAt.set(r.rat.id, performance.now());
      crossEl.classList.remove('hit');
      void crossEl.offsetWidth;
      crossEl.classList.add('hit');
    }
    if (ammo <= 0) startReload();
    return true;
  }

  // ---- 走
  const stand = (p: P2): boolean => p[0] > S.box[0] + 0.45 && p[0] < S.box[2] - 0.45 && p[1] > S.box[1] + 0.45 && p[1] < S.box[3] - 0.45 && !!city?.canStand(p);
  function walk(dt: number): number {
    let [f, r] = [0, 0];
    if (keys.has('w') || keys.has('arrowup')) f++;
    if (keys.has('s') || keys.has('arrowdown')) f--;
    if (keys.has('d') || keys.has('arrowright')) r++;
    if (keys.has('a') || keys.has('arrowleft')) r--;
    if (stick.id >= 0) [f, r] = [-stick.y, stick.x];
    let l = Math.hypot(f, r);
    // 封洞的時候不走
    if (l < 0.12 || sim!.work) return 0;
    if (l > 1 || stick.id < 0) [f, r, l] = [f / l, r / l, 1];
    // 搖桿推到八成就是全速
    const v = RUN_MPS * (sim!.gear.shoes ? SHOES : 1) * Math.min(1, l / 0.8) * dt;
    [f, r] = [f / l, r / l];
    const d: P2 = [(-Math.sin(yaw) * f + Math.cos(yaw) * r) * v, (Math.cos(yaw) * f + Math.sin(yaw) * r) * v];
    const was = at;
    for (const q of [[at[0] + d[0], at[1] + d[1]], [at[0] + d[0], at[1]], [at[0], at[1] + d[1]]] as P2[])
      if (stand(q)) {
        at = q;
        break;
      }
    return Math.hypot(at[0] - was[0], at[1] - was[1]);
  }
  /** 手機：準星靠近老鼠就慢慢貼過去 */
  function assist(dt: number): void {
    if (!touch || !(firing || look)) return;
    const r = sim!.aimed(eye(), aimDir(), 15, 3.4);
    if (!r) return;
    const [dx, dy, dz] = [r.p[0] - at[0], r.p[1] - at[1], r.z + 0.14 - EYE - hop];
    const want = [Math.atan2(-dx, dy), Math.atan2(dz, Math.hypot(dx, dy))];
    let a = want[0] - yaw;
    a -= Math.round(a / (Math.PI * 2)) * Math.PI * 2;
    const most = (firing ? 1.5 : 0.7) * dt;
    yaw += clamp(a, -most, most);
    pitch += clamp(want[1] - pitch, -most, most);
  }

  // ---- 一回合一回合
  let run: string | null = null;
  let countT = 0;
  let board: RatBoard | null = null;
  let boardMsg = '';
  let tab: 'week' | 'all' = 'week';
  function show(html: string): void {
    panel.innerHTML = `<div class="rg-card">${html}</div>`;
    panel.hidden = false;
    $<HTMLElement>('.rg-pause').hidden = true;
  }
  const redrawBoard = (): void => {
    const el = panel.querySelector('.rg-board');
    if (el) el.outerHTML = boardHtml(board, tab, boardMsg);
  };
  function hide(): void {
    panel.hidden = true;
    panel.innerHTML = '';
    hud.hidden = false;
    $<HTMLElement>('.rg-pause').hidden = !touch;
  }
  function menu(): void {
    state = 'menu';
    const how = touch
      ? [['噴水', '抓老鼠，準星靠近會自動貼過去一點'], ['撒網', '一次罩住一群，只有幾張'], ['按住', '走到鼠洞、垃圾旁邊會出現按鈕，按住封洞、收垃圾']]
      : [['左鍵', '噴水抓老鼠，R 裝水'], ['右鍵', '撒網，一次罩住一群，只有幾張'], ['F', '走到鼠洞、垃圾旁邊按住：封洞、收垃圾'], ['WASD', '跑，滑鼠瞄準，Esc 暫停']];
    show(`<h2>滅鼠行動</h2><p class="rg-where">${info.name}</p>
      <p>鼠洞沒封，老鼠就一直來。三回合，每回合 2 分鐘：<b>鼠洞全部封好、老鼠剩不到兩成</b>就過關。</p>
      <ul class="rg-how">${how.map(([k, t]) => `<li><b>${k}</b><span>${t}</span></li>`).join('')}</ul>
      <div class="rg-row"><button type="button" class="rg-go" data-act="start">開始</button><button type="button" class="chip" data-act="exit">離開</button></div>
      <p class="rg-err" role="alert" hidden></p>
      <p class="rg-prize">第一次過關 <b>${FIRST_COINS}</b> 枚順幣和一張收集卡，之後每週第一次過關 <b>${WEEK_COINS}</b> 枚</p>
      ${boardHtml(board, tab, boardMsg)}
      <small class="rg-note">街道照真的地圖（有幾棟房子是估的）；鼠洞、垃圾的位置是遊戲編的，不是真的。</small>`);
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
    grab();
    run = null;
    let seed = Math.floor(Math.random() * 2 ** 31);
    if (!practice) {
      const r = await ratStart(o.stage, o.token);
      if (closed) return;
      if (!r.ok) {
        busy = false;
        letGo();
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
    sim = new RatSim(S, seed, { sees: (a, b) => city!.sees(a, b), solid: (p, z) => z < city!.roofAt(p) });
    at = [S.start[0], S.start[1]];
    yaw = (-S.start[2] * Math.PI) / 180;
    pitch = 0;
    round(0);
  }
  function round(k: number): void {
    const s = sim!;
    s.startRound(k);
    ammo = s.tank;
    [reload, cool, netCool] = [0, 0, 0];
    strides.clear();
    drawStuff();
    hide();
    state = 'count';
    countT = 3;
    lastCount = 4;
    set(roundEl, `第 ${k + 1} 回合`);
    say('', 0);
    grab();
  }
  let lastCount = 4;
  function resume(): void {
    if (state !== 'pause') return;
    hide();
    state = 'count';
    countT = 1.2;
    lastCount = 2;
    grab();
  }
  function shop(): void {
    state = 'shop';
    letGo();
    const s = sim!;
    const items = (): string =>
      (Object.keys(SHOP) as ShopId[])
        .map((id) => {
          const x = SHOP[id];
          const had = id !== 'nets' && s.gear[id];
          return `<button type="button" data-buy="${id}" ${had || s.cash < x.cost ? 'disabled' : ''} class="${had ? 'had' : ''}"><b>${x.name}</b><span>${x.note}</span><i>${had ? '買了' : `$${x.cost}`}</i></button>`;
        })
        .join('');
    const last = s.log[s.log.length - 1];
    show(`<h2>第 ${s.round + 1} 回合過關！</h2>
      <p>剩 ${mmss(Math.max(0, ROUND_S - last.t / 10))}，目前 <b>${s.score.toLocaleString()}</b> 分</p>
      <div class="rg-shop"><div class="rg-cash">經費 <b>$${s.cash}</b></div><div class="rg-items">${items()}</div></div>
      <div class="rg-row"><button type="button" class="rg-go" data-act="next">第 ${s.round + 2} 回合</button></div>`);
  }
  async function finish(): Promise<void> {
    state = 'end';
    letGo();
    const s = sim!;
    const won = s.phase === 'done';
    const open = s.openHoles;
    const title = won ? '滅鼠成功！' : '時間到';
    const why = won ? '鼠洞都封好了，老鼠進不來了' : open ? `還有 ${open} 個鼠洞沒封，老鼠會一直來` : `鼠洞都封好了，老鼠還有 ${s.rats.length} 隻`;
    const count = (re: RegExp): number => s.log.reduce((n, r) => n + (r.e.match(re)?.length ?? 0), 0);
    const real = `<div class="rg-real"><b>真的鼠患也是這樣解決</b><p>封洞、收垃圾、廚餘加蓋，老鼠才不會一直回來。社區可以請管委會向環保局申請「鼠類偵防師」來看，或打 1999 問。</p><button type="button" class="chip" data-act="issue">看${info.name}的老鼠問題</button></div>`;
    const draw = (mid: string): void =>
      show(`<h2>${title}</h2><p>${why}</p>
        <div class="rg-final"><b>${s.score.toLocaleString()}</b><span>分</span></div>
        <ul class="rg-stats"><li><b>${count(/[sr]/g)}</b>隻老鼠</li><li><b>${count(/h/g)}</b>個鼠洞封好</li><li><b>${count(/g/g)}</b>堆垃圾收掉</li></ul>
        ${mid}
        <div class="rg-row"><button type="button" class="rg-go" data-act="start">再玩一次</button><button type="button" class="chip" data-act="exit">離開</button></div>
        <p class="rg-err" role="alert" hidden></p>
        ${run === null && !mid ? '' : boardHtml(board, tab, boardMsg)}
        ${real}`);
    if (!run) return draw('<p class="rg-got">這場是練習，成績沒有記</p>');
    draw('<p class="rg-got">成績送出中…</p>');
    const send = async (): Promise<void> => {
      const r = await ratFinish(run!, s.log, o.token);
      if (closed || state !== 'end' || sim !== s) return;
      if (!r.ok) {
        // 沒連上的可以再送一次；伺服器說不算的就寫原因
        draw(`<p class="rg-got bad">${esc(r.message)}${r.status ? '' : ' <button type="button" class="chip" data-act="resend">再送一次</button>'}</p>`);
        resend = send;
        return;
      }
      const d: RatFinish = r.data;
      board = d.board;
      tab = 'week';
      o.onCoins(d.have);
      if (d.coins) sound.play('buy');
      if (d.card) o.onCard(d.card);
      draw(`<p class="rg-got${d.coins ? ' coin' : ''}">${d.coins ? `<img src="${import.meta.env.BASE_URL}items/coin.webp" alt=""><b>+${d.coins} 枚順幣</b>` : esc(d.why ?? '')}</p>${d.score ? `<p class="rg-rank">${d.best ? '你這週最好的成績，' : '你這週最好的一場'}排第 <b>${d.rank}</b> 名</p>` : ''}`);
    };
    await send();
  }
  let resend: (() => Promise<void>) | null = null;
  panel.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act], [data-buy], [data-tab]');
    if (!t) return;
    if (t.dataset.tab) {
      tab = t.dataset.tab as 'week' | 'all';
      return redrawBoard();
    }
    if (t.dataset.buy) {
      if (sim?.buy(t.dataset.buy as ShopId)) {
        sound.play('buy');
        shop();
      }
      return;
    }
    switch (t.dataset.act) {
      case 'start':
        return void start();
      case 'practice':
        return void start(true);
      case 'resume':
        return resume();
      case 'next':
        return round(sim!.round + 1);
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
  $('.rg-pause').addEventListener('click', pause);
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

  /** 模擬裡發生的事：畫面、聲音 */
  function react(): void {
    for (const e of sim!.take()) {
      if (e.type === 'caught') {
        const p = v3([e.rat.p[0], e.rat.p[1], e.rat.z]);
        puff(p);
        caged(e.rat.kind, p);
        const near = clamp(1.3 - Math.hypot(e.rat.p[0] - at[0], e.rat.p[1] - at[1]) / 22, 0.25, 1);
        sound.play('puff', near);
        sound.play('squeak', near);
        feed(`${RATS[e.rat.kind].name} ${e.points ? `+${e.points}` : '抓夠多了，快去封洞'}`);
      } else if (e.type === 'hit') {
        if (Math.random() < 0.35) sound.play('squeak', 0.5);
      } else if (e.type === 'bite') {
        sound.play('bite');
        say('老鼠咬開鐵網了！先趕走牠');
      } else if (e.type === 'sealed') {
        holeMesh[e.hole].material = sealedMat;
        const h = sim!.holes[e.hole];
        puff(v3([h.p[0] + h.n[0] * 0.3, h.p[1] + h.n[1] * 0.3, 0.3]), 1.3);
        sound.play('seal');
        feed('封好一個鼠洞 +100', 'good');
        say(sim!.openHoles ? `還有 ${sim!.openHoles} 個鼠洞` : '鼠洞都封好了，把剩下的老鼠抓一抓');
      } else if (e.type === 'bagged') {
        const t = sim!.trash[e.trash];
        stuff.remove(trashMesh[e.trash]);
        const b = trashBin();
        place(b, t.p, 0, t.n);
        stuff.add(b);
        trashMesh[e.trash] = b;
        puff(v3([t.p[0], t.p[1], 0.2]), 1.4);
        sound.play('bag');
        feed('垃圾收掉了 +40', 'good');
      } else if (e.type === 'won') {
        sound.play('win');
        const last = sim!.phase === 'done';
        state = 'end';
        letGo();
        say(last ? '滅鼠成功！' : `第 ${e.round + 1} 回合過關！`, 1400);
        window.setTimeout(() => !closed && (last ? void finish() : shop()), 1300);
      } else if (e.type === 'lost') {
        sound.play('lose');
        state = 'end';
        letGo();
        say('時間到', 1400);
        window.setTimeout(() => !closed && void finish(), 1300);
      }
    }
  }

  // ---- 畫
  let [w, h] = [1, 1];
  const resize = (): void => {
    [w, h] = [root.clientWidth || 1, root.clientHeight || 1];
    renderer.setSize(w, h);
    camera.aspect = handCam.aspect = w / h;
    // 直的手機：上下看寬一點，左右才不會太窄
    camera.fov = w < h ? 82 : 70;
    camera.updateProjectionMatrix();
    handCam.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
  let frame = 0;
  let drawn = [0, 0];
  let last = performance.now();
  function tick(now: number): void {
    if (closed) return;
    frame = requestAnimationFrame(tick);
    const gap = now - last;
    last = now;
    // 卡住的時候一格最多算 0.1 秒（遊戲時間變慢，不會一下跳過去）
    const dt = Math.min(0.1, gap / 1000);
    if (pace.frame(gap)) {
      setFine();
      renderer.setSize(w, h);
    }
    const s = sim;
    let moved = 0;
    let spraying = false;
    if (s && state === 'count') {
      countT -= dt;
      const n = Math.ceil(countT);
      if (n < lastCount && n > 0) {
        lastCount = n;
        if (countT > 0.05) say(String(n), 0);
        sound.play('tick');
      }
      if (countT <= 0) {
        state = 'play';
        say('開始！', 900);
        sound.play('go');
      }
    }
    if (s && state === 'play') {
      moved = walk(dt);
      assist(dt);
      hopV -= 11 * dt;
      hop = Math.max(0, hop + hopV * dt);
      if (hop === 0) hopV = Math.max(0, hopV);
      netCool = Math.max(0, netCool - dt);
      if (reload > 0 && (reload -= dt) <= 0) [reload, ammo] = [0, s.tank];
      const job = s.reach(at);
      const doing = holding ? (s.work ?? job) : null;
      // 一格太久的分成幾小步（老鼠才不會跳過轉角）
      const n = Math.ceil(dt / 0.034);
      for (let k = 0; k < n && s.phase === 'play'; k++) s.step(dt / n, at, doing);
      if (s.phase === 'play') spraying = fire(dt);
      react();
    }
    sound.spraying(spraying && state === 'play');
    camera.position.set(at[0], EYE + hop, -at[1]);
    camera.rotation.set(pitch, yaw, 0);
    camera.updateMatrixWorld();
    dome.position.copy(camera.position);
    if (city) city.update(at, 1, 0);
    if (s) {
      drawRats(state === 'pause' || state === 'shop' ? 0 : dt, now);
      if (state !== 'menu') {
        drawHud(s);
        drawMarks(w, h);
        drawMap(now);
      }
    }
    drawDrops(dt);
    drawShows(dt);
    // 水槍：走路晃一點、噴水往後頂、裝水往下收
    sway += moved * 2.1;
    kick = Math.max(0, kick - dt * 9);
    netKick = Math.max(0, netKick - dt * 3);
    const down = reload > 0 ? Math.sin(clamp(1 - reload / WATER.reload, 0, 1) * Math.PI) : s?.work ? 0.75 : 0;
    // 直的手機：小一點、往下（右下角有按鈕）
    const [gx, gy, gz] = w < h ? [0.17, -0.3, -1.05] : [0.3, -0.27, -0.72];
    gun.group.position.set(gx + Math.sin(sway) * 0.006, gy - down * 0.17 + Math.abs(Math.cos(sway)) * 0.006, gz + kick * 0.016 + netKick * 0.06);
    gun.group.rotation.set(0.05 + kick * 0.018 + netKick * 0.12 - down * 0.7, 0.09, 0);
    const full = s ? (reload > 0 ? 1 - reload / WATER.reload : ammo / s.tank) : 1;
    gun.water.scale.set(1, Math.max(0.05, full), 1);
    gun.water.position.z = 0.086 * (1 - full);
    renderer.clear();
    renderer.render(scene, camera);
    if (import.meta.env.DEV) drawn = [renderer.info.render.calls, renderer.info.render.triangles];
    if (state !== 'menu' && state !== 'shop') {
      renderer.clearDepth();
      renderer.render(hand, handCam);
    }
  }
  function drawHud(s: RatSim): void {
    set(clockEl, mmss(Math.ceil(Math.max(0, ROUND_S - s.clock))));
    clockEl.classList.toggle('late', ROUND_S - s.clock < 20);
    const cnt = `<span class="hole">${ICON.hole}${s.holes.length - s.openHoles}/${s.holes.length}</span><span class="rat">${ICON.rat}${s.rats.length}</span>`;
    if (countEl.dataset.v !== cnt) {
      countEl.dataset.v = cnt;
      countEl.innerHTML = cnt;
    }
    set(ammoEl, reload > 0 ? '裝水中' : String(ammo));
    set(ammoNote, reload > 0 ? '' : `/ ${s.tank}`);
    set(netEl, String(s.nets));
    set(scoreEl, `${s.score.toLocaleString()} 分`);
    crossEl.classList.toggle('on', !!s.aimed(eye(), aimDir(), WATER.range));
    const job = s.work ?? s.reach(at);
    const name = job ? (job.kind === 'hole' ? '封鼠洞' : '收垃圾') : '';
    doEl.hidden = !job || (touch && !s.work);
    if (job) {
      set(doEl.lastElementChild as HTMLElement, s.work ? `${name}中…` : `按住 F ${name}`);
      const part = s.work ? s.work.t / (job.kind === 'hole' ? s.sealTime : BAG_S) : 0;
      (doEl.firstElementChild as HTMLElement).style.setProperty('--p', `${Math.round(part * 360)}deg`);
    }
    if (touch) {
      holdBtn.hidden = !job;
      if (job) set(holdBtn, `按住${name}`);
      else holding = false;
    }
  }

  // ---- 載入街道，蓋好再收「載入中」
  const base = `${import.meta.env.BASE_URL}earth3d/rat/${o.stage}/`;
  const get = <T,>(path: string): Promise<T> => fetch(base + path).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))));
  const far = 1e6;
  void get<EarthIndex>('index.json')
    .then(async (data) => {
      const cells = new Map(await Promise.all(data.cells.map(async (k) => [k, await get<EarthCell>(`c/${k}.json`)] as const)));
      if (closed) return;
      city = buildEarthCity({
        data,
        cell: (k) => Promise.resolve(cells.get(k)!),
        // 沒有國館：外框放到很遠的地方
        outline: [[far, far], [far + 1, far], [far + 1, far + 1]],
        grass: new THREE.MeshLambertMaterial({ color: 0x6f8a52 }),
        anisotropy: Math.min(renderer.capabilities.getMaxAnisotropy(), touch ? 4 : 8),
        parkMap: { lawns: [], water: [], paths: [], buildings: [], trees: [] },
      });
      scene.add(city.group);
      // 格子一格一格整理好、蓋好（資料都讀好了，等幾個 Promise 就好）
      for (let k = 0; k < 200 && !closed && (!city.ready(at, 400) || city.left(at) > 0); k++) {
        city.prebuild(at, 1000, 400);
        await new Promise((r) => setTimeout(r, 0));
      }
      if (closed) return;
      city.update(at, 1, 0);
      renderer.compile(scene, camera);
      menu();
      last = performance.now();
      tick(last);
      o.onReady();
      void loadBoard();
    })
    .catch((e: unknown) => {
      console.warn('rat game', e);
      if (closed) return;
      close();
      alert('滅鼠行動載入失敗，請再試一次');
    });

  function close(): void {
    if (closed) return;
    letGo();
    closed = true;
    cancelAnimationFrame(frame);
    window.clearTimeout(sayT);
    document.removeEventListener('pointerlockchange', onLockChange);
    document.removeEventListener('pointerlockerror', failed);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('resize', resize);
    sound.close();
    for (const sc of [scene, hand])
      sc.traverse((x) => {
        if (!(x instanceof THREE.Mesh || x instanceof THREE.Sprite)) return;
        x.geometry.dispose();
        for (const m of Array.isArray(x.material) ? x.material : [x.material]) {
          (m as THREE.MeshBasicMaterial).map?.dispose();
          m.dispose();
        }
      });
    renderer.dispose();
    renderer.forceContextLoss();
    root.remove();
    o.onExit();
  }
  if (import.meta.env.DEV)
    Object.assign(window, {
      ratDev: {
        sim: () => sim,
        state: () => state,
        at: () => at,
        yaw: () => yaw,
        go: (p: P2, y = yaw, x = pitch) => ([at, yaw, pitch] = [p, y, x]),
        hold: (v: boolean) => (holding = v),
        fire: (v: boolean) => (firing = v),
        stand,
        info: () => drawn,
        round,
      },
    });
  return close;
}
