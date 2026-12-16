/**
 * 3D 汪星的建造小幫手（2026-12-16 使用者說在 3D 裡請他蓋）：一顆戴工地帽的橘色小圓球，只有管理者看得到。
 * 在國館外面跟著你（不進國館）；點他打開面板說要蓋什麼、蓋在哪裡，伺服器請 Claude 蓋成草稿（worker/src/woofBuilder.ts），
 * 蓋好在這裡拍幾張照片給他看、他自己修，最後回一句。點作品可以公開、收回、請他改、還原、拆掉
 */
import * as THREE from 'three';
import { askWoofBuilder, fetchWoofBuilder, removeWoofBuild, sendWoofPhotos, setWoofBuildPublic, stopWoofBuilder, undoWoofBuild, type WoofBuilderState } from './api';
import type { WoofBuild } from './woof-build';
import type { BuildFrame } from './woof-build3d';
import type { Pt } from './woof-land';

/** 拍一張：鏡頭在哪、看哪裡（[東, 北, 高]）、幾點的天色（沒寫是現在） */
export interface Shot {
  from: [number, number, number];
  to: [number, number, number];
  hour?: number;
}
export interface BuilderHost {
  root: HTMLElement;
  scene: THREE.Scene;
  token: string;
  /** 你在汪星走著（沒在搭火箭、街道載入好了） */
  active(): boolean;
  you(): { p: Pt; yaw: number };
  inHall(p: Pt): boolean;
  /** 他站得住：國館外面、不是房子、水、作品的牆 */
  ok(p: Pt): boolean;
  floor(p: Pt): number;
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
  /** 每一格：走路、轉頭；有變回傳 true */
  update(now: number, dt: number): boolean;
  /** 點到他的話多遠 */
  pick(r: THREE.Raycaster): number | null;
  open(build?: WoofBuild): void;
  /** 面板開著的話關掉，回傳有沒有關 */
  close(): boolean;
  send(): void;
  /** 地圖上畫他在哪 */
  spot(): Pt | null;
  dispose(): void;
}

/** 離你多遠就跟過來、跟到多近、太遠就直接出現在旁邊（公尺） */
const FOLLOW_M = 14;
const BESIDE_M = 4.8;
const POP_M = 45;
const HOP_M = 1.1;
const POLL_MS = 4000;
const EYES = 1.6;

/** 他的樣子：往北（−z）看，約 0.9 公尺高 */
function makeBody(): { root: THREE.Group; hammer: THREE.Group } {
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
  for (const s of [-1, 1]) {
    add(ball, lam('#cf7b4b'), [s * 0.14, 0.055, -0.07], [0.1, 0.06, 0.14]);
    // 眼睛、眼睛裡的亮點、臉頰
    add(ball, dark, [s * 0.105, 0.5, -0.275], [0.036, 0.052, 0.024]);
    add(ball, new THREE.MeshBasicMaterial({ color: '#ffffff' }), [s * 0.105 + 0.012, 0.52, -0.297], [0.012, 0.014, 0.008]).castShadow = false;
    add(ball, lam('#f59a94'), [s * 0.185, 0.43, -0.24], [0.04, 0.024, 0.02]);
  }
  // 微笑
  add(new THREE.TorusGeometry(0.034, 0.0085, 6, 14, Math.PI), dark, [0, 0.468, -0.308]).rotation.set(-0.12, 0, Math.PI);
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
  return { root, hammer };
}

/** 拍作品的五個角度（白天四張、晚上一張）；free 是鏡頭到作品中間有沒有被房子、樹幹擋住 */
export function shotsOf(f: Pick<BuildFrame, 'c' | 'base' | 'far' | 'hi'> & { heading: number }, ground: (p: Pt) => number, free: (a: Pt, b: Pt) => boolean): Array<Shot & { name: string }> {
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
  return [
    view('by day, from the front and a little to its right', 25, 6, 10),
    view('by day, from high up in front on its left', -40, 42, 10),
    view('by day, from behind', 200, 14, 10),
    view('by day, what a person sees close up, coming from the front', 8, 0, 10, 0.5),
    view('at night, from the front on its left', -15, 4, 21, 0.75),
  ];
}

