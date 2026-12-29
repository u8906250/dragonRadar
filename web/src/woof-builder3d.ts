/**
 * 3D 汪星的建造小幫手（2026-12-16 使用者說在 3D 裡請他蓋）：一顆戴工地帽的橘色小圓球，大家都看得到（12-17 起）。
 * 管理者請他蓋不用順幣，其他人一次 10 枚（先暫扣，沒蓋成退回），大家合起來到這個月的額度用完為止。
 * 在國館外面陪著你（不進國館，你停下來才出現在旁邊）；點他打開面板說要蓋什麼、蓋在哪裡，伺服器請 Claude 蓋成草稿（worker/src/woofBuilder.ts），
 * 蓋好在這裡拍幾張照片給他看、他自己修，最後回一句。點作品可以請他改、還原、拆掉；公開、收回只有管理者能按。
 * 地球的市政小幫手（2026-12-22 使用者說「放個小幫手 用來解決市政問題 使用可以詢問 並 實作解決 在地圖上可檢視並評分 最後由管理員決定」，在 3D 裡面）：
 * 同一個小幫手（host 給 civic），請他替公民雷達的市政問題蓋解決方案；蓋好大家都看得到、可以給 1～5 顆星，管理員最後按採用、不採用。
 * 也可以打字問他建議（2026-12-22 使用者說「可以詢問 市政小幫手 有什麼建議」，選了在面板打字問、一次 1 枚順幣）：面板切到「問建議」，
 * 他用文字回答（worker/src/civicAdvice.ts），回答列在市政問題的卡片，大家評分；蓋得出來的建議可以「照這個蓋」切回請他提案
 */
import * as THREE from 'three';
import { ADOPT_COINS, ADVICE_COINS, PROPOSAL_EDITS, type CivicAdvice, type WoofBuilderApi, type WoofBuilderState } from './api';
import type { WoofBuild } from './woof-build';
import type { BuildFrame } from './woof-build3d';
import type { Pt } from './woof-land';

/** 拍一張：鏡頭在哪、看哪裡（[東, 北, 高]）、幾點的天色（沒寫是現在） */
export interface Shot {
  from: [number, number, number];
  to: [number, number, number];
  hour?: number;
  /** 作品裡的生物睡著的樣子（沒寫是在家站著） */
  asleep?: boolean;
}
/** 地球的市政提案（park3d 給）：哪一則市政問題、同一則的提案換著看、評分、管理員決定 */
export interface CivicHost {
  /** 離你最近的市政問題（請他提案的時候帶著）；走得到的那一塊裡沒有是 null */
  near(): number | null;
  /** 離你最近、還沒結案的市政問題有多遠（公尺）；沒有是 Infinity */
  away(): number;
  title(issue: number): string;
  /** 同一則問題看得到的提案（照順序），◀ ▶ 換著看 */
  siblings(b: WoofBuild): WoofBuild[];
  /** 3D 裡這一則問題改看這個提案（同一則問題一次只畫一個，提案可以重疊） */
  show(b: WoofBuild): void;
  rate(id: number, stars: number): Promise<void>;
  /** 只有管理者；回傳給了請他提的人幾枚順幣 */
  decide(id: number, d: 'adopted' | 'rejected' | null): Promise<number>;
  /** 打字問建議（等他回答完） */
  advise(issue: number, question: string): Promise<CivicAdvice>;
}
export interface BuilderHost {
  root: HTMLElement;
  /** 地球的市政小幫手才有 */
  civic?: CivicHost;
  /** 這個作品在 3D 裡畫出來（市政提案：換成看這個，才拍得到照片） */
  focus?(id: number): void;
  scene: THREE.Scene;
  api: WoofBuilderApi;
  /** 進來時問到的狀態 */
  first: WoofBuilderState;
  /** 現在有幾枚順幣（道具欄跟著改） */
  coins(n: number): void;
  /** 還沒公開、別人請他蓋的（管理者看要不要公開）、過去看 */
  waiting(): WoofBuild[];
  goTo(id: number): void;
  /** 你在汪星走著（沒在搭火箭、街道載入好了） */
  active(): boolean;
  you(): { p: Pt; yaw: number };
  /** 你在車上：他不跟，下車才出現 */
  riding(): boolean;
  inHall(p: Pt): boolean;
  /** 他站得住：國館外面、不是房子、水、作品的牆 */
  ok(p: Pt): boolean;
  floor(p: Pt): number;
  /** 車子快撞到他（地球的叫車）：這一格退到哪裡；不用退是 null */
  aside?(p: Pt, dt: number): Pt | null;
  /** 離 p 最近、他站得住的國館外面 */
  outsideNear(p: Pt): Pt | null;
  ll(p: Pt): [number, number];
  frame(id: number): BuildFrame | null;
  /** 重新讀作品、畫出來 */
  reload(): Promise<void>;
  /** 那裡的地面載入好了，可以拍照 */
  ready(p: Pt): boolean;
  /** 拍照（JPEG 的 data:）；不給就是你現在看到的樣子（晚上的話照白天拍） */
  shoot(shots?: Shot[]): string[];
  msg(text: string, ms?: number): void;
  /** 打開面板：放開走路的按鍵 */
  release(): void;
  redraw(): void;
  redrawMaps(): void;
}
export interface Builder {
  /** 每一格：過來、轉頭；有變回傳 true */
  update(now: number, dt: number): boolean;
  /** 點到他的話多遠 */
  pick(r: THREE.Raycaster): number | null;
  /** issue：從市政問題的卡片按「請小幫手想辦法」（地球）；mode：問建議（ask）還是請他提案（build）；text：先填好的（「照這個蓋」） */
  open(build?: WoofBuild, issue?: number, mode?: 'ask' | 'build', text?: string): void;
  /** 點這個作品要打開面板：管理者每一個都可以，其他人只有自己請他蓋的（市政提案大家都可以：評分、換著看） */
  owns(b: WoofBuild): boolean;
  /** 面板開著的話關掉，回傳有沒有關 */
  close(): boolean;
  send(): void;
  /** 地圖上畫他在哪 */
  spot(): Pt | null;
  dispose(): void;
}

