/**
 * 播放行程（2026-12-23 使用者同意做）：小車、走路的小人在雷達上沿著路線從第一站走到最後，到站停一下，卡片寫這一站要做什麼、照片、當下幾點。
 * 可以暫停、上一站、下一站、切換哪一天（播完一天接著下一天），下面的進度條可以拖（2026-12-24 使用者說的）。畫面停在看得到這一段路的大小，不追著車跑（手機才不會卡）；雷達飛過去的時候先等。
 * 自己按了才播，電腦設了減少動態效果也照樣動（跟其他自己按的移動一樣）
 */
import { bearingDeg, type LatLng } from './geo';
import { alongLine } from './flow';
import type { LegGo } from './legs';
import { clockText, type StopClock } from './plan-clock';
import { dayColor, type PlanStop, spanText } from './plans';

/** 雷達上會動的那一個：turn 是往哪邊走（方位），parked 是停在站上（畫在圖示旁邊），going 是正在走（腳才動） */
export interface Mover {
  at: LatLng;
  look: LegGo['look'];
  turn: number;
  parked: boolean;
  going: boolean;
}
export interface PlayStop {
  stop: PlanStop;
  day: number;
  /** 那天的第幾站、共幾站 */
  i: number;
  n: number;
}
export interface PlayHooks {
  title: string;
  days: number;
  /** 整個行程、第幾天的備註（沒寫是空字串）：播的時候放在卡片上面、預設收起來（2026-12-23 使用者說的） */
  note: string;
  dayNote: (day: number) => string;
  /** 每一天的站；從 from 那天開始播 */
  stops: PlayStop[];
  from: number;
  go: (a: PlanStop, b: PlanStop) => LegGo;
  clock: (id: string) => StopClock | null;
  /** 編號的小圓點 */
  mark: (s: PlayStop) => string;
  /** 這一站的照片 */
  photos: (s: PlanStop) => string;
  move: (m: Mover | null) => void;
  /** 雷達拉到看得到這些點（已經看得到、不會太小就不動）；加速時飛得也快一點 */
  frame: (pts: LatLng[], speed: number) => void;
  /** 雷達正在飛過去 */
  flying: () => boolean;
  /** 換到這一站（雷達上亮起來、只畫這一天） */
  at: (s: PlayStop) => void;
}
export interface Player {
  toggle: () => void;
  pause: () => void;
  /** 上一站（-1）、下一站（1） */
  skip: (dir: -1 | 1) => void;
  jump: (id: string) => void;
  /** 換下一個速度：1、2、4 倍 */
  faster: () => void;
  /** 換到那一天，從第一站播 */
  day: (d: number) => void;
  stop: () => void;
}

type Step = { kind: 'stop'; s: PlayStop } | { kind: 'leg'; a: PlayStop; b: PlayStop };

/** 停在這一站多久：字多、有照片的久一點 */
export function stopMs(s: Pick<PlanStop, 'name' | 'what' | 'note' | 'photos'>): number {
  const chars = [...`${s.name}${s.what ?? ''}${s.note ?? ''}`].length;
  return Math.min(9000, Math.max(3000, 2400 + chars * 80 + s.photos.length * 1000));
}
/** 這一段走多久：路上越久越慢一點，最多 6.5 秒 */
export const legMs = (min: number | null): number => (min === null ? 4000 : Math.min(6500, 2600 + 700 * Math.log2(1 + min / 5)));
/** 播放速度：按一下換下一個（2026-12-25 使用者說播放新增加速）；結束再播照上次的速度，重新打開網頁回到 1 倍 */
export const SPEEDS = [1, 2, 4];
export const nextSpeed = (now: number): number => SPEEDS[(SPEEDS.indexOf(now) + 1) % SPEEDS.length];
let speed = 1;
/** 每一站、每一段照順序；不同天之間沒有路 */
export function stepsOf(stops: PlayStop[]): Step[] {
  return stops.flatMap((s, i): Step[] => {
    const next = stops[i + 1];
    return next?.day === s.day ? [{ kind: 'stop', s }, { kind: 'leg', a: s, b: next }] : [{ kind: 'stop', s }];
  });
}

