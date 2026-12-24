/**
 * 地球 3D 裡雷達上的點（2026-12-24 使用者說的）：店面前面掛一塊招牌（類型圖示、名稱、營業中／休息中），遠一點只剩圖示，
 * 被房子擋住就不畫；點了打開卡片。小地圖、大地圖也標（park3d.ts 用 marks()）。要標哪些、掛在哪裡在 radar-spots.ts
 */
import * as THREE from 'three';
import { getModule } from './modules';
import { clip, curbOf, pickSession, signAt, spotIcon, spotState, type Curb, type RadarSpot, type SpotRoad, type SpotState } from './radar-spots';
import { ALL_STORE_TYPES, glyphSvg, NOTICE_TYPES, subLabel } from './topic-icons';
import type { EventOut } from './types';
import type { Pt } from './woof-land';

/** 多遠以內畫圖示、寫名字（公尺），名字最多同時幾塊 */
const PIN_M = 240;
const TAG_M = 48;
const TAG_MAX = 7;
/** 招牌底離地、高（公尺） */
const SIGN_Y = 3.1;
const SIGN_H = 1.2;
const INK = '#15171c';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface SpotMark {
  spot: RadarSpot;
  at: Pt;
  color: string;
  icon: HTMLCanvasElement;
  pale: boolean;
}
/** 3D 街道那邊要問的 */
export interface SpotLand {
  roads: readonly SpotRoad[];
  /** p 附近 m 公尺的房子讀好了嗎 */
  ready(p: Pt, m: number): boolean;
  inBuilding(p: Pt): boolean;
  sees(a: [number, number, number], b: [number, number, number]): boolean;
  floor(p: Pt): number;
  /** 國館裡、沒有馬路的地方：站得住的位置（在房子裡的往外移） */
  free(p: Pt): Pt;
}
export interface Spots3D {
  group: THREE.Group;
  set(list: RadarSpot[]): void;
  /** 每一格：招牌的位置、大小、擋住了沒。回傳要不要重畫 */
  update(now: number, camera: THREE.PerspectiveCamera, size: readonly [number, number]): boolean;
  pick(ray: THREE.Raycaster): { distance: number; open: () => void } | null;
  marks(): SpotMark[];
  /** 從地圖過去：站哪裡、車子開到哪裡、看向哪裡 */
  way(s: RadarSpot): { go: Pt; stand: Pt; face: Pt };
  open(key: string): boolean;
  close(): void;
  dispose(): void;
}

interface Pin {
  spot: RadarSpot;
  state: SpotState;
  glyph: string;
  color: string;
  curb: Curb | null | undefined;
  /** 掛在哪裡；null 是那裡的房子還沒讀到 */
  at: Pt | null;
  y: number;
  /** 同一個地方的第幾塊（往上疊） */
  row: number;
  pin: THREE.Sprite;
  tag: THREE.Sprite | null;
  /** 招牌寬是高的幾倍 */
  ratio: number;
  seen: boolean;
  /** 上次算擋不擋得到的時候鏡頭在哪裡 */
  from: Pt | null;
}