/** 離你多遠就過來、出現在多近的地方（公尺） */
const FOLLOW_M = 14;
const BESIDE_M = 4.8;
/** 你停下來多久他才過來（2026-12-22 使用者說「移動時小幫手不用一直跟著 停下來再瞬間移動即可」） */
const STILL_MS = 1000;
/**
 * 市政小幫手：離市政問題這麼近（公尺）才出現（2026-12-23 使用者說「如果附近沒有市政問題 就不用出現」）；
 * 出現以後走遠一點才收起來，站在邊邊不會一直閃
 */
export const CIVIC_NEAR_M = 100;
export const civicNear = (away: number, shown: boolean): boolean => away <= (shown ? CIVIC_NEAR_M * 1.2 : CIVIC_NEAR_M);
const POLL_MS = 4000;
/** 開著面板等他幫別人蓋完：多久看一次 */
const WAIT_MS = 10_000;
const EYES = 1.6;

/** 在想的時候頭上的想法雲：白色的雲、右下兩顆小泡泡（接到他的頭，他面向你的時候雲在你看過去的左上），裡面 n 個點（1～3，一個一個亮） */
function thinkTexture(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [128, 96];
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#2c211c';
  g.lineWidth = 4;
  const blob = (x: number, y: number, r: number): void => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  };
  blob(114, 86, 6);
  blob(100, 72, 9);
  // 雲：幾個圓疊起來，先描邊再塗白蓋掉裡面的線
  const puffs: Array<[number, number, number]> = [[72, 44, 24], [48, 34, 24], [28, 48, 20], [52, 56, 22]];
  g.beginPath();
  for (const [x, y, r] of puffs) {
    g.moveTo(x + r + 2, y);
    g.arc(x, y, r + 2, 0, Math.PI * 2);
  }
  g.fillStyle = '#2c211c';
  g.fill();
  g.beginPath();
  for (const [x, y, r] of puffs) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, Math.PI * 2);
  }
  g.fillStyle = '#ffffff';
  g.fill();
  g.fillStyle = '#2c211c';
  for (let k = 0; k < 3; k++) {
    g.globalAlpha = k < n ? 1 : 0.22;
    g.beginPath();
    g.arc(32 + k * 18, 46, 5.5, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 在想的樣子要動的部分：眼睛（連亮點）往上看、笑臉換成小圓嘴、頭上的想法雲 */
interface ThinkParts {
  eyes: Array<{ m: THREE.Mesh; base: THREE.Vector3 }>;
  smile: THREE.Mesh;
  oh: THREE.Mesh;
  cloud: THREE.Sprite;
  frames: THREE.CanvasTexture[];
}

/** 他的樣子：往北（−z）看，約 0.9 公尺高 */
function makeBody(): { root: THREE.Group; hammer: THREE.Group; think: ThinkParts } {
  const root = new THREE.Group();
  root.name = 'woof-builder';
  const lam = (color: string, glow = 0.16): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: glow });
  const ball = new THREE.SphereGeometry(1, 36, 26);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, at: [number, number, number], size: [number, number, number] = [1, 1, 1], to: THREE.Object3D = root): THREE.Mesh => {
    const x = new THREE.Mesh(g, m);
    x.position.set(...at);
    x.scale.set(...size);
    x.castShadow = true;
    to.add(x);
    return x;
  };
  const skin = lam('#ec9a68');
  const dark = new THREE.MeshLambertMaterial({ color: '#2c211c' });
  const yellow = lam('#f7c948', 0.3);
  // 圓圓的身體、淺色的肚子、兩隻短短的腳
  add(ball, skin, [0, 0.4, 0], [0.33, 0.34, 0.31]);
  add(ball, lam('#fde6cd'), [0, 0.31, -0.1], [0.235, 0.2, 0.24]);
  const eyes: ThinkParts['eyes'] = [];
  for (const s of [-1, 1]) {
    add(ball, lam('#cf7b4b'), [s * 0.14, 0.055, -0.07], [0.1, 0.06, 0.14]);
    // 眼睛、眼睛裡的亮點、臉頰
    const eye = add(ball, dark, [s * 0.105, 0.5, -0.275], [0.036, 0.052, 0.024]);
    const glint = add(ball, new THREE.MeshBasicMaterial({ color: '#ffffff' }), [s * 0.105 + 0.012, 0.52, -0.297], [0.012, 0.014, 0.008]);
    glint.castShadow = false;
    for (const m of [eye, glint]) eyes.push({ m, base: m.position.clone() });
    add(ball, lam('#f59a94'), [s * 0.185, 0.43, -0.24], [0.04, 0.024, 0.02]);
  }
  // 微笑；在想的時候換成歪一邊的小圓嘴
  const smile = add(new THREE.TorusGeometry(0.034, 0.0085, 6, 14, Math.PI), dark, [0, 0.468, -0.308]);
  smile.rotation.set(-0.12, 0, Math.PI);
  const oh = add(new THREE.TorusGeometry(0.016, 0.0075, 6, 14), dark, [0.028, 0.462, -0.306]);
  oh.rotation.x = -0.12;
  oh.visible = false;
  // 頭上的想法雲（一直面向你）
  const frames = [1, 2, 3].map(thinkTexture);
  const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: frames[2], transparent: true, depthWrite: false }));
  cloud.scale.set(0.62, 0.465, 1);
  cloud.position.set(0.3, 1.02, 0);
  cloud.visible = false;
  root.add(cloud);
  // 工地帽：半圓的帽子、帽簷（前面長一點）、中間一條
  const hat = new THREE.Group();
  hat.position.set(0, 0.585, 0.015);
  hat.rotation.x = 0.1;
  root.add(hat);
  add(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), yellow, [0, 0, 0], [0.285, 0.24, 0.285], hat);
  add(new THREE.CylinderGeometry(1, 1, 0.026, 24), yellow, [0, 0.008, -0.035], [0.325, 1, 0.36], hat);
  add(new THREE.SphereGeometry(1, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2), lam('#fff3cf', 0.3), [0, 0.012, 0], [0.05, 0.248, 0.3], hat);
  // 小槌子，蓋的時候拿出來
  const hammer = new THREE.Group();
  hammer.position.set(0.36, 0.3, -0.1);
  hammer.rotation.z = -0.35;
  hammer.visible = false;
  root.add(hammer);
  add(new THREE.CylinderGeometry(0.018, 0.022, 0.36, 8), lam('#a9794f'), [0, 0.14, 0], [1, 1, 1], hammer);
  add(new THREE.BoxGeometry(0.09, 0.09, 0.19), lam('#8d959a'), [0, 0.33, 0], [1, 1, 1], hammer);
  return { root, hammer, think: { eyes, smile, oh, cloud, frames } };
}