/** 進度條（一天一條）：每一步幾毫秒，現在第 i 步播了 t 毫秒 → 0～1 */
export function barAt(ms: number[], i: number, t: number): number {
  const sum = (l: number[]): number => l.reduce((a, b) => a + b, 0);
  return Math.min(1, (sum(ms.slice(0, i)) + Math.min(t, ms[i] ?? 0)) / Math.max(1, sum(ms)));
}
/** 拖到 0～1 的哪裡 → 第幾步、播了幾毫秒 */
export function seekIn(ms: number[], f: number): { i: number; t: number } {
  let left = Math.min(1, Math.max(0, f)) * ms.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ms.length - 1; i++) {
    if (left < ms[i]) return { i, t: left };
    left -= ms[i];
  }
  return { i: ms.length - 1, t: Math.min(left, ms[ms.length - 1]) };
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
/** 走這一段的快慢：起步、到站慢一點，中間一樣快 */
export function glide(u: number): number {
  const r = 0.15;
  const v = 1 / (1 - r);
  return u < r ? (v * u * u) / (2 * r) : u > 1 - r ? 1 - (v * (1 - u) ** 2) / (2 * r) : v * (u - r / 2);
}
/** 路線還在查：最多等這麼久，等不到就走直線 */
const WAIT_MS = 8000;