export function createSpots3d(o: { root: HTMLElement; land: SpotLand; onOpen?: () => void; onChange?: () => void }): Spots3D {
  const group = new THREE.Group();
  group.name = 'radar-spots';
  let pins: Pin[] = [];

  // ---- 圖示：白邊的圓、類型的顏色、白色的小圖示（跟雷達、市政問題一樣），同一種的共用一張
  const icons = new Map<string, { cv: HTMLCanvasElement; tex: THREE.CanvasTexture; full: THREE.SpriteMaterial; pale: THREE.SpriteMaterial; done: boolean }>();
  function icon(glyph: string | null, color: string): string {
    const key = `${glyph}|${color}`;
    if (icons.has(key)) return key;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = (opacity: number): THREE.SpriteMaterial => new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity });
    const it = { cv, tex, full: mat(1), pale: mat(0.55), done: !glyph };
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
      tex.needsUpdate = true;
    };
    draw();
    if (glyph) {
      const img = new Image();
      img.onload = () => {
        draw(img);
        it.done = true;
        // 圖示畫好了：已經做好的招牌重做一次
        for (const p of pins) if (p.glyph === key) dropTag(p);
        o.onChange?.();
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 20 20" width="128" height="128">${glyphSvg(glyph, '#ffffff')}</svg>`)}`;
    }
    icons.set(key, it);
    return key;
  }

  // ---- 招牌：走近了才做那一塊的圖，走遠了丟掉
  function dropTag(p: Pin): void {
    if (!p.tag) return;
    group.remove(p.tag);
    p.tag.material.map?.dispose();
    p.tag.material.dispose();
    p.tag = null;
  }
  function makeTag(p: Pin): THREE.Sprite {
    const H = 112;
    const cv = document.createElement('canvas');
    const g = cv.getContext('2d')!;
    const name = clip(p.spot.ev.title, 12);
    const small = p.state.short;
    const [big, sub] = ['700 40px system-ui, sans-serif', '600 26px system-ui, sans-serif'];
    g.font = big;
    let w = g.measureText(name).width;
    g.font = sub;
    w = Math.max(w, g.measureText(small).width);
    const W = Math.ceil(104 + w + 30);
    [cv.width, cv.height] = [W, H];
    g.beginPath();
    g.roundRect(4, 4, W - 8, H - 8, 26);
    g.fillStyle = p.state.pale ? '#efeadf' : '#fffdf6';
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = p.state.pale ? '#8d887d' : INK;
    g.stroke();
    g.globalAlpha = p.state.pale ? 0.6 : 1;
    g.drawImage(icons.get(p.glyph)!.cv, 14, 14, 84, 84);
    g.globalAlpha = 1;
    g.textBaseline = 'middle';
    g.font = big;
    g.fillStyle = p.state.pale ? '#6c675d' : INK;
    g.fillText(name, 106, small ? 42 : 57);
    if (small) {
      g.font = sub;
      g.fillStyle = p.state.pale ? '#7c766b' : '#1f7a43';
      g.fillText(small, 106, 82);
    }
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
    s.renderOrder = 4;
    s.visible = false;
    p.ratio = W / H;
    group.add(s);
    return s;
  }

  // ---- 卡片（跟市政問題的一樣的樣子）
  const card = document.createElement('div');
  card.className = 'p3d-civic p3d-spot';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  o.root.append(card);
  const close = (): void => {
    card.hidden = true;
  };
  card.addEventListener('click', (e) => (e.target as HTMLElement).closest('[data-close]') && close());
  card.addEventListener('pointerdown', (e) => e.stopPropagation());
  card.addEventListener('keydown', (e) => e.stopPropagation());
  const dateFmt = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' });
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  function typeText(ev: EventOut): string {
    const x = ev.extra ?? {};
    if (ev.kind === 'store') {
      const sub = subLabel(str(x.sub));
      const type = ALL_STORE_TYPES.find((t) => t.key === x.type)?.label ?? '其他';
      return sub && sub !== '其他' ? `${type}｜${sub}` : type;
    }
    if (ev.kind === 'activity') return str(x.topic) || '活動';
    if (ev.kind === 'notice') return NOTICE_TYPES.find((t) => t.key === (x.role ?? 'lost'))?.label ?? '協尋';
    return { giveaway: '發放', job: '工作', session: '臨打', food: '美食' }[ev.kind as string] ?? '活動';
  }
  function openCard(p: Pin): void {
    const { ev, radars } = p.spot;
    const st = spotState(p.spot, Date.now() / 1000);
    const hours = ev.kind === 'store' ? str(ev.extra?.hours) : '';
    const link = (url: string, text: string): string => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
    const links: string[] = [];
    const post = ev.post.permalink;
    if (post && /^https:\/\//.test(post)) links.push(link(post, ev.post.username ? `@${ev.post.username} ${dateFmt.format(new Date(ev.post.postedAt * 1000))}` : '原貼文'));
    if (ev.kind === 'store') links.push(link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ev.title} ${ev.placeText}`)}`, '在 Google 地圖查看'));
    card.setAttribute('aria-label', ev.title);
    card.innerHTML = `<div class="p3d-b-head"><b>${esc(ev.title)}</b><button type="button" class="chip" data-close aria-label="關閉">✕</button></div>
      <div class="p3d-c-meta">${esc(`${radars.map((m) => getModule(m).name).join('、')}・${typeText(ev)}`)}</div>
      <div class="p3d-s-line${st.pale ? ' pale' : ''}">${esc(st.line)}</div>
      <div><b>地點</b>　${esc(ev.placeText)}</div>
      ${hours ? `<div class="p3d-c-note">${ev.kind === 'store' && radars[0] === 'sights' ? '開放時間' : '營業時間'}：${esc(hours)}</div>` : ''}
      ${links.length ? `<div class="p3d-c-meta">${links.join('　')}</div>` : ''}`;
    card.hidden = false;
    o.onOpen?.();
  }

  const curb = (p: Pin): Curb | null => (p.curb === undefined ? (p.curb = curbOf(p.spot.home, o.land.roads)) : p.curb);
  let settledAt = -Infinity;
  let stateAt = -Infinity;
  let lastKey = '';
  const v = new THREE.Vector3();
  /** 附近的房子讀好了：招牌掛到店面前面；掛在別塊旁邊的往上疊 */
  function settle(eye: Pt): boolean {
    let any = false;
    for (const p of pins) {
      if (p.at || Math.hypot(p.spot.home[0] - eye[0], p.spot.home[1] - eye[1]) > PIN_M + 60 || !o.land.ready(p.spot.home, 30)) continue;
      const c = curb(p);
      p.at = c ? signAt(p.spot.home, c, o.land.inBuilding) : o.land.free(p.spot.home);
      p.y = o.land.floor(p.at);
      const rows = new Set(pins.filter((x) => x !== p && x.at && Math.hypot(x.at[0] - p.at![0], x.at[1] - p.at![1]) < 2.6).map((x) => x.row));
      while (rows.has(p.row)) p.row++;
      any = true;
    }
    return any;
  }
  /** 時間過了：營業中變休息中、活動結束的拿掉 */
  function refreshStates(now: number): boolean {
    let any = false;
    pins = pins.filter((p) => {
      if (!pickSession(p.spot, now)) {
        dropTag(p);
        group.remove(p.pin);
        return !(any = true);
      }
      const st = spotState(p.spot, now);
      if (st.short === p.state.short && st.pale === p.state.pale) return true;
      p.state = st;
      p.pin.material = icons.get(p.glyph)![st.pale ? 'pale' : 'full'];
      dropTag(p);
      return (any = true);
    });
    return any;
  }

  return {
    group,
    set(list) {
      for (const p of pins) {
        dropTag(p);
        group.remove(p.pin);
      }
      const now = Date.now() / 1000;
      pins = list.map((spot) => {
        const { glyph, color } = spotIcon(spot.ev);
        const key = icon(glyph, color);
        const state = spotState(spot, now);
        const pin = new THREE.Sprite(icons.get(key)![state.pale ? 'pale' : 'full']);
        pin.renderOrder = 3;
        pin.visible = false;
        group.add(pin);
        return { spot, state, glyph: key, color, curb: undefined, at: null, y: 0, row: 0, pin, tag: null, ratio: 3, seen: false, from: null };
      });
      stateAt = now;
      settledAt = -Infinity;
      lastKey = '';
    },
    update(now, camera, [w, h]) {
      if (!pins.length || !group.visible) return false;
      let changed = false;
      const eye: Pt = [camera.position.x, -camera.position.z];
      if (now - settledAt > 400) {
        settledAt = now;
        const t = Date.now() / 1000;
        if (t - stateAt > 30) {
          stateAt = t;
          if (refreshStates(t)) [changed, lastKey] = [true, ''];
        }
        if (settle(eye)) lastKey = '';
      }
      const q = camera.quaternion;
      const key = [camera.position.x, camera.position.y, camera.position.z].map((x) => x.toFixed(1)).join() + [q.x, q.y, q.z, q.w].map((x) => x.toFixed(2)).join() + `${w},${h}`;
      // 一格最多算幾個擋不擋得到（車子開快的時候一直在動）；還有沒算到的下一格接著算
      let looks = 10;
      if (key === lastKey) return changed;
      lastKey = key;
      const near: Array<{ p: Pin; d: number }> = [];
      for (const p of pins) {
        const d = p.at ? Math.hypot(p.at[0] - eye[0], p.at[1] - eye[1]) : Infinity;
        if (d > PIN_M) {
          if (p.pin.visible || p.tag?.visible) changed = true;
          p.pin.visible = p.seen = false;
          p.from = p.at ? eye : null;
          if (d > PIN_M + 60) dropTag(p);
          else if (p.tag) p.tag.visible = false;
          continue;
        }
        if (!p.from || Math.hypot(p.from[0] - eye[0], p.from[1] - eye[1]) > Math.min(3, 0.4 + d * 0.02)) {
          if (looks-- > 0) {
            p.from = eye;
            p.seen = o.land.sees([eye[0], eye[1], camera.position.y], [p.at![0], p.at![1], p.y + SIGN_Y + SIGN_H / 2]);
          } else lastKey = '';
        }
        near.push({ p, d });
      }
      // 名字：近的先寫，會疊到的只留圖示（已經寫著的優先，走路時才不會一直換）
      camera.updateMatrixWorld();
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      const boxes: Array<[number, number, number, number]> = [];
      const tags = new Set<Pin>();
      near.sort((a, b) => a.d - (a.p.tag?.visible ? 3 : 0) - (b.d - (b.p.tag?.visible ? 3 : 0)));
      for (const { p, d } of near) {
        if (!p.seen || d > TAG_M || tags.size >= TAG_MAX) continue;
        const k = Math.max(1, d / 11);
        v.set(p.at![0], p.y + SIGN_Y + (p.row * 1.12 + 0.5) * SIGN_H * k, -p.at![1]).project(camera);
        if (v.z > 1 || Math.abs(v.x) > 1.4 || Math.abs(v.y) > 1.4) continue;
        p.tag ??= makeTag(p);
        const px = (SIGN_H * k * h) / (2 * tan * Math.max(1, d));
        const [x, y] = [(v.x * w) / 2, (v.y * h) / 2];
        const b: [number, number, number, number] = [x - (px * p.ratio) / 2, y - px / 2, x + (px * p.ratio) / 2, y + px / 2];
        if (boxes.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1])) continue;
        boxes.push(b);
        tags.add(p);
      }
      for (const { p, d } of near) {
        const tag = tags.has(p);
        const k = tag ? Math.max(1, d / 11) : 1;
        const s = tag ? SIGN_H * k : Math.min(8, Math.max(1.1, d * 0.043));
        const y = p.y + SIGN_Y + (p.row * 1.12 + 0.5) * s;
        const showPin = p.seen && !tag;
        if (p.pin.visible !== showPin || (p.tag?.visible ?? false) !== tag) changed = true;
        p.pin.visible = showPin;
        p.pin.scale.set(s, s, 1);
        p.pin.position.set(p.at![0], y, -p.at![1]);
        if (!p.tag) continue;
        p.tag.visible = tag;
        p.tag.scale.set(s * p.ratio, s, 1);
        p.tag.position.copy(p.pin.position);
      }
      return changed;
    },
    pick(ray) {
      let best: { distance: number; open: () => void } | null = null;
      for (const p of pins) {
        const hit = ray.intersectObjects([...(p.pin.visible ? [p.pin] : []), ...(p.tag?.visible ? [p.tag] : [])], false)[0];
        if (hit && (!best || hit.distance < best.distance)) best = { distance: hit.distance, open: () => openCard(p) };
      }
      return best;
    },
    marks: () => pins.map((p) => ({ spot: p.spot, at: p.spot.home, color: p.color, icon: icons.get(p.glyph)!.cv, pale: p.state.pale })),
    way(s) {
      const p = pins.find((x) => x.spot === s);
      const c = p ? curb(p) : null;
      if (!c) return { go: s.home, stand: s.home, face: s.home };
      // 站在馬路對面看得到招牌；車子停在店這一側的路邊
      const at = (m: number): Pt => [c.q[0] + c.u[0] * m, c.q[1] + c.u[1] * m];
      return { go: at(c.hw + 0.5), stand: at(-(c.hw + 0.9)), face: p?.at ?? at(c.hw + 1) };
    },
    open(key) {
      const p = pins.find((x) => x.spot.key === key);
      if (p) openCard(p);
      return !!p;
    },
    close,
    dispose() {
      card.remove();
      for (const p of pins) dropTag(p);
      for (const i of icons.values()) {
        i.tex.dispose();
        i.full.dispose();
        i.pale.dispose();
      }
    },
  };
}