/** 拍作品的五個角度（白天四張、晚上一張；裡面有生物的，後面和近看換成拍牠、晚上拍牠睡覺）；free 是鏡頭到作品中間有沒有被房子、樹幹擋住 */
export function shotsOf(f: Pick<BuildFrame, 'c' | 'base' | 'far' | 'hi' | 'beast'> & { heading: number }, ground: (p: Pt) => number, free: (a: Pt, b: Pt) => boolean): Array<Shot & { name: string }> {
  // 剛好看得到整個作品（左右、上下）
  const D = Math.max(f.far * 1.85, f.hi * 1.4);
  const view = (name: string, around: number, up: number, hour: number, near = 1): Shot & { name: string } => {
    const d = Math.max(3, D * near);
    const eye = (turn: number): Pt => {
      const a = ((f.heading + turn) * Math.PI) / 180;
      const flat = d * Math.cos((up * Math.PI) / 180);
      return [f.c[0] + Math.sin(a) * flat, f.c[1] + Math.cos(a) * flat];
    };
    // 被房子擋住的換旁邊一點的角度
    const turn = [0, 20, -20, 40, -40, 60, -60].map((t) => around + t).find((t) => free(eye(t), f.c)) ?? around;
    const p = eye(turn);
    const mid = f.base + Math.min(f.hi * 0.5, f.hi);
    return { name, from: [p[0], p[1], Math.max(ground(p) + EYES, mid + d * Math.sin((up * Math.PI) / 180))], to: [f.c[0], f.c[1], mid], hour };
  };
  const main = [view('by day, from the front and a little to its right', 25, 6, 10), view('by day, from high up in front on its left', -40, 42, 10)];
  const b = f.beast;
  if (b) {
    /** 生物的近照：從牠的前面順時針 around 度 */
    const near = (name: string, around: number, up: number, hour: number, asleep = false): Shot & { name: string } => {
      const d = Math.max(0.8, Math.max(b.r * 2.6, b.hi * 1.9));
      const a = ((b.heading + around) * Math.PI) / 180;
      const z = f.base + b.z + b.hi * (asleep ? 0.3 : 0.5);
      return { name, from: [b.c[0] + Math.sin(a) * d, b.c[1] + Math.cos(a) * d, z + Math.max(0.15, d * Math.tan((up * Math.PI) / 180))], to: [b.c[0], b.c[1], z], hour, asleep };
    };
    return [...main, near('the creature by day, standing, from its front right', 35, 10, 10), near('the creature by day, standing, from its left side', -95, 8, 10), near('the creature at night, asleep, from its front left', -35, 22, 23, true)];
  }
  return [
    ...main,
    view('by day, from behind', 200, 14, 10),
    view('by day, what a person sees close up, coming from the front', 8, 0, 10, 0.5),
    view('at night, from the front on its left', -15, 4, 21, 0.75),
  ];
}