export function createPlayer(root: HTMLElement, h: PlayHooks): Player {
  const steps = stepsOf(h.stops);
  const dayOf = (s: Step): number => (s.kind === 'stop' ? s.s : s.b).day;
  const firstOf = (d: number): number => steps.findIndex((s) => dayOf(s) === d);
  const days = [...new Set(steps.map(dayOf))];
  let at = Math.max(0, firstOf(h.from));
  let t = 0;
  let waited = 0;
  let playing = true;
  let frame = 0;
  let last = 0;
  /** 這一段：怎麼走、沿路每一點走了多遠 */
  let leg: { go: LegGo; line: { xs: number[]; ys: number[]; cum: number[]; cos: number }; turn: number; ms: number } | null = null;
  let look: LegGo['look'] = 'car';

  root.innerHTML = `<div class="sheet-head"><div class="sheet-title"><strong>${esc(h.title || '播放行程')}</strong><span class="sheet-meta pp-where"></span></div><button type="button" class="chip" data-act="playend">結束播放</button></div>
    <div class="sheet-body pp">
      ${days.length > 1 ? `<div class="pp-days" role="group" aria-label="播哪一天">${days.map((d) => `<button type="button" class="chip small" data-act="playday" data-d="${d}">第 ${d} 天</button>`).join('')}</div>` : ''}
      <details class="pp-notes" hidden><summary>備註</summary><div></div></details>
      <div class="pp-now" tabindex="0" role="group" aria-label="現在這一站"></div>
      <div class="pp-foot"><div class="pp-seek"><span class="pp-ticks" aria-hidden="true"></span><input type="range" min="0" max="1000" step="1" value="0" aria-label="播到哪裡"></div>
      <div class="pp-ctl"><button type="button" class="chip" data-act="playprev">上一站</button><button type="button" class="chip on pp-toggle" data-act="playtoggle"></button><button type="button" class="chip" data-act="playnext">下一站</button><button type="button" class="chip pp-speed" data-act="playspeed"></button><time class="pp-clock"></time></div></div>
      <span class="sr-only" role="status"></span>
    </div>`;
  const $ = <T extends HTMLElement>(q: string): T => root.querySelector<T>(q)!;
  const [where, toggleBtn, clockEl, now, say, seekBox, ticks] = [$('.pp-where'), $('.pp-toggle'), $('.pp-clock'), $('.pp-now'), $('[role="status"]'), $('.pp-seek'), $('.pp-ticks')];
  const bar = $<HTMLInputElement>('.pp-seek input');
  const notes = $<HTMLDetailsElement>('.pp-notes');
  const [prevBtn, nextBtn] = [$<HTMLButtonElement>('[data-act="playprev"]'), $<HTMLButtonElement>('[data-act="playnext"]')];

  const speedBtn = $<HTMLButtonElement>('.pp-speed');
  const frameTo = (pts: LatLng[]): void => h.frame(pts, speed);

  const done = (): boolean => at >= steps.length;
  /** 現在這一步；播完了是最後一站 */
  const cur = (): number => Math.min(at, steps.length - 1);
  const stopAt = (): PlayStop => {
    const s = steps[cur()];
    return s.kind === 'stop' ? s.s : s.b;
  };
  function buttons(): void {
    toggleBtn.textContent = done() ? '再播一次' : playing ? '暫停' : '繼續';
    prevBtn.disabled = !steps.some((s, i) => i < cur() && s.kind === 'stop');
    nextBtn.disabled = !steps.some((s, i) => i > at && s.kind === 'stop');
  }
  function paintSpeed(): void {
    speedBtn.textContent = `${speed}×`;
    speedBtn.classList.toggle('on', speed > 1);
    speedBtn.title = speedBtn.ariaLabel = `播放速度 ${speed} 倍，按一下換 ${nextSpeed(speed)} 倍`;
  }
  function setClock(min: number | null): void {
    const text = min === null ? '' : clockText(min);
    if (clockEl.textContent !== text) clockEl.textContent = text;
  }
  function dur(): number {
    const s = steps[at];
    return !s ? 0 : s.kind === 'stop' ? stopMs(s.s.stop) : (leg?.ms ?? 4000);
  }

  // ---- 進度條：一天一條 ----

  /** 現在這一天是 steps 的第幾步開始、每一步幾毫秒 */
  let span: { from: number; ms: number[] } = { from: 0, ms: [1] };
  /** 正在拖：放開後要不要接著播 */
  let scrub: { resume: boolean } | null = null;
  function measure(): void {
    const d = dayOf(steps[cur()]);
    const from = firstOf(d);
    const ms = steps.filter((s) => dayOf(s) === d).map((s) => (s.kind === 'stop' ? stopMs(s.s.stop) : legMs(h.go(s.a.stop, s.b.stop).min)));
    span = { from, ms };
    ticks.innerHTML = ms.flatMap((_, i) => (steps[from + i].kind === 'stop' ? `<i style="--x:${barAt(ms, i, 0).toFixed(4)}"></i>` : [])).join('');
    seekBox.style.setProperty('--c', dayColor(d));
    for (const b of root.querySelectorAll<HTMLElement>('.pp-days [data-d]')) {
      const on = Number(b.dataset.d) === d;
      if (on && !b.classList.contains('on')) b.parentElement!.scrollLeft = b.offsetLeft - b.parentElement!.offsetLeft - 60;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  function seek(f: number): void {
    if (!scrub) {
      scrub = { resume: playing || done() };
      playing = false;
      buttons();
      // 開始拖：雷達先看得到這一天全部，拖的時候不再飛來飛去
      frameTo(h.stops.filter((x) => x.day === dayOf(steps[cur()])).map((x) => x.stop));
    }
    const to = seekIn(span.ms, f);
    if (span.from + to.i !== at) {
      at = span.from + to.i;
      enter('seek');
    }
    t = to.t;
    draw();
  }
  function endSeek(): void {
    if (!scrub) return;
    const { resume } = scrub;
    scrub = null;
    if (leg) frameTo(leg.go.points);
    go(resume);
  }
  bar.addEventListener('input', () => seek(Number(bar.value) / 1000));
  // 拖回原來的地方不會有 change，放開手也要算
  for (const e of ['change', 'pointerup', 'pointercancel']) bar.addEventListener(e, endSeek);
  // 左右鍵換站，不要一格一格走
  bar.addEventListener('keydown', (e) => {
    const dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    skip(dir);
  });

  /** 上面的備註換成這一天的：展開、收起來照使用者按的；這天和整個行程都沒寫就不顯示 */
  let notesDay = 0;
  function paintNotes(day: number): void {
    if (day === notesDay) return;
    notesDay = day;
    const note = (label: string, text: string): string => (text ? `<div class="ps-about"><small>${label}</small>${esc(text)}</div>` : '');
    const html = note(h.days > 1 ? `第 ${day} 天的備註` : '這天的備註', h.dayNote(day)) + note('整個行程的備註', h.note);
    notes.hidden = !html;
    notes.lastElementChild!.innerHTML = html;
  }
  function loadLeg(a: PlanStop, b: PlanStop): void {
    const go = h.go(a, b);
    look = go.look;
    const cos = Math.cos((a.lat * Math.PI) / 180);
    const xs = go.points.map((p) => p.lng * cos);
    const ys = go.points.map((p) => p.lat);
    const cum = [0];
    for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
    leg = { go, line: { xs, ys, cum, cos }, turn: bearingDeg(a, b), ms: legMs(go.min) };
  }
  /** 停在這一站時旁邊畫什麼：怎麼來的；一天的第一站畫等一下要搭的 */
  function lookAt(i: number): LegGo['look'] {
    const s = steps[i - 1]?.kind === 'leg' ? steps[i - 1] : steps[i + 1];
    return s?.kind === 'leg' ? h.go(s.a.stop, s.b.stop).look : 'walk';
  }
  /** 進到這一步：卡片、雷達換過去；jump 是自己跳過來的，seek 是拖進度條（雷達不飛） */
  function enter(how: 'play' | 'jump' | 'seek' = 'play'): void {
    t = 0;
    waited = 0;
    leg = null;
    const s = steps[at];
    if (!s) {
      // 播完就停在最後一站的內容，不寫「走完了」（2026-12-23 使用者說的）
      playing = false;
      buttons();
      draw();
      return;
    }
    if (s.kind === 'stop') {
      const { stop } = s.s;
      look = lookAt(at);
      h.at(s.s);
      // 一天的開頭：先看得到這一天全部
      if (how === 'jump' || (how === 'play' && s.s.i === 1)) frameTo(h.stops.filter((x) => x.day === s.s.day).map((x) => x.stop));
      const c = h.clock(stop.id);
      const late = c?.late;
      const when = [c?.arrive != null ? `${stop.time && !late ? '' : '約 '}${clockText(c.arrive)} 到` : '', stop.stay ? `停留 ${spanText(stop.stay)}` : ''].filter(Boolean).join('・');
      now.innerHTML = `<p class="pp-name">${h.mark(s.s)}<b>${esc(stop.name)}</b></p>${when ? `<p class="pp-when">${when}</p>` : ''}${stop.what ? `<p>${esc(stop.what)}</p>` : ''}${late ? `<p class="ps-late">${esc(late)}</p>` : ''}${stop.note ? `<p class="pp-note">${esc(stop.note)}</p>` : ''}${stop.photos.length > 0 ? `<div class="ps-photos">${h.photos(stop)}</div>` : ''}`;
      say.textContent = [stop.name, stop.what].filter(Boolean).join('，');
    } else {
      h.at(s.b);
      paintLeg(s);
      if (how !== 'seek') frameTo(leg!.go.points);
      say.textContent = `${leg!.go.label || '前往'}到${s.b.stop.name}`;
    }
    now.scrollTop = 0;
    const p = stopAt();
    paintNotes(p.day);
    where.textContent = `${h.days > 1 ? `第 ${p.day} 天・` : ''}第 ${p.i}／${p.n} 站`;
    bar.setAttribute('aria-valuetext', `${where.textContent} ${p.stop.name}`);
    measure();
    buttons();
    draw();
  }
  function paintLeg(s: Extract<Step, { kind: 'leg' }>): void {
    loadLeg(s.a.stop, s.b.stop);
    now.innerHTML = `<p class="pp-name">${h.mark(s.b)}<b>${esc(leg!.go.label || '前往')}到${esc(s.b.stop.name)}</b></p><p>${esc(leg!.go.text)}</p>`;
  }
  function draw(): void {
    const s = steps[at];
    const k = s ? Math.min(1, t / dur()) : 1;
    const f = s ? barAt(span.ms, at - span.from, t) : 1;
    seekBox.style.setProperty('--p', f.toFixed(4));
    if (!scrub) bar.value = String(Math.round(f * 1000));
    if (s?.kind === 'leg' && leg) {
      const go = glide(k);
      const { xs, ys, cum, cos } = leg.line;
      const p = alongLine(xs, ys, cum, go);
      const ahead = alongLine(xs, ys, cum, Math.min(1, go + 0.01));
      if (Math.hypot(ahead.x - p.x, ahead.y - p.y) > 1e-7) leg.turn = (Math.atan2(ahead.x - p.x, ahead.y - p.y) * 180) / Math.PI;
      h.move({ at: { lat: p.y, lng: p.x / cos }, look, turn: leg.turn, parked: false, going: playing && !leg.go.waiting && !h.flying() });
      const [a, b] = [h.clock(s.a.stop.id)?.leave ?? null, leg.go.min];
      setClock(a !== null && b !== null ? a + b * go : null);
      return;
    }
    const p = stopAt();
    h.move({ at: p.stop, look, turn: 90, parked: true, going: false });
    const c = h.clock(p.stop.id);
    // 停在這一站：從到的時間走到離開的時間；播完了停在最後的時間
    setClock(!c || c.arrive === null ? null : c.leave === null ? c.arrive : c.arrive + (c.leave - c.arrive) * k);
  }
  function tick(time: number): void {
    frame = 0;
    const dt = Math.min(100, Math.max(0, time - last));
    last = time;
    if (!playing) return;
    const s = steps[at];
    if (!h.flying()) {
      if (s.kind === 'leg' && leg?.go.waiting && waited < WAIT_MS) {
        waited += dt;
        paintLeg(s);
        if (!leg.go.waiting) {
          measure();
          frameTo(leg.go.points);
        }
      } else t += dt * speed;
    }
    if (t >= dur()) {
      at++;
      enter();
    } else draw();
    run();
  }
  function run(): void {
    if (!playing || frame) return;
    frame = requestAnimationFrame(tick);
  }
  function go(on: boolean): void {
    playing = on;
    last = performance.now();
    buttons();
    // 暫停：腳也停下來
    draw();
    run();
  }
  /** 換到第 i 步：暫停的照樣暫停；播完了再跳回來的接著播 */
  function to(i: number): void {
    const over = done();
    at = i;
    scrub = null;
    enter('jump');
    go(playing || over);
  }

  function skip(dir: -1 | 1): void {
    if (dir > 0) {
      const i = steps.findIndex((s, k) => k > at && s.kind === 'stop');
      if (i >= 0) to(i);
      return;
    }
    for (let i = cur() - 1; i >= 0; i--) if (steps[i].kind === 'stop') return to(i);
  }

  paintSpeed();
  enter();
  go(true);
  return {
    faster: () => {
      speed = nextSpeed(speed);
      paintSpeed();
    },
    toggle: () => (done() ? to(0) : go(!playing)),
    pause: () => !done() && go(false),
    skip,
    jump: (id) => {
      const i = steps.findIndex((s) => s.kind === 'stop' && s.s.stop.id === id);
      if (i >= 0) to(i);
    },
    day: (d) => {
      const i = firstOf(d);
      if (i >= 0) to(i);
    },
    stop: () => {
      playing = false;
      cancelAnimationFrame(frame);
      frame = 0;
      h.move(null);
    },
  };
}