export function createBuilder(h: BuilderHost): Builder {
  const { root: body, hammer } = makeBody();
  body.visible = false;
  h.scene.add(body);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at: Pt | null = null;
  let yaw = 0;
  let walk: { from: Pt; to: Pt; len: number; s: number } | null = null;
  let grow = 1;
  let lookAt = -Infinity;
  let state: WoofBuilderState | null = null;
  let closed = false;
  const job = () => state?.job ?? null;
  const busy = (): boolean => job()?.status === 'think' || job()?.status === 'photos';

  const gap = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const turned = (p: Pt, a: number, d: number): Pt => [p[0] + Math.sin(a) * d, p[1] + Math.cos(a) * d];
  /** 他該站哪：你旁邊看得到的地方；蓋東西的時候在作品旁邊；你在國館裡就在外面等 */
  function goal(): Pt | null {
    const y = h.you();
    const site = busy() && job()?.build ? h.frame(job()!.build!) : null;
    if (site && gap(site.c, y.p) < 120) {
      const a = Math.atan2(y.p[0] - site.c[0], y.p[1] - site.c[1]);
      for (const t of [0.5, -0.5, 1, -1, 1.8, -1.8, 3]) {
        const q = turned(site.c, a + t, site.far + 1.2);
        if (h.ok(q)) return at && gap(at, q) < 1.5 ? at : q;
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
    if (now - lookAt > 400) {
      lookAt = now;
      const to = goal();
      if (to && (!at || gap(at, to) > 0.05) && (!walk || gap(walk.to, to) > 1)) {
        if (!at || gap(at, to) > POP_M) {
          [at, walk, grow] = [to, null, 0];
          const y = h.you().p;
          yaw = Math.atan2(y[0] - to[0], y[1] - to[1]);
        } else walk = { from: at, to, len: gap(at, to), s: 0 };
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
    // 一跳一跳過來，遠的跳快一點
    if (walk) {
      walk.s = Math.min(walk.len, walk.s + dt * Math.max(3.6, (walk.len - walk.s) * 1.3));
      const k = walk.len ? walk.s / walk.len : 1;
      at = [walk.from[0] + (walk.to[0] - walk.from[0]) * k, walk.from[1] + (walk.to[1] - walk.from[1]) * k];
      up = Math.abs(Math.sin((Math.PI * walk.s) / HOP_M)) * 0.24;
      if (walk.s >= walk.len) {
        [walk, up] = [null, 0];
        h.redrawMaps();
      }
      moving = true;
    }
    const site = busy() && job()?.build ? h.frame(job()!.build!) : null;
    const y = h.you().p;
    const face = walk ? walk.to : (site?.c ?? y);
    if (gap(face, at) > 0.3) {
      const d = ((((Math.atan2(face[0] - at[0], face[1] - at[1]) - yaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(d) > 0.02) {
        yaw += d * Math.min(1, dt * 9);
        moving = true;
      }
    }
    // 在蓋：拿著槌子敲
    const works = busy() && !walk;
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
    <div class="p3d-b-note"></div>
    <div class="p3d-row p3d-b-acts"><button type="button" class="chip" data-act="public"></button><button type="button" class="chip" data-act="undo">還原上一版</button><button type="button" class="chip" data-act="remove">拆掉</button></div>
    <div class="p3d-b-say"><textarea rows="3" maxlength="500"></textarea><div class="p3d-row"><button type="button" class="chip primary" data-act="send"></button><small></small></div></div>
    <div class="p3d-b-state" role="status"><span></span><button type="button" class="chip" data-act="stop">叫他停</button></div>`;
  h.root.appendChild(el);
  const $ = <T extends HTMLElement>(s: string): T => el.querySelector<T>(s)!;
  const text = $<HTMLTextAreaElement>('textarea');
  let picked: WoofBuild | null = null;
  let acting = false;
  /** 按過幾次按鈕：問狀態的回答比按鈕還早送出的就不用（舊的） */
  let rev = 0;
  let error = '';
  function draw(): void {
    if (picked) picked = h.frame(picked.id)?.build ?? null;
    const b = picked;
    const j = job();
    $('.p3d-b-head b').textContent = b ? `${b.name}${b.public ? '' : '（草稿，只有你看得到）'}` : '建造小幫手';
    const note = $('.p3d-b-note');
    note.textContent = b ? b.note : '';
    note.hidden = !note.textContent;
    $('.p3d-b-acts').hidden = !b;
    if (b) {
      $('[data-act=public]').textContent = b.public ? '收回' : '公開';
      $('[data-act=undo]').hidden = b.version < 2 || b.public;
    }
    const why = b && (b.public ? '公開的要先收回，他才能改' : b.mine ? '' : '這個不是他蓋的，他不會改');
    const full = !!state && state.spent + 0.64 > state.cap;
    $('.p3d-b-say').hidden = busy() || !!why || full;
    text.placeholder = b ? '要他改什麼？例如：屋頂換成紅色、旁邊多種幾棵樹' : '想蓋什麼、蓋在哪裡？例如：在我前面蓋一座小木橋，旁邊種花';
    $('[data-act=send]').textContent = b ? '請他改' : '請他蓋';
    $('.p3d-b-say small').textContent = state ? `這個月用了 US$${state.spent.toFixed(2)}，最多 US$${state.cap}` : '';
    const doing = j?.status === 'photos' ? '蓋好了，他在看照片檢查…' : j?.version ? '他在修…' : '他在想怎麼蓋…要幾分鐘，可以先去逛逛，蓋好會跟你說';
    const last = !b && j ? `上一次「${j.text.length > 16 ? `${j.text.slice(0, 16)}…` : j.text}」：${j.reply}（US$${j.usd.toFixed(2)}）` : '';
    $('.p3d-b-state span').textContent = error || (busy() ? doing : why || (full ? `這個月的 US$${state!.cap} 用完了，下個月再蓋` : last));
    $('[data-act=stop]').hidden = !busy();
    $('.p3d-b-state').hidden = !$('.p3d-b-state span').textContent;
    for (const x of el.querySelectorAll<HTMLButtonElement>('button[data-act]')) x.disabled = acting;
  }
  function open(build?: WoofBuild): void {
    picked = build ?? null;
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
    if (!say || busy()) return;
    void act(async () => {
      const y = h.you();
      const [lat, lng] = h.ll(y.p);
      const deg = (((y.yaw * 180) / Math.PI) % 360 + 360) % 360;
      state = await askWoofBuilder(h.token, { text: say, lat, lng, heading: Math.round(deg), build: picked?.id, photo: h.shoot()[0] });
      text.value = '';
      text.blur();
      schedule();
    });
  };
  const ACTS: Record<string, () => void> = {
    send,
    stop: () => void act(async () => ((state = await stopWoofBuilder(h.token)), await h.reload())),
    public: () => {
      const b = picked;
      if (!b || (!b.public && !window.confirm(`公開以後大家都看得到，要公開「${b.name}」嗎？`))) return;
      void act(async () => (await setWoofBuildPublic(h.token, b.id, !b.public), await h.reload()));
    },
    undo: () => {
      const b = picked;
      if (b) void act(async () => ((await undoWoofBuild(h.token, b.id)) ? await h.reload() : h.msg('沒有上一版')));
    },
    remove: () => {
      const b = picked;
      if (!b || !window.confirm(`要拆掉「${b.name}」嗎？`)) return;
      void act(async () => {
        await removeWoofBuild(h.token, b.id);
        await h.reload();
        close();
        h.msg(`拆掉「${b.name}」了`);
      });
    },
  };
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.act) ACTS[b.dataset.act]();
    else if (b) close();
  });

  // ---- 他在蓋的時候每幾秒看一次；要看照片就拍給他
  let timer = 0;
  let polling = false;
  let shown = '';
  const schedule = (): void => {
    clearTimeout(timer);
    if (!closed && busy()) timer = window.setTimeout(() => void poll(), POLL_MS);
  };
  async function photos(id: number, version: number | null, build: number): Promise<void> {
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
    state = await sendWoofPhotos(h.token, { job: id, version, photos: pics.map((data, i) => ({ name: shots[i].name, data })) });
  }
  async function poll(): Promise<void> {
    if (polling || closed) return;
    polling = true;
    const was = job();
    const wasBusy = busy();
    try {
      const r0 = rev;
      const got = await fetchWoofBuilder(h.token);
      if (r0 !== rev || acting) {
        polling = false;
        return schedule();
      }
      state = got;
      const j = job();
      const key = j?.version ? `${j.id}.${j.version}` : '';
      if (key && key !== shown && (busy() || wasBusy)) {
        shown = key;
        await h.reload();
      }
      if (j?.status === 'photos' && j.build) await photos(j.id, j.version, j.build);
      if (wasBusy && j && was?.id === j.id && !busy()) {
        await h.reload();
        h.msg(j.reply, 9000);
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
    close,
    send,
    spot: () => (h.active() ? at : null),
    dispose() {
      closed = true;
      clearTimeout(timer);
      el.remove();
    },
  };
}