export function createBuilder(h: BuilderHost): Builder {
  const { root: body, hammer, think } = makeBody();
  /** 現在是不是在想的樣子、想法雲亮到第幾個點 */
  let pondering = false;
  let dots = -1;
  body.visible = false;
  h.scene.add(body);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at: Pt | null = null;
  let yaw = 0;
  /** 你上一格在哪裡、從什麼時候停下來的 */
  let youAt: Pt | null = null;
  let stillAt = 0;
  let grow = 1;
  /** 正在讓車子過 */
  let hopping = false;
  let lookAt = -Infinity;
  let state: WoofBuilderState = h.first;
  let closed = false;
  const admin = h.api.admin;
  const job = () => state.job;
  /** 在蓋自己請的（管理者：不管誰請的） */
  const busy = (): boolean => job()?.status === 'think' || job()?.status === 'photos';
  const got = (s: WoofBuilderState): void => {
    state = s;
    if (s.coins !== undefined) h.coins(s.coins);
  };

  const gap = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const turned = (p: Pt, a: number, d: number): Pt => [p[0] + Math.sin(a) * d, p[1] + Math.cos(a) * d];
  /** 他該站哪：你旁邊看得到的地方；蓋東西的時候在作品旁邊；你在國館裡就在外面等 */
  function goal(): Pt | null {
    const y = h.you();
    const site = busy() && job()?.build ? h.frame(job()!.build!) : null;
    if (site && gap(site.c, y.p) < 120) {
      // 已經在作品旁邊就不換地方（作品長大蓋到他站的地方才換）
      if (at && gap(at, site.c) < site.far + 2.5 && h.ok(at)) return at;
      const a = Math.atan2(y.p[0] - site.c[0], y.p[1] - site.c[1]);
      for (const t of [0.5, -0.5, 1, -1, 1.8, -1.8, 3]) {
        const q = turned(site.c, a + t, site.far + 1.2);
        if (h.ok(q)) return q;
      }
    }
    if (h.inHall(y.p)) return at && gap(at, y.p) < 90 ? at : h.outsideNear(y.p);
    if (at && gap(at, y.p) < FOLLOW_M) return at;
    const f = h.floor(y.p);
    for (const d of [BESIDE_M, BESIDE_M * 1.6, 2.4])
      for (const t of [18, -18, 45, -45, 80, -80, 120, -120, 180]) {
        const q = turned(y.p, y.yaw + (t * Math.PI) / 180, d);
        if (h.ok(q) && Math.abs(h.floor(q) - f) < 1.2) return q;
      }
    return at;
  }
  function update(now: number, dt: number): boolean {
    if (!h.active()) {
      const was = body.visible;
      body.visible = false;
      return was;
    }
    // 你走路、坐車的時候他留在原地；停下來才直接出現在旁邊
    const y = h.you().p;
    if (!youAt || h.riding() || gap(y, youAt) > 0.01) [youAt, stillAt] = [[y[0], y[1]], now];
    // 市政小幫手：附近沒有市政問題就不出現；在跟他說話（面板開著、等他回答）照樣在
    if (h.civic && el.hidden && !advising && !civicNear(h.civic.away(), !!at)) {
      if (!at) return false;
      at = null;
      body.visible = false;
      h.redrawMaps();
      return true;
    }
    if (now - stillAt > STILL_MS && now - lookAt > 400) {
      lookAt = now;
      const to = goal();
      if (to && (!at || gap(at, to) > 0.05)) {
        [at, grow] = [to, 0];
        yaw = Math.atan2(y[0] - to[0], y[1] - to[1]);
        h.redrawMaps();
      }
    }
    if (!at) return false;
    let moving = !body.visible;
    body.visible = true;
    let up = 0;
    if (grow < 1) {
      grow = Math.min(1, grow + dt * 4);
      moving = true;
    }
    // 車子快撞到他：往旁邊退開，小跳步
    const away = h.aside?.(at, dt) ?? null;
    if (away) at = away;
    if (away || hopping) moving = true;
    if (hopping && !away) h.redrawMaps();
    hopping = !!away;
    if (away) up = 0.09 * Math.abs(Math.sin(now / 70));
    const site = busy() && job()?.build ? h.frame(job()!.build!) : null;
    const face = site?.c ?? y;
    if (gap(face, at) > 0.3) {
      const d = ((((Math.atan2(face[0] - at[0], face[1] - at[1]) - yaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(d) > 0.02) {
        yaw += d * Math.min(1, dt * 9);
        moving = true;
      }
    }
    // 在想（2026-12-22 使用者說「小幫手在想的動作表情也幫我改變」）：等建議的回答、請他提案還沒蓋出第一版的時候；
    // 槌子收起來、眼睛往上看、小圓嘴、身體慢慢左右歪、頭上想法雲的點一個一個亮（減少動態：不晃、點不動）
    const thinking = advising || (busy() && job()?.status === 'think' && !job()?.version);
    if (thinking !== pondering) {
      pondering = thinking;
      think.smile.visible = !thinking;
      think.oh.visible = thinking;
      think.cloud.visible = thinking;
      for (const e of think.eyes) e.m.position.copy(e.base).add(thinking ? new THREE.Vector3(0.016, 0.022, 0.004) : new THREE.Vector3());
      if (!thinking) body.rotation.z = 0;
      dots = -1;
      moving = true;
    }
    if (thinking) {
      const n = calm ? 2 : Math.floor(now / 420) % 3;
      if (n !== dots) {
        dots = n;
        (think.cloud.material as THREE.SpriteMaterial).map = think.frames[n];
        moving = true;
      }
      if (!calm && gap(at, y) < 60) {
        body.rotation.z = Math.sin(now / 900) * 0.09;
        moving = true;
      } else body.rotation.z = calm ? 0.08 : body.rotation.z;
    }
    // 在蓋：拿著槌子敲
    const works = (busy() || state.others) && !thinking;
    if (hammer.visible !== works) moving = true;
    hammer.visible = works;
    if (works && !calm && gap(at, y) < 60) {
      const t = (now % 900) / 900;
      hammer.rotation.x = t < 0.3 ? -1.1 * Math.sin((t / 0.3) * Math.PI) : 0;
      up = t < 0.3 ? 0.05 * Math.sin((t / 0.3) * Math.PI) : 0;
      moving = true;
    }
    if (!moving) return false;
    body.position.set(at[0], h.floor(at) + up, -at[1]);
    body.rotation.y = -yaw;
    const s = grow < 1 ? Math.sin((grow * Math.PI) / 2) : 1;
    body.scale.setScalar(Math.max(0.01, s));
    return true;
  }

  // ---- 面板
  const el = document.createElement('div');
  el.className = 'p3d-builder';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '建造小幫手');
  el.innerHTML = `
    <div class="p3d-b-head"><b></b><button type="button" class="chip p3d-b-close" aria-label="關閉">✕</button></div>
    <div class="p3d-b-issue" hidden><span></span><button type="button" class="chip" data-act="prev" aria-label="上一個提案">◀</button><button type="button" class="chip" data-act="next" aria-label="下一個提案">▶</button></div>
    <div class="p3d-row p3d-b-mode" hidden><button type="button" class="chip" data-mode="ask">問建議</button><button type="button" class="chip" data-mode="build">請他提案</button></div>
    <div class="p3d-b-note"></div>
    <div class="p3d-b-answer" hidden></div>
    <div class="p3d-b-rate" hidden><span class="p3d-b-stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} 顆星">★</button>`).join('')}</span><small></small></div>
    <div class="p3d-row p3d-b-acts"><button type="button" class="chip" data-act="adopt"></button><button type="button" class="chip" data-act="reject"></button><button type="button" class="chip" data-act="public"></button><button type="button" class="chip" data-act="undo">還原上一版</button><button type="button" class="chip" data-act="remove">拆掉</button></div>
    <div class="p3d-b-say"><textarea rows="3" maxlength="500"></textarea><div class="p3d-row"><button type="button" class="chip primary" data-act="send"></button><small></small></div></div>
    <div class="p3d-b-state" role="status"><span></span><button type="button" class="chip" data-act="stop">叫他停</button></div>
    <div class="p3d-b-wait"></div>`;
  h.root.appendChild(el);
  const $ = <T extends HTMLElement>(s: string): T => el.querySelector<T>(s)!;
  const text = $<HTMLTextAreaElement>('textarea');
  let picked: WoofBuild | null = null;
  const civic = h.civic;
  /** 從市政問題的卡片打開的：替這一則想辦法 */
  let forIssue: number | null = null;
  /** 市政小幫手：問建議還是請他提案；剛問到的回答；正在問 */
  let mode: 'ask' | 'build' = 'build';
  let answer: CivicAdvice | null = null;
  let advising = false;
  /** 請他提案的時候是哪一則市政問題 */
  const issueNow = (): number | null => picked?.issue ?? forIssue ?? civic?.near() ?? null;
  let acting = false;
  /** 按過幾次按鈕：問狀態的回答比按鈕還早送出的就不用（舊的） */
  let rev = 0;
  let error = '';
  function draw(): void {
    if (picked) picked = h.frame(picked.id)?.build ?? null;
    const b = picked;
    const j = job();
    if (civic) return drawCivic(b);
    $('.p3d-b-head b').textContent = b ? `${b.name}${b.public ? '' : !admin ? '（還沒公開）' : b.asked ? '（別人請他蓋的，還沒公開）' : '（草稿，只有你看得到）'}` : '建造小幫手';
    const note = $('.p3d-b-note');
    $('.p3d-b-acts').hidden = !b || (!admin && b.public);
    for (const k of ['adopt', 'reject']) $(`[data-act=${k}]`).hidden = true;
    if (b) {
      $('[data-act=public]').textContent = b.public ? '收回' : '公開';
      $('[data-act=public]').hidden = !admin;
      $('[data-act=undo]').hidden = b.version < 2 || b.public;
    }
    const { cost = 0, coins = 0, full, others } = state;
    const why = b && (b.public ? (admin ? '公開的要先收回，他才能改' : '已經公開了，大家都看得到，不能再改') : b.mine ? '' : '這個不是他蓋的，他不會改');
    // 現在不能請他蓋的原因
    const wait = why || (others ? '他在幫別人蓋，等一下再來' : full ? `這個月的額度用完了，下個月再${admin ? '' : '請他'}蓋` : coins < cost ? `請他蓋一次要 ${cost} 枚順幣，你有 ${coins} 枚。每回報一則活動放上雷達，就拿到一枚` : '');
    $('.p3d-b-say').hidden = busy() || !!wait;
    // 可以請他蓋什麼（2026-12-17 起有會動的生物，使用者說要更新說明）
    note.textContent = b ? b.note : busy() || wait ? '' : '房子、橋、花草樹木都可以，也可以是會動的動物或想像的生物：牠會自己走路、睡覺，走近會看你。想自己開的，就說「可以駕駛的飛船」。';
    note.hidden = !note.textContent;
    const alive = b?.parts.some((p) => p.s === 'creature');
    text.placeholder = b ? `要他改什麼？例如：${alive ? '尾巴長一點、背上多長幾朵花' : '屋頂換成紅色、旁邊多種幾棵樹'}` : '想蓋什麼、蓋在哪裡？例如：在我前面蓋一座小木橋，旁邊種花；或是養一隻尾巴像蕨葉的小狐狸';
    $('[data-act=send]').textContent = `${b ? '請他改' : '請他蓋'}${cost ? `（${cost} 枚順幣）` : ''}`;
    $('.p3d-b-say small').textContent = admin ? left() : `你有 ${coins} 枚。蓋好先只有你看得到，管理者看過才公開`;
    const doing = j?.status === 'photos' ? '蓋好了，他在看照片檢查…' : j?.version ? '他在修…' : '他在想怎麼蓋…要幾分鐘，可以先去逛逛，蓋好會跟你說';
    const said = j ? `「${j.text.length > 16 ? `${j.text.slice(0, 16)}…` : j.text}」` : '';
    const last = !b && j ? `上一次${said}：${j.reply}${admin ? '' : back(j)}` : '';
    $('.p3d-b-state span').textContent = error || (busy() ? `${j?.asked ? `有人請他蓋${said}。` : ''}${doing}` : wait || last);
    $('[data-act=stop]').hidden = !admin || !busy();
    $('.p3d-b-state').hidden = !$('.p3d-b-state span').textContent;
    for (const x of el.querySelectorAll<HTMLButtonElement>('button[data-act]')) x.disabled = acting;
    // 管理者：別人請他蓋的，去看看要不要公開（新的在前，最多五個）
    const list = b || !admin ? [] : h.waiting();
    const box = $('.p3d-b-wait');
    box.hidden = !list.length;
    box.replaceChildren();
    if (!list.length) return;
    const t = document.createElement('small');
    t.textContent = `別人請他蓋的，等你看要不要公開（${list.length}）`;
    box.append(t);
    for (const w of [...list].reverse().slice(0, 5)) {
      const row = document.createElement('div');
      const go = document.createElement('button');
      [go.type, go.className, go.textContent] = ['button', 'chip', '去看'];
      go.dataset.go = String(w.id);
      row.append(w.name, go);
      box.append(row);
    }
  }
  /** 台北時間「12/29 14:30」 */
  function whenText(t: number): string {
    const d = new Date((t + 8 * 3600) * 1000);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  }
  /** 管理員看這個月的額度還剩幾成（2026-12-22 使用者說「把用了多少錢拿掉 只顯示剩幾%額度」，不寫金額） */
  function left(): string {
    const { spent = 0, cap = 0 } = state;
    return `這個月的額度還剩 ${cap > 0 ? Math.max(0, Math.floor((1 - spent / cap) * 100)) : 0}%`;
  }
  /** 現在不能請他蓋的原因（市政提案）：why 是看著的提案不能改的原因 */
  function waitWhy(why: string): string {
    const { cost = 0, coins = 0, full, others } = state;
    return why || (others ? '他在幫別人蓋，等一下再來' : full ? `這個月的額度用完了，下個月再${admin ? '' : '請他'}蓋` : coins < cost ? `請他提案一次要 ${cost} 枚順幣，你有 ${coins} 枚。每回報一則活動放上雷達，就拿到一枚` : '');
  }
  /** 地球的市政小幫手的面板：替哪一則想辦法、提案換著看、評分、管理員採用不採用 */
  function drawCivic(b: WoofBuild | null): void {
    const c = civic!;
    const j = job();
    const iss = issueNow();
    const tag = !b ? '' : b.decision === 'adopted' ? '（已採用）' : b.decision === 'rejected' ? '（不採用）' : b.public ? '' : admin && b.asked ? '（別人請他提的，還沒公開）' : '（草稿，只有你看得到）';
    $('.p3d-b-head b').textContent = b ? `${b.name}${tag}` : '市政小幫手';
    // 哪一則問題；看著提案的時候寫第幾個、◀ ▶ 換
    const sib = b ? c.siblings(b) : [];
    const k = b ? sib.findIndex((x) => x.id === b.id) : -1;
    $('.p3d-b-issue').hidden = iss === null;
    $('.p3d-b-issue span').textContent = iss === null ? '' : b ? `「${c.title(iss)}」的提案${sib.length > 1 ? ` ${k + 1}／${sib.length}` : ''}` : `替「${c.title(iss)}」想辦法`;
    for (const x of ['prev', 'next']) $(`[data-act=${x}]`).hidden = sib.length < 2;
    // 問建議／請他提案（沒在看提案的時候）
    const asking = !b && mode === 'ask';
    $('.p3d-b-mode').hidden = !!b || iss === null;
    for (const x of el.querySelectorAll<HTMLButtonElement>('[data-mode]')) x.setAttribute('aria-pressed', String(x.dataset.mode === mode));
    drawAnswer(asking ? iss : null);
    if (asking) return drawAsk(iss);
    // 評分：公開、沒被說不採用的；自己請他提的只看分數
    const rate = $('.p3d-b-rate');
    rate.hidden = !b || !b.public || b.decision === 'rejected';
    if (b && !rate.hidden) {
      const mine = b.myStars ?? 0;
      $('.p3d-b-stars').hidden = !!b.mine;
      for (const s of el.querySelectorAll<HTMLButtonElement>('[data-star]')) s.classList.toggle('on', Number(s.dataset.star) <= mine);
      $('.p3d-b-rate small').textContent = `${b.votes ? `平均 ${b.stars} 顆星（${b.votes} 人評）` : '還沒有人評分'}${b.mine ? '' : mine ? `・你給 ${mine} 顆` : '・點星星評分'}`;
    }
    // 管理員：採用、不採用（再按一次改回還沒決定）；請他提的人：還沒決定前可以還原、拆掉
    const own = !!b?.mine;
    $('.p3d-b-acts').hidden = !b || (!admin && (!own || !!b.decision));
    if (b) {
      $('[data-act=adopt]').textContent = b.decision === 'adopted' ? '取消採用' : '採用';
      $('[data-act=reject]').textContent = b.decision === 'rejected' ? '取消不採用' : '不採用';
      for (const x of ['adopt', 'reject']) $(`[data-act=${x}]`).hidden = !admin || !b.public;
      $('[data-act=public]').textContent = '公開';
      $('[data-act=public]').hidden = !admin || b.public;
      $('[data-act=undo]').hidden = b.version < 2 || !!b.decision;
    }
    // 一般人一週一個新提案、每個提案改 2 次（2026-12-22 使用者說的）
    const next = !admin && state.nextProposal && state.nextProposal * 1000 > Date.now() ? state.nextProposal : 0;
    const why = b
      ? b.decision
        ? admin
          ? `已經${b.decision === 'adopted' ? '採用' : '不採用'}了，要他改先按「取消${b.decision === 'adopted' ? '採用' : '不採用'}」`
          : '管理員已經決定了，不能再改'
        : own && !admin && b.editsLeft === 0
          ? `這個提案已經請他改了 ${PROPOSAL_EDITS} 次，不能再改了（還可以還原上一版）`
          : ''
      : iss === null
        ? '這附近沒有市政問題'
        : next
          ? `一週可以提一個新提案，${whenText(next)} 以後可以再提；可以打開你的提案請他改`
          : '';
    const wait = waitWhy(why);
    // 別人的提案：只評分、不能請他改（也不寫原因）
    $('.p3d-b-say').hidden = busy() || !!wait || (!!b && !own);
    const note = $('.p3d-b-note');
    note.textContent = b
      ? b.note
      : busy() || wait
        ? ''
        : `說說你想怎麼解決，他會在現場蓋出提案、取代原本的東西。只能蓋地球做得到的：真的材料、不能浮在空中、不能有生物。蓋好大家都看得到、可以評分，最後由管理員決定採不採用。${admin ? '' : `一週可以提一個新提案，每個提案可以請他改 ${PROPOSAL_EDITS} 次。`}`;
    note.hidden = !note.textContent;
    const { cost = 0, coins = 0 } = state;
    text.placeholder = b ? '要他改什麼？例如：樹再多種兩棵、椅子換成木頭的' : '想怎麼解決？例如：把傘換成幾棵大樹和長椅';
    $('[data-act=send]').textContent = `${b ? '請他改' : '請他提案'}${cost ? `（${cost} 枚順幣）` : ''}`;
    $('.p3d-b-say small').textContent = admin ? left() : b ? `你有 ${coins} 枚。這個提案還可以請他改 ${b.editsLeft ?? PROPOSAL_EDITS} 次` : `你有 ${coins} 枚。蓋好大家都看得到、可以評分`;
    const doing = j?.status === 'photos' ? '蓋好了，他在看照片檢查…' : j?.version ? '他在修…' : '他在想怎麼解決…要幾分鐘，可以先去逛逛，蓋好會跟你說';
    const said = j ? `「${j.text.length > 16 ? `${j.text.slice(0, 16)}…` : j.text}」` : '';
    const last = !b && j ? `上一次${said}：${j.reply}${admin ? '' : back(j)}` : '';
    $('.p3d-b-state span').textContent = error || (busy() ? `${j?.asked ? `有人請他${j.world === 'earth' ? '提案' : '蓋'}${said}。` : ''}${doing}` : wait || last);
    $('[data-act=stop]').hidden = !admin || !busy();
    $('.p3d-b-state').hidden = !$('.p3d-b-state span').textContent;
    for (const x of el.querySelectorAll<HTMLButtonElement>('button[data-act], button[data-star]')) x.disabled = acting;
    // 管理員：還沒決定的提案（新的在前，最多五個）
    const list = b || !admin ? [] : h.waiting();
    const box = $('.p3d-b-wait');
    box.hidden = !list.length;
    box.replaceChildren();
    if (!list.length) return;
    const t = document.createElement('small');
    t.textContent = `還沒決定的提案（${list.length}）`;
    box.append(t);
    for (const w of [...list].reverse().slice(0, 5)) {
      const row = document.createElement('div');
      const go = document.createElement('button');
      [go.type, go.className, go.textContent] = ['button', 'chip', '去看'];
      go.dataset.go = String(w.id);
      row.append(w.name, go);
      box.append(row);
    }
  }
  /** 問建議的面板：打字問、他在想、剛問到的回答在 .p3d-b-answer（drawAnswer） */
  function drawAsk(iss: number | null): void {
    const { coins = 0, full } = state;
    for (const k of ['.p3d-b-rate', '.p3d-b-acts', '.p3d-b-wait']) $(k).hidden = true;
    const wait = iss === null ? '這附近沒有市政問題' : full ? '這個月的額度用完了，下個月再問' : !admin && coins < ADVICE_COINS ? `問一次要 ${ADVICE_COINS} 枚順幣，你有 ${coins} 枚。每回報一則活動放上雷達，就拿到一枚` : '';
    $('.p3d-b-say').hidden = advising || !!wait;
    const note = $('.p3d-b-note');
    note.textContent = advising || answer ? '' : `打字問他有什麼辦法，他會讀過這則問題、原貼文和後續進度，用文字回答 2～3 個建議。回答大家都看得到、可以評分，被管理員採用的話你會拿到 ${ADOPT_COINS} 枚順幣。`;
    note.hidden = !note.textContent;
    text.placeholder = '想問什麼？例如：傘太貴了，有別的辦法嗎？';
    $('[data-act=send]').textContent = `問他${admin ? '' : `（${ADVICE_COINS} 枚順幣）`}`;
    $('.p3d-b-say small').textContent = admin ? `管理員不用順幣・${left()}` : `你有 ${coins} 枚。沒回答會退回`;
    $('.p3d-b-state span').textContent = error || (advising ? '小幫手在想…（大約半分鐘）' : wait);
    $('[data-act=stop]').hidden = true;
    $('.p3d-b-state').hidden = !$('.p3d-b-state span').textContent;
    for (const x of el.querySelectorAll<HTMLButtonElement>('button[data-act], button[data-mode], button[data-from]')) x.disabled = acting || advising;
  }
  /** 剛問到的回答（這一則的）：建議、蓋得出來的可以「照這個蓋」 */
  function drawAnswer(iss: number | null): void {
    const box = $('.p3d-b-answer');
    const a = iss !== null && answer?.issue === iss ? answer : null;
    box.hidden = !a;
    box.replaceChildren();
    if (!a) return;
    const q = document.createElement('p');
    q.className = 'p3d-b-q';
    q.textContent = `你問：「${a.question}」`;
    box.append(q);
    if (a.items.length) {
      const ol = document.createElement('ol');
      a.items.forEach((it, k) => {
        const li = document.createElement('li');
        const t = document.createElement('b');
        t.textContent = it.title;
        const d = document.createElement('span');
        d.textContent = it.detail;
        li.append(t, d);
        if (it.build) {
          const go = document.createElement('button');
          [go.type, go.className, go.textContent] = ['button', 'chip', '照這個蓋'];
          go.dataset.from = String(k);
          li.append(go);
        }
        ol.append(li);
      });
      box.append(ol);
    }
    const n = document.createElement('small');
    n.textContent = a.items.length ? `${a.note ? `${a.note}。` : ''}大家都看得到，在這則市政問題的卡片評分。` : a.note || '他沒有建議';
    box.append(n);
  }
  /** 沒蓋成的：順幣退回了 */
  const back = (j: NonNullable<WoofBuilderState['job']>): string => (admin || j.version !== null ? '' : '（順幣退回了）');
  function open(build?: WoofBuild, issue?: number, m?: 'ask' | 'build', say?: string): void {
    picked = build ?? null;
    if ((issue ?? null) !== forIssue) answer = null;
    forIssue = issue ?? null;
    if (m) mode = m;
    if (say !== undefined) text.value = say;
    error = '';
    h.release();
    el.hidden = false;
    draw();
    void poll();
  }
  function close(): boolean {
    if (el.hidden) return false;
    el.hidden = true;
    text.blur();
    return true;
  }
  /** 做一件事：期間按鈕不能按，失敗寫在面板上 */
  async function act(f: () => Promise<unknown>): Promise<void> {
    if (acting) return;
    [acting, error] = [true, ''];
    rev++;
    draw();
    try {
      await f();
    } catch (e) {
      error = (e as Error).message;
    }
    acting = false;
    if (!closed) draw();
  }
  const send = (): void => {
    const say = text.value.trim();
    if (civic && mode === 'ask' && !picked) return advise(say);
    if (!say || busy()) return;
    const issue = civic ? issueNow() : null;
    if (civic && issue === null) return;
    if (state.cost && !window.confirm(`花 ${state.cost} 枚順幣${picked ? '請他改' : civic ? '請他提案' : '請他蓋'}？沒蓋成會退回。`)) return;
    void act(async () => {
      const y = h.you();
      const [lat, lng] = h.ll(y.p);
      const deg = (((y.yaw * 180) / Math.PI) % 360 + 360) % 360;
      got(await h.api.ask({ text: say, lat, lng, heading: Math.round(deg), build: picked?.id, photo: h.shoot()[0], ...(issue !== null ? { world: 'earth' as const, issue } : {}) }));
      text.value = '';
      text.blur();
      schedule();
    });
  };
  /** 問建議：等他回答完（大約半分鐘），回答畫在面板上，卡片也會列出來 */
  function advise(say: string): void {
    const issue = issueNow();
    if (!civic || issue === null || advising || say.length < 2) return;
    if (!admin && !window.confirm(`花 ${ADVICE_COINS} 枚順幣問市政小幫手？沒回答會退回。`)) return;
    [advising, error, answer] = [true, '', null];
    draw();
    civic.advise(issue, say).then(
      (a) => {
        answer = a;
        if (!closed && text.value.trim() === say) text.value = '';
        if (!admin) {
          state = { ...state, coins: Math.max(0, (state.coins ?? 0) - ADVICE_COINS) };
          h.coins(state.coins ?? 0);
        }
      },
      (e: Error) => {
        error = e.message;
      },
    ).finally(() => {
      advising = false;
      if (!closed && !el.hidden) draw();
      else if (answer) h.msg(answer.items.length ? '市政小幫手回答了，在那則市政問題的卡片看' : answer.note || '市政小幫手沒有建議', 6000);
    });
  }
  const ACTS: Record<string, () => void> = {
    send,
    stop: () => void act(async () => (got(await h.api.stop()), await h.reload())),
    public: () => {
      const b = picked;
      if (!b || (!b.public && !window.confirm(`公開以後大家都看得到，要公開「${b.name}」嗎？`))) return;
      void act(async () => (await h.api.setPublic(b.id, !b.public), await h.reload()));
    },
    undo: () => {
      const b = picked;
      if (b) void act(async () => (await h.api.undo(b.id), await h.reload()));
    },
    // 市政提案：同一則問題的上一個、下一個
    prev: () => turn(-1),
    next: () => turn(1),
    adopt: () => decide('adopted'),
    reject: () => decide('rejected'),
    remove: () => {
      const b = picked;
      if (!b || !window.confirm(`要拆掉「${b.name}」嗎？${admin ? '' : '順幣不會退回。'}`)) return;
      void act(async () => {
        await h.api.remove(b.id);
        await h.reload();
        close();
        h.msg(`拆掉「${b.name}」了`);
      });
    },
  };
  function turn(d: number): void {
    const b = picked;
    if (!b || !civic) return;
    const sib = civic.siblings(b);
    if (sib.length < 2) return;
    const k = sib.findIndex((x) => x.id === b.id);
    picked = sib[(k + d + sib.length) % sib.length];
    civic.show(picked);
    error = '';
    draw();
  }
  function decide(d: 'adopted' | 'rejected'): void {
    const b = picked;
    if (!b || !civic) return;
    const to = b.decision === d ? null : d;
    if (to && !window.confirm(`${to === 'adopted' ? '採用' : '不採用'}「${b.name}」？${to === 'rejected' ? '不採用的只剩請他提的人和管理員看得到。' : b.asked ? `請他提的人會拿到 ${ADOPT_COINS} 枚順幣（只給一次，取消採用不會收回）。` : ''}`)) return;
    void act(async () => {
      const got = await civic.decide(b.id, to);
      await h.reload();
      if (got) h.msg(`採用了，給請他提的人 ${got} 枚順幣`);
    });
  }
  function rate(n: number): void {
    const b = picked;
    if (!b || !civic || b.mine) return;
    void act(async () => (await civic.rate(b.id, n), await h.reload()));
  }
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.star) rate(Number(b.dataset.star));
    else if (b?.dataset.mode) {
      mode = b.dataset.mode === 'ask' ? 'ask' : 'build';
      error = '';
      draw();
    } else if (b?.dataset.from) {
      // 照這個建議請他蓋：切回請他提案、先填好
      const it = answer?.items[Number(b.dataset.from)];
      if (!it) return;
      mode = 'build';
      text.value = `${it.title}：${it.detail}`;
      error = '';
      draw();
      text.focus();
    } else if (b?.dataset.act) ACTS[b.dataset.act]();
    else if (b?.dataset.go) {
      close();
      h.goTo(Number(b.dataset.go));
    }
    else if (b) close();
  });

  // ---- 他在蓋的時候每幾秒看一次；要看照片就拍給他
  let timer = 0;
  let polling = false;
  let shown = '';
  const schedule = (): void => {
    clearTimeout(timer);
    if (!closed && (busy() || (state.others && !el.hidden))) timer = window.setTimeout(() => void poll(), busy() ? POLL_MS : WAIT_MS);
  };
  async function photos(id: number, version: number | null, build: number): Promise<void> {
    h.focus?.(build);
    const f = h.frame(build);
    if (!h.active() || !f || !h.ready(f.c)) return;
    const free = (a: Pt, b: Pt): boolean => {
      const n = Math.ceil(gap(a, b) / 0.35);
      for (let k = 0; k < n; k++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        if (gap(p, b) < f.far + 0.5) return true;
        if (!h.ok(p)) return false;
      }
      return true;
    };
    const shots = shotsOf({ ...f, heading: f.build.heading }, h.floor, free);
    const pics = h.shoot(shots);
    got(await h.api.photos({ job: id, version, photos: pics.map((data, i) => ({ name: shots[i].name, data })) }));
  }
  async function poll(): Promise<void> {
    if (polling || closed) return;
    // 汪星、地球各有一個小幫手：不在這一邊、面板關著的先不問（回來再問）
    if (!h.active() && el.hidden) return schedule();
    polling = true;
    const was = job();
    const wasBusy = busy();
    try {
      const r0 = rev;
      const s = await h.api.state();
      if (r0 !== rev || acting) {
        polling = false;
        return schedule();
      }
      got(s);
      const j = job();
      const key = j?.version ? `${j.id}.${j.version}` : '';
      if (key && key !== shown && (busy() || wasBusy)) {
        shown = key;
        await h.reload();
        // 市政提案：換成看他在蓋的這一個
        if (j?.build) h.focus?.(j.build);
      }
      if (j?.status === 'photos' && j.build) await photos(j.id, j.version, j.build);
      if (wasBusy && j && was?.id === j.id && !busy()) {
        await h.reload();
        h.msg(`${j.reply}${back(j)}`, 9000);
        lookAt = -Infinity;
      }
    } catch (e) {
      console.warn('woof builder', e);
    }
    polling = false;
    if (closed) return;
    if (!el.hidden && !acting) draw();
    h.redraw();
    schedule();
  }
  void poll();

  return {
    update,
    pick: (r) => (body.visible ? (r.intersectObject(body, true)[0]?.distance ?? null) : null),
    open,
    owns: (b) => admin || !!b.mine || !!civic,
    close,
    send,
    spot: () => (h.active() ? at : null),
    dispose() {
      closed = true;
      clearTimeout(timer);
      for (const t of think.frames) t.dispose();
      el.remove();
    },
  };
}
