/**
 * 景點雷達自己排規劃的畫面（2026-12-23 使用者照我提的步驟確認、可以決定要不要公開）：
 * 編輯：名稱、幾天、出發日期 → 一站一站加（打名字、在雷達上點、點雷達上已經有的景點、貼地址）→ 每一站寫幾點到、做什麼、備註 → 排順序 → 預覽、儲存。
 * 兩站之間寫搭車、走路多久，可以手動選哪一種，雷達上沿著路畫（legs.ts，2026-12-23 使用者說的）；每一站最多 3 張照片。
 * 「播放行程」照順序走一遍（plan-play.ts）；寫了幾點到、停留多久的往下推下一站幾點到，趕不上的標出來（plan-clock.ts）。
 * 「問 AI」用一句話改、檢查行程，還沒有任何一站時從零排草稿（plan-ask.ts，2026-12-28）。
 * 貼上整份行程的文字（plan-paste.ts）、設定住宿（每天從飯店出發、回飯店）、待辦清單（看的時候也可以打勾）：2026-12-24 使用者說都做。
 * 伴手禮清單（買什麼、去哪買、備註，買了打勾；去哪買可以貼 Google 地圖連結）、貼 Threads 貼文 AI 抓重點：2026-12-29 使用者說的。
 * 檢視：每天一段，出發後先打開今天的；每一站寫的備註、照片。
 * 雷達上畫編號和虛線（每天一個顏色，main.ts 的 render 拿 radarView() 畫）。還沒存的一直留在這個瀏覽器（plans.ts 的草稿）。
 * 景點雷達按了才載入
 */
import { deletePlan, fetchLegs, fetchMapLink, fetchPlan, planPhotoUrl, readGiftPost, savePlan, tickPlanGift, tickPlanTodo, uploadPlanPhoto } from './api';
import { loadLocal } from './find';
import { haversineKm, type LatLng } from './geo';
import { createLegs, legBy, legGo, legInfo, legLines, legText, type PlanLine } from './legs';
import { findMapLink, isShortLink, type MapSpot, readMapUrl } from './map-link';
import { type PickedPlace, wirePlaceSearch } from './place-search';
import type { LegBy } from './road-leg';
import { clockText, dayClock, type StopClock } from './plan-clock';
import { type AiDraft, createAsk } from './plan-ask';
import type { AskTurn } from './plan-edits';
import { createPaste } from './plan-paste';
import { planToText } from './plan-text';
import { createPlayer, type Mover, type Player } from './plan-play';
import {
  addStop,
  creditAttrs,
  dateOfDay,
  dayColor,
  draftWorth,
  dueText,
  emptyPlan,
  GIFT_MAX,
  GIFT_NOTE_MAX,
  GIFT_PLACE_MAX,
  GIFTS_MAX,
  giftWithPost,
  type Hotel,
  hotelsIn,
  mergeDayNotes,
  moveStop,
  newStopId,
  PLAN_DAY_STOPS,
  PLAN_DAYS_MAX,
  PLAN_NOTE_MAX,
  type Plan,
  type PlanBody,
  type PlanDraft,
  type PlanGift,
  type PlanStop,
  type PlanTodo,
  placeMapUrl,
  planFile,
  readDraft,
  setDays,
  setHotel,
  spanText,
  splitLinks,
  STAY_MINS,
  STOP_PHOTOS_MAX,
  sorted,
  dayMark,
  dayTapped,
  DAY_NOTE_MAX,
  stopMapUrl,
  stopsOfDay,
  threadsLink,
  todayOf,
  toDay,
  TODO_MAX,
  TODOS_MAX,
  typeOfKind,
  writeDraft,
} from './plans';

export interface PlanSheetHooks {
  sheet: HTMLElement;
  banner: (text: string, ms: number) => void;
  /** 雷達、清單重畫 */
  changed: () => void;
  /** 畫面中間 */
  center: () => LatLng;
  /** 雷達拉到這幾點剛好看得到 */
  fit: (pts: LatLng[]) => void;
  /** 播放行程：雷達拉到看得到這些點，已經看得到、不會太小就不動 */
  frame: (pts: LatLng[], speed: number) => void;
  /** 雷達正在飛過去 */
  flying: () => boolean;
  /** 播放行程：小車、小人畫在哪裡 */
  mover: (m: Mover | null) => void;
  /** 雷達移到這一點 */
  goTo: (p: LatLng) => void;
  types: () => Array<{ key: string; label: string }>;
  /** 雷達上符合的景點 */
  sights: (q: string, max: number) => PickedPlace[];
  /** 在雷達上點、拖一個位置；取消是 null */
  pickSpot: (o: { at: LatLng; label: string; type: string; done: (at: LatLng | null) => void }) => void;
  cancelPick: () => void;
  km: (km: number) => string;
  /** 存了、刪了：重抓雷達上的、我的規劃 */
  saved: () => Promise<void>;
  /** 打開、關掉：網址跟著換（id 是 null 就清掉） */
  url: (id: string | null) => void;
  admin: () => string | undefined;
  share: (title: string, id: string) => void;
  /** 這台有幾枚順幣；用掉一枚（問 AI） */
  coins: () => number;
  spentCoin: () => void;
  /** 照片縮小、拿掉拍攝地點，變成 data URL；讀不出來丟錯誤 */
  shrink: (file: File) => Promise<string>;
  /** 放大看照片 */
  showPhoto: (img: HTMLImageElement) => void;
}

/** 雷達要畫的 */
export interface PlanRadarView {
  stops: Array<{ stop: PlanStop; mark: string; color: string; selected: boolean }>;
  /** faint：不是正在看的那一天；day：點了切到第幾天（只有一天、正在編輯的沒有） */
  lines: Array<PlanLine & { color: string; faint: boolean; day?: number }>;
  /** 編輯時雷達上原本的景點照樣畫（點了可以加進來）；檢視時只畫這個規劃 */
  others: boolean;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export interface PlanSheet {
  /** 打開著（在雷達上點位置時面板先藏起來，也算） */
  active: () => boolean;
  /** 正在排新的（不是看、改存好的） */
  composing: () => boolean;
  openNew: () => void;
  /** 接著改還沒存的（新的、改到一半的都是） */
  resume: () => void;
  open: (id: string) => Promise<boolean>;
  close: () => void;
  /** at 是雷達正中間、km 是外圈：沿路的線只給畫面附近的 */
  radarView: (at: LatLng, km: number) => PlanRadarView | null;
  /** 點了雷達上規劃的第幾站（radarView 的順序） */
  tapStop: (i: number) => void;
  /** 點了雷達上的路線（那裡有哪幾天的，近的在前面）：切到那一天，雷達不動；沒切是 false */
  tapRoute: (days: number[]) => boolean;
  /** 點了雷達上原本的景點：編輯時問要不要加 */
  tapSight: (p: PickedPlace) => void;
}

export function createPlanSheet(h: PlanSheetHooks): PlanSheet {
  const { sheet } = h;
  /** 檢視：存好的規劃；編輯：草稿 */
  let view: Plan | null = null;
  let draft: PlanDraft | null = null;
  /** 編輯時先看看樣子 */
  let preview = false;
  /** 檢視看哪一天（0 是全部）；編輯時加到哪一天 */
  let day = 0;
  let picked: string | null = null;
  /** 編輯時打開的那一站 */
  let openStop: string | null = null;
  let resumed = false;
  let picking = false;
  let busy = false;
  /** 打開的這份草稿有沒有動過（沒動過、只是打開來看的不留） */
  let touched = false;
  let seq = 0;
  /** 播放行程；播到第幾天（雷達只畫那一天） */
  let player: Player | null = null;
  let playDay = 1;
  /** 正在貼文字、問 AI（蓋住規劃的小畫面） */
  let paste: { stop: () => void } | null = null;
  /** AI 從零排好、還沒放進去的草稿：不小心關掉可以接著看，不用再問一次 */
  let aiDraft: AiDraft | null = null;
  /** 問 AI 問過的（哪一份規劃、前幾次），接著問用；只留在這個網頁裡 */
  let talk: { id: string | null; turns: AskTurn[] } = { id: null, turns: [] };
  /** 設定住宿打開著：第幾晚到第幾晚 */
  let hotel: { from: number; to: number } | null = null;
  /** 編輯時待辦清單打開著（平常收起來，才不會把「加一站」推很遠） */
  let todosOpen = false;
  /** 看的時候待辦清單打開著（預設收起來，2026-12-25 使用者說的；打勾重畫時照舊開著） */
  let todosShown = false;
  /** 伴手禮清單也一樣：編輯時、看的時候打開著 */
  let giftsOpen = false;
  let giftsShown = false;
  /** 儲存時指出來的問題 */
  let bad: { sel: string; text: string } | null = null;

  const plan = (): PlanBody | null => draft?.plan ?? view;
  const editing = (): boolean => draft !== null && !preview;
  const active = (): boolean => plan() !== null;

  function keep(): void {
    touched = true;
    writeDraft(draft && draftWorth(draft.plan) ? draft : null);
  }
  /** 改草稿：存起來、重畫 */
  function edit(patch: Partial<PlanBody>, focus = ''): void {
    if (!draft) return;
    draft.plan = { ...draft.plan, ...patch };
    keep();
    render(focus);
    h.changed();
  }

  // ---- 畫面 ----

  const daysText = (p: PlanBody): string => `${p.days} 天・${p.stops.length} 站${p.startDate ? `・${dateOfDay(p.startDate, 1)}出發` : ''}`;
  const dayHead = (p: PlanBody, d: number, today: number | null): string =>
    p.days > 1 || p.startDate
      ? `<h4 class="ps-day"><i style="background:${dayColor(d)}"></i>第 ${d} 天${p.startDate ? `<small>${dateOfDay(p.startDate, d)}</small>` : ''}${today === d ? '<b class="ps-today">今天</b>' : ''}</h4>`
      : '';
  const legs = createLegs(fetchLegs, () => {
    if (!active()) return;
    // 只換那幾行：整個重畫的話正在打的字、搜尋結果會不見
    for (const el of sheet.querySelectorAll<HTMLElement>('[data-leg]')) {
      const stops = plan()!.stops;
      const at = stops.findIndex((s) => s.id === el.dataset.leg);
      if (at < 0 || !stops[at + 1]) continue;
      const focus = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.by : undefined;
      el.innerHTML = legHtml(stops[at], stops[at + 1]);
      if (focus) el.querySelector<HTMLElement>(`[data-by="${focus}"]`)?.focus({ preventScroll: true });
    }
    paintClock();
    h.changed();
  });
  /** 兩站之間那一行：編輯時搭車、走路是兩個按鈕（使用者說可手動選），看的時候寫成一句 */
  function legHtml(a: PlanStop, b: PlanStop): string {
    const x = legInfo(a, b, legs);
    if (!editing() || x.picks.length < 2) return `↓ ${esc(legText(x))}`;
    return `↓ <span class="ps-by" role="group" aria-label="到${esc(b.name) || '下一站'}怎麼去">${x.picks
      .map((p) => `<button type="button" class="chip small${p.on ? ' on' : ''}" data-act="by" data-by="${p.by}" aria-pressed="${p.on}">${p.label}${p.time ? ` ${p.time}` : ''}</button>`)
      .join('')}</span><span>${esc(x.detail)}</span>`;
  }
  /** 連著兩站是同一個地方（那天還沒排別的，早上出發、晚上回來都是飯店）不寫路上多久 */
  const leg = (stops: PlanStop[], i: number): string => (stops[i + 1] && haversineKm(stops[i], stops[i + 1]) > 0.03 ? `<li class="ps-leg" data-leg="${stops[i].id}">${legHtml(stops[i], stops[i + 1])}</li>` : '');

  // ---- 幾點到、趕不趕得上（2026-12-23） ----

  /** 每一站幾點到、趕不趕得上 */
  function clocks(p: PlanBody): Map<string, StopClock> {
    const out = new Map<string, StopClock>();
    for (let d = 1; d <= p.days; d++) {
      const stops = stopsOfDay(p.stops, d);
      const list = dayClock(stops, (i) => {
        const go = legGo(stops[i], stops[i + 1], legs);
        return { min: go.look === 'plane' ? 'fly' : go.min, label: go.label };
      });
      stops.forEach((s, i) => out.set(s.id, list[i]));
    }
    return out;
  }
  /** 沒寫幾點到、推得出來的寫「約 11:05」 */
  const atText = (s: PlanStop, c: StopClock | undefined): string => s.time ?? (c?.arrive != null ? `約 ${clockText(c.arrive)}` : '');
  const atHtml = (s: PlanStop, c: StopClock | undefined): string => `<time data-at="${s.id}">${atText(s, c)}</time>`;
  const lateHtml = (s: PlanStop, c: StopClock | undefined): string => `<p class="ps-late" data-late="${s.id}">${esc(c?.late ?? '')}</p>`;
  /** 路上的時間查到了：只換時間、趕不上的那幾行 */
  function paintClock(): void {
    const p = plan();
    if (!p || player) return;
    const all = clocks(p);
    const by = new Map(p.stops.map((s) => [s.id, s]));
    for (const el of sheet.querySelectorAll<HTMLElement>('[data-at]')) el.textContent = atText(by.get(el.dataset.at!)!, all.get(el.dataset.at!));
    for (const el of sheet.querySelectorAll<HTMLElement>('[data-late]')) el.textContent = all.get(el.dataset.late!)?.late ?? '';
  }

  // ---- 照片（2026-12-23 使用者說支援照片） ----

  /** 手機沒有地方可以按貼上，要用按鈕讀剪貼簿（2026-12-23 使用者問照片可不可以用複製的貼上）；電腦也可以直接 Ctrl+V */
  const canPaste = typeof navigator.clipboard?.read === 'function';
  async function pastePhoto(id: string): Promise<void> {
    let files: File[];
    try {
      const items = await navigator.clipboard.read();
      files = await Promise.all(
        items.flatMap((it) => {
          const type = it.types.find((t) => t.startsWith('image/'));
          return type ? [it.getType(type).then((b) => new File([b], 'paste', { type }))] : [];
        }),
      );
    } catch {
      h.banner('沒有讀到複製的照片：瀏覽器問要不要允許貼上時請按允許', 4500);
      return;
    }
    if (files.length === 0) h.banner('還沒有複製照片，先到相簿或網頁複製一張再按', 4000);
    else await addPhotos(id, files);
  }
  /** 哪幾站正在上傳幾張 */
  const uploading = new Map<string, number>();
  /** 照片的來源（開放授權的） */
  const creditOf = (id: string) => view?.credits?.[id];
  function photosHtml(s: PlanStop, edit: boolean): string {
    const wait = edit ? (uploading.get(s.id) ?? 0) : 0;
    const pics = s.photos
      .map(
        (id, i) =>
          `<span class="ps-photo"><button type="button" data-act="photo" aria-label="放大第 ${i + 1} 張照片"><img src="${esc(planPhotoUrl(id))}" alt="${esc(s.name)}的照片" loading="lazy"${creditAttrs(creditOf(id))}></button>${
            edit ? `<button type="button" class="ps-photo-x" data-act="unphoto" data-photo="${id}" aria-label="拿掉第 ${i + 1} 張照片">✕</button>` : ''
          }</span>`,
      )
      .join('');
    const more = edit && s.photos.length + wait < STOP_PHOTOS_MAX ? '<button type="button" class="chip" data-act="addphoto">＋加照片</button><input type="file" accept="image/*" multiple hidden>' + (canPaste ? '<button type="button" class="chip" data-act="pastephoto">貼上照片</button>' : '') : '';
    return `${pics}${'<span class="ps-photo wait" role="status">上傳中…</span>'.repeat(wait)}${more}`;
  }
  /** 只換那一站的照片：正在打的備註不會跑掉 */
  function paintPhotos(id: string): void {
    const s = draft?.plan.stops.find((x) => x.id === id);
    const el = sheet.querySelector<HTMLElement>(`.ps-photos[data-photos="${id}"]`);
    if (s && el) el.innerHTML = photosHtml(s, true);
  }
  function setPhotos(id: string, change: (photos: string[]) => string[]): void {
    if (!draft) return;
    draft.plan.stops = draft.plan.stops.map((s) => (s.id === id ? { ...s, photos: change(s.photos) } : s));
    keep();
    paintPhotos(id);
  }
  async function addPhotos(id: string, files: File[]): Promise<void> {
    const s = draft?.plan.stops.find((x) => x.id === id);
    if (!s || files.length === 0) return;
    const room = STOP_PHOTOS_MAX - s.photos.length - (uploading.get(id) ?? 0);
    const some = files.slice(0, Math.max(0, room));
    if (some.length < files.length) h.banner(`一站最多 ${STOP_PHOTOS_MAX} 張照片`, 3500);
    if (some.length === 0) return;
    const d = draft;
    uploading.set(id, (uploading.get(id) ?? 0) + some.length);
    paintPhotos(id);
    for (const f of some) {
      const url = await h.shrink(f).catch(() => null);
      const r = url ? await uploadPlanPhoto(url) : null;
      const left = (uploading.get(id) ?? 1) - 1;
      if (left > 0) uploading.set(id, left);
      else uploading.delete(id);
      if (!r) h.banner('這張照片讀不出來，換一張試試', 4000);
      else if (!r.ok) h.banner(r.message, 5000);
      // 上傳時換成別的規劃了：不要放錯
      if (r?.ok && draft === d) setPhotos(id, (list) => [...list, r.data.id]);
      else paintPhotos(id);
    }
  }
  /** 有兩站以上才寫（OpenStreetMap 的資料要寫出處） */
  const legNote = (p: PlanBody): string =>
    p.stops.some((s, i) => p.stops[i + 1]?.day === s.day)
      ? '<p class="muted sheet-note small">時間和路線照 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> 的路算；搭車沒有算塞車和等車，尖峰時間要多抓一點。</p>'
      : '';
  const num = (p: PlanBody, s: PlanStop, i: number): string => `<span class="plan-n" style="background:${dayColor(s.day)};color:#fff">${dayMark(s.day, i + 1, 1)}</span>`;

  /** 這一天的備註：只有一天的跟整個行程的備註一樣，不另外問（併成一天、原本寫了的照樣給改） */
  const dayNote = (p: PlanBody, d: number): string => p.dayNotes?.[d - 1] ?? '';
  const dayNoteForm = (p: PlanBody, d: number): string =>
    p.days > 1 || dayNote(p, d)
      ? `<label>第 ${d} 天的備註（選填）<textarea data-daynote="${d}" rows="2" maxlength="${DAY_NOTE_MAX}" placeholder="例如：早點出門、穿長褲進寺廟">${esc(dayNote(p, d))}</textarea></label>`
      : '';

  // ---- 待辦清單（2026-12-24） ----

  const todosOf = (p: PlanBody): PlanTodo[] => (p.todos ?? []).filter((t) => t.text.trim());
  function todosHtml(p: PlanBody): string {
    const list = todosOf(p);
    if (list.length === 0) return '';
    const left = list.filter((t) => !t.done);
    const late = left.filter((t) => dueText(t.due, new Date()).late).length;
    // 收起來也看得到還有幾件沒完成（2026-12-25 使用者說的）
    const tip = left.length === 0 ? '<small>都完成了</small>' : `<small class="left">還有 ${left.length} 件沒完成${late > 0 ? `，${late} 件到期了` : ''}</small>`;
    // 自己的規劃才打得了勾（預覽還沒存，也不行）
    const can = !preview && !!view?.mine;
    return `<details class="ps-todos"${todosShown ? ' open' : ''}><summary>待辦清單${tip}</summary><ul>${list
      .map((t) => {
        const due = dueText(t.due, new Date());
        return `<li class="${t.done ? 'done' : ''}"><label><input type="checkbox" data-tick="${t.id}"${t.done ? ' checked' : ''}${can ? '' : ' disabled'}><span>${esc(t.text)}${due.text ? `<small${due.late && !t.done ? ' class="late"' : ''}>${due.text}</small>` : ''}</span></label></li>`;
      })
      .join('')}</ul></details>`;
  }
  /** 看的時候打勾：直接存，不用打開修改 */
  async function tick(id: string, done: boolean): Promise<void> {
    const v = view;
    if (!v) return;
    const set = (todos: PlanTodo[]): void => {
      v.todos = todos;
      // 同一個規劃改到一半的草稿也打勾，存的時候才不會蓋回去
      const d = readDraft();
      if (d?.base === v.id && d.plan.todos) writeDraft({ ...d, plan: { ...d.plan, todos: d.plan.todos.map((t) => ({ ...t, done: todos.find((x) => x.id === t.id)?.done ?? t.done })) } });
      if (view === v && !draft && !player) render(`[data-tick="${id}"]`);
    };
    const was = v.todos ?? [];
    set(was.map((t) => (t.id === id ? { ...t, done } : t)));
    const r = await tickPlanTodo(v.id, id, done, h.admin());
    if (r.ok) return;
    set((v.todos ?? []).map((t) => (t.id === id ? { ...t, done: !done } : t)));
    h.banner(r.message, 4000);
  }
  // ---- 伴手禮清單（2026-12-29） ----

  const giftsOf = (p: PlanBody): PlanGift[] => (p.gifts ?? []).filter((g) => g.text.trim());
  function giftsHtml(p: PlanBody): string {
    const list = giftsOf(p);
    if (list.length === 0) return '';
    const left = list.filter((g) => !g.done).length;
    const can = !preview && !!view?.mine;
    return `<details class="ps-todos ps-gifts"${giftsShown ? ' open' : ''}><summary>伴手禮清單${left === 0 ? '<small>都買了</small>' : `<small class="left">還有 ${left} 樣沒買</small>`}</summary><ul>${list
      .map((g) => {
        const { text, links } = splitLinks(g.note ?? '');
        // 買什麼就是店名的（只貼了連結）：下面只寫地址
        const where = !g.place ? '' : findMapLink(g.place) ? 'Google 地圖' : g.place.startsWith(`${g.text}, `) ? g.place.slice(g.text.length + 2) : g.place;
        const go = [...links.map((l) => [l.url, l.label, `${l.label}：${g.text}`]), ...(g.place ? [[findMapLink(g.place)?.url.href ?? placeMapUrl(g.place), '地圖', `在 Google 地圖打開：${g.place}`]] : [])];
        return `<li class="${g.done ? 'done' : ''}"><label><input type="checkbox" data-gift-tick="${g.id}"${g.done ? ' checked' : ''}${can ? '' : ' disabled'}><span><b>${esc(g.text)}</b>${where ? `<small>${esc(where)}</small>` : ''}${text ? `<small>${esc(text)}</small>` : ''}</span></label>${
          go.length > 0 ? `<p>${go.map(([url, label, tip]) => `<a class="chip small" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(tip)}">${label}</a>`).join('')}</p>` : ''
        }</li>`;
      })
      .join('')}</ul></details>`;
  }
  /** 看的時候打勾（買了）：跟待辦一樣直接存 */
  async function tickGift(id: string, done: boolean): Promise<void> {
    const v = view;
    if (!v) return;
    const set = (on: boolean): void => {
      v.gifts = (v.gifts ?? []).map((g) => (g.id === id ? { ...g, done: on } : g));
      const d = readDraft();
      if (d?.base === v.id && d.plan.gifts) writeDraft({ ...d, plan: { ...d.plan, gifts: d.plan.gifts.map((g) => (g.id === id ? { ...g, done: on } : g)) } });
      if (view === v && !draft && !player) render(`[data-gift-tick="${id}"]`);
    };
    set(done);
    const r = await tickPlanGift(v.id, id, done, h.admin());
    if (r.ok) return;
    set(!done);
    h.banner(r.message, 4000);
  }
  /** AI 正在讀貼文的那幾樣 */
  const giftReading = new Set<string>();
  const postOf = (g: PlanGift | undefined): string | null => (g ? threadsLink([g.text, g.place, g.note].filter(Boolean).join(' ')) : null);
  const giftRow = (g: PlanGift): string => `<div class="ps-todo ps-gift" data-gift="${g.id}"><input type="checkbox" data-g="done" aria-label="買了"${g.done ? ' checked' : ''}><input type="text" data-g="text" value="${esc(g.text)}" placeholder="買什麼，或貼 Threads 貼文連結" aria-label="買什麼，或貼 Threads 貼文連結"><button type="button" class="chip small" data-act="ungift" aria-label="拿掉${esc(g.text) || '這一樣'}">✕</button><input type="text" data-g="place" value="${esc(g.place ?? '')}" placeholder="去哪買，或貼 Google 地圖連結（選填）" aria-label="去哪買（選填）"><input type="text" data-g="note" value="${esc(g.note ?? '')}" placeholder="多少錢、幾點開、貼文連結（選填）" aria-label="備註（選填）"><button type="button" class="chip small" data-act="giftai"${postOf(g) ? '' : ' hidden'}${giftReading.has(g.id) ? ' disabled' : ''}>${giftReading.has(g.id) ? '讀貼文中…' : 'AI 抓重點'}</button></div>`;
  const giftCount = (n: number): string => (n > 0 ? `${n} 樣` : '想買什麼、去哪買（選填）');
  function giftsForm(p: PlanBody): string {
    const list = p.gifts ?? [];
    return `<details class="ps-todos ps-todo-edit ps-gift-edit"${giftsOpen ? ' open' : ''}><summary>伴手禮清單<small>${giftCount(list.length)}</small></summary>${list.map(giftRow).join('')}${list.length < GIFTS_MAX ? '<button type="button" class="chip" data-act="gift">＋加一樣</button>' : ''}</details>`;
  }
  let giftTimer = 0;
  /** 「去哪買」貼了 Google 地圖連結：換成店名、地址；還沒寫買什麼的先填店名 */
  async function giftPlace(id: string, raw: string): Promise<void> {
    const link = findMapLink(raw);
    if (!link) return;
    let spot: MapSpot | null = null;
    if (isShortLink(link.url)) {
      const r = await fetchMapLink(raw);
      if (!r.ok) return h.banner(r.message, 5000);
      spot = r.data;
    } else spot = readMapUrl(link.url);
    const name = spot?.name || link.name;
    const where = name || (spot?.at ? `${spot.at.lat}, ${spot.at.lng}` : '');
    if (!where) return h.banner('這個連結讀不到店名：在 Google 地圖點開那家店，再按「分享」複製連結', 5000);
    const g = draft?.plan.gifts?.find((x) => x.id === id);
    // 等的時候又改過了：照改過的
    if (!draft || g?.place !== raw) return;
    const place = [...[where, spot?.place ?? ''].filter(Boolean).join(', ')].slice(0, GIFT_PLACE_MAX).join('');
    setGift({ ...g, place, text: g.text.trim() ? g.text : [...name].slice(0, GIFT_MAX).join('') });
  }
  /** 改一樣、在它後面多幾樣：只動那幾格、不重畫整頁（等 AI 的時候可能正在別格打字、選字） */
  function setGift(g: PlanGift, more: PlanGift[] = []): void {
    if (!draft) return;
    draft.plan.gifts = (draft.plan.gifts ?? []).flatMap((x) => (x.id === g.id ? [g, ...more] : [x]));
    keep();
    const box = sheet.querySelector<HTMLElement>(`[data-gift="${g.id}"]`);
    if (!box) return;
    for (const k of ['text', 'place', 'note'] as const) {
      const i = box.querySelector<HTMLInputElement>(`[data-g="${k}"]`)!;
      if (i.value !== (g[k] ?? '')) i.value = g[k] ?? '';
    }
    giftButton(g.id);
    if (more.length === 0) return;
    box.insertAdjacentHTML('afterend', more.map(giftRow).join(''));
    sheet.querySelector('.ps-gift-edit summary small')!.textContent = giftCount(draft.plan.gifts.length);
  }
  /** 「AI 抓重點」：有貼文連結才出現，讀的時候不能按 */
  function giftButton(id: string): void {
    const b = sheet.querySelector<HTMLButtonElement>(`[data-gift="${id}"] [data-act="giftai"]`);
    if (!b) return;
    b.hidden = !postOf(draft?.plan.gifts?.find((x) => x.id === id));
    b.disabled = giftReading.has(id);
    b.textContent = b.disabled ? '讀貼文中…' : 'AI 抓重點';
  }
  let postTimer = 0;
  /** 貼了 Threads 貼文：AI 讀文字和照片，填空白的格子（自己寫的不動）；貼文寫了好幾樣的一樣一列 */
  async function giftPost(id: string): Promise<void> {
    const find = (): PlanGift | undefined => draft?.plan.gifts?.find((x) => x.id === id);
    const g = find();
    const link = postOf(g);
    if (!g || !link || giftReading.has(id)) return;
    giftReading.add(id);
    // 貼在「買什麼」「去哪買」的連結先移到備註
    const moved = giftWithPost(g, link);
    setGift(moved);
    const r = await readGiftPost(link, moved.text);
    const mine = giftReading.delete(id);
    const now = find();
    giftButton(id);
    // 等的時候拿掉了、改成別的連結
    if (!mine || !draft || !now || postOf(now) !== link) return;
    if (!r.ok) return h.banner(r.message, 5000);
    const [first, ...rest] = r.data.items;
    if (!first) return h.banner(r.data.video ? '這則貼文是影片，AI 看不到影片的內容，請自己寫' : r.data.textOnly ? 'Claude 現在連不上，只讀了文字，看不出重點' : '這則貼文看不出重點，請自己寫', 5000);
    const had = new Set((draft.plan.gifts ?? []).map((x) => x.text.trim()));
    const blank = (): PlanGift => ({ id: newStopId(), text: '', place: null, note: null, done: false });
    const more = rest.filter((x) => !had.has(x.text)).slice(0, GIFTS_MAX - (draft.plan.gifts?.length ?? 0)).map((x) => giftWithPost(blank(), r.data.link, x));
    setGift(giftWithPost(now, link, first, r.data.link), more);
    h.banner(`${more.length > 0 ? `貼文寫了 ${more.length + 1} 樣，都列出來了，不要的按 ✕` : 'AI 填好了，看一下對不對'}${r.data.video ? '（影片看不到，只讀了文字）' : r.data.textOnly ? '（Claude 現在連不上，只讀了文字，沒讀照片）' : ''}`, 5000);
  }
  function todosForm(p: PlanBody): string {
    const list = p.todos ?? [];
    return `<details class="ps-todos ps-todo-edit"${todosOpen ? ' open' : ''}><summary>待辦清單<small>${list.length > 0 ? `${list.length} 件` : '要預訂、要準備的（選填）'}</small></summary>${list
      .map(
        (t) => `<div class="ps-todo" data-todo="${t.id}"><input type="checkbox" data-t="done" aria-label="做好了"${t.done ? ' checked' : ''}><input type="text" data-t="text" maxlength="${TODO_MAX}" value="${esc(t.text)}" placeholder="例如：預訂大象保護區" aria-label="要做什麼"><input type="date" data-t="due" value="${t.due ?? ''}" aria-label="什麼時候要做（選填）"><button type="button" class="chip small" data-act="untodo" aria-label="拿掉${esc(t.text) || '這一件'}">✕</button></div>`,
      )
      .join('')}${list.length < TODOS_MAX ? '<button type="button" class="chip" data-act="todo">＋加一件</button>' : ''}</details>`;
  }

  // ---- 住宿（2026-12-24）：每天從飯店出發、回飯店 ----

  function hotelHtml(p: PlanBody): string {
    if (!hotel) return '';
    const nights = p.days - 1;
    const pick = (f: 'from' | 'to', on: number): string => `<select data-hotel="${f}" aria-label="${f === 'from' ? '從第幾晚' : '到第幾晚'}">${Array.from({ length: nights }, (_, i) => `<option value="${i + 1}"${i + 1 === on ? ' selected' : ''}>第 ${i + 1} 晚</option>`).join('')}</select>`;
    const had = hotelsIn(p.stops);
    return `<div class="ps-hotel"><p class="ps-label">選飯店，每天自動加上「從飯店出發」「回飯店」。中途換飯店的，改成第幾晚再選一次。</p>
      ${nights > 1 ? `<p class="ps-nights">${pick('from', hotel.from)}到${pick('to', hotel.to)}</p>` : ''}
      ${had.length > 0 ? `<p class="ps-hotels">${had.map((x, i) => `<button type="button" class="chip" data-act="usehotel" data-i="${i}">${esc(x.name)}</button>`).join('')}</p>` : ''}
      <input type="text" class="ps-hotel-search" enterkeyhint="search" autocomplete="off" aria-label="找飯店" placeholder="飯店名稱，或貼 Google 地圖連結"><ul class="place-hits" hidden></ul></div>`;
  }
  function stayAt(at: Hotel): void {
    if (!draft || !hotel) return;
    const { from, to } = hotel;
    const r = setHotel(draft.plan.stops, at, from, to, draft.plan.days);
    hotel = null;
    edit({ stops: r.stops }, '[data-act="hotel"]');
    fit();
    const nights = from === to ? `第 ${from} 晚` : `第 ${from}～${to} 晚`;
    if (r.full.length > 0) h.banner(`第 ${r.full.join('、')} 天已經滿 ${PLAN_DAY_STOPS} 站，飯店加不進去，先移掉一站再設定一次`, 6000);
    else h.banner(r.changed > 0 ? `${nights}住「${at.name}」，加好了` : `${nights}本來就是「${at.name}」`, 3500);
  }

  /** 站名選得起來：那一列不用 button，button 裡的字選不起來（複製標題、複製名稱的按鈕 2026-12-23 使用者說不需要） */
  function viewHtml(p: PlanBody): string {
    const all = clocks(p);
    const today = todayOf(p, new Date());
    const tabs =
      p.days > 1
        ? `<div class="ps-tabs" role="group" aria-label="看哪一天">${[0, ...Array.from({ length: p.days }, (_, i) => i + 1)]
            .map((d) => `<button type="button" class="chip small${day === d ? ' on' : ''}" data-day="${d}" aria-pressed="${day === d}">${d === 0 ? '全部' : `第 ${d} 天${today === d ? '・今天' : ''}`}</button>`)
            .join('')}</div>`
        : '';
    const list = Array.from({ length: p.days }, (_, i) => i + 1)
      .filter((d) => day === 0 || d === day)
      .map((d) => {
        const stops = stopsOfDay(p.stops, d);
        return `${dayHead(p, d, today)}${dayNote(p, d).trim() ? `<p class="ps-about">${esc(dayNote(p, d).trim())}</p>` : ''}${
          stops.length === 0
            ? '<p class="muted ps-none">這天還沒排</p>'
            : `<ol class="ps-list">${stops
                .map(
                  (s, i) => `<li class="ps-stop${s.id === picked ? ' on' : ''}" data-id="${s.id}"><div class="ps-row"><div class="ps-main" role="button" tabindex="0" data-act="go">${num(p, s, i)}<span class="ps-text"><b>${atHtml(s, all.get(s.id))}${esc(s.name)}</b>${
                    s.what ? `<span>${esc(s.what)}</span>` : ''
                  }${s.stay || s.place ? `<small>${esc([s.stay ? `停留 ${spanText(s.stay)}` : '', s.place].filter(Boolean).join('・'))}</small>` : ''}</span></div><a class="chip small ps-map" href="${stopMapUrl(s)}" target="_blank" rel="noopener noreferrer" title="在 Google 地圖打開" aria-label="在 Google 地圖打開：${esc(s.name)}">地圖</a></div>${lateHtml(s, all.get(s.id))}${s.note ? `<p class="ps-note">${esc(s.note)}</p>` : ''}${s.photos.length > 0 ? `<div class="ps-photos">${photosHtml(s, false)}</div>` : ''}</li>${leg(stops, i)}`,
                )
                .join('')}</ol>`
        }`;
      })
      .join('');
    const saved = preview ? null : view;
    const who = p.public ? '公開：大家在景點雷達上看得到（不顯示出發日期）' : '不公開：只有拿到連結的人看得到';
    return `<div class="sheet-head"><div class="sheet-title"><strong>${esc(p.title || '（還沒取名稱）')}</strong><span class="sheet-meta">${daysText(p)}</span></div><button type="button" class="chip" data-act="close" aria-label="關閉">關閉</button></div>
      <div class="sheet-body">
      ${saved && readDraft()?.base === saved.id ? '<p class="ps-resume">有還沒存的修改。<button type="button" class="chip small" data-act="edit">接著改</button><button type="button" class="chip small" data-act="drop">不要這次的修改</button></p>' : ''}${p.note?.trim() ? `<p class="ps-about">${esc(p.note.trim())}</p>` : ''}${todosHtml(p)}${giftsHtml(p)}${p.stops.length > 1 || saved?.mine ? `<p class="ps-play">${p.stops.length > 1 ? '<button type="button" class="btn" data-act="play">▶ 播放行程</button>' : ''}${saved?.mine ? '<button type="button" class="btn" data-act="edit">修改</button><button type="button" class="btn" data-act="ask">問 AI</button>' : ''}</p>` : ''}${tabs}${list}${legNote(p)}
      ${!saved || saved.mine ? `<p class="muted sheet-note small">${who}</p>` : '<p class="muted sheet-note small">朋友自己排的規劃，沒有查證過，出發前可以再確認一下。</p>'}
      <div class="sheet-actions">${
        preview
          ? `<button type="button" class="btn primary" data-act="save">儲存</button><button type="button" class="btn" data-act="unpreview">回去改</button>`
          : `<button type="button" class="btn primary" data-act="share">分享連結</button><button type="button" class="btn" data-act="pdf"${pdfBusy ? ' disabled' : ''}>${pdfBusy ? '匯出中…' : '匯出 PDF'}</button><button type="button" class="btn" data-act="text">匯出文字</button>${saved?.mine ? '<button type="button" class="btn" data-act="delete">刪掉</button>' : ''}`
      }</div></div>`;
  }

  function stopForm(p: PlanBody, s: PlanStop): string {
    const opt = (v: string | number, text: string, on: boolean): string => `<option value="${v}"${on ? ' selected' : ''}>${esc(text)}</option>`;
    return `<div class="ps-form">
      <label>名稱<input type="text" data-s="name" maxlength="40" value="${esc(s.name)}" placeholder="例如：帕邢寺"></label>
      <div class="ps-two"><label>幾點到（選填）<input type="time" data-s="time" value="${s.time ?? ''}"></label>
      <label>停留多久（選填）<select data-s="stay">${opt('', '沒寫', !s.stay)}${[...new Set([...STAY_MINS, ...(s.stay ? [s.stay] : [])])]
        .sort((a, b) => a - b)
        .map((m) => opt(m, spanText(m), m === s.stay))
        .join('')}</select></label></div>
      <label>類型<select data-s="type">${h.types().map((t) => opt(t.key, t.label, t.key === s.type)).join('')}</select></label>
      <label>做什麼（選填）<input type="text" data-s="what" maxlength="40" value="${esc(s.what ?? '')}" placeholder="例如：逛夜市、上料理課"></label>
      <label>備註（選填）<textarea data-s="note" rows="2" maxlength="200" placeholder="例如：帶現金、要先訂位">${esc(s.note ?? '')}</textarea></label>
      <p class="ps-label">照片（選填，最多 ${STOP_PHOTOS_MAX} 張）</p><div class="ps-photos" data-photos="${s.id}">${photosHtml(s, true)}</div>
      ${p.days > 1 ? `<label>排在<select data-s="day">${Array.from({ length: p.days }, (_, i) => opt(i + 1, `第 ${i + 1} 天${p.startDate ? ` ${dateOfDay(p.startDate, i + 1)}` : ''}`, i + 1 === s.day)).join('')}</select></label>` : ''}
      <div class="sheet-actions"><button type="button" class="chip" data-act="move">改位置</button><button type="button" class="chip" data-act="remove">拿掉這一站</button><button type="button" class="chip on" data-act="done">好了</button></div>
    </div>`;
  }

  function editHtml(p: PlanBody): string {
    const all = clocks(p);
    const list = Array.from({ length: p.days }, (_, i) => i + 1)
      .map((d) => {
        const stops = stopsOfDay(p.stops, d);
        const first = p.stops[0]?.id;
        const last = p.stops[p.stops.length - 1]?.id;
        return `${dayHead(p, d, null)}${dayNoteForm(p, d)}${
          stops.length === 0
            ? '<p class="muted ps-none">還沒有站</p>'
            : `<ol class="ps-list">${stops
                .map((s, i) => {
                  const sub = [s.stay ? `停留 ${spanText(s.stay)}` : '', s.what, s.place, s.photos.length > 0 ? `照片 ${s.photos.length} 張` : ''].filter(Boolean).join('・');
                  const on = s.id === openStop;
                  return `<li class="ps-stop${on || s.id === picked ? ' on' : ''}" data-id="${s.id}"><div class="ps-row"><button type="button" class="ps-main" data-act="toggle" aria-expanded="${on}">${num(p, s, i)}<span class="ps-text"><b>${atHtml(s, all.get(s.id))}${esc(s.name) || '<em>還沒寫名稱</em>'}</b><small>${esc(sub) || '寫時間、備註、放照片'}</small></span></button><button type="button" class="chip small" data-act="up" aria-label="${esc(s.name)} 往前移"${s.id === first && d === 1 ? ' disabled' : ''}>▲</button><button type="button" class="chip small" data-act="down" aria-label="${esc(s.name)} 往後移"${s.id === last && d === p.days ? ' disabled' : ''}>▼</button></div>${lateHtml(s, all.get(s.id))}${on ? stopForm(p, s) : ''}</li>${leg(stops, i)}`;
                })
                .join('')}</ol>`
        }`;
      })
      .join('');
    return `<div class="sheet-head"><strong>${draft?.base ? '修改規劃' : '規劃行程'}</strong><button type="button" class="chip" data-act="close" aria-label="關閉">關閉</button></div>
      <div class="sheet-body ps-edit">
      ${resumed ? `<p class="ps-resume">${draft?.base ? '接著上次還沒存的修改。<button type="button" class="chip small" data-act="drop">不要這次的修改</button>' : '接著上次還沒存的規劃。<button type="button" class="chip small" data-act="restart">重新開始</button>'}</p>` : ''}
      <p class="ps-tools"><button type="button" class="chip" data-act="paste">貼上文字變成行程</button><button type="button" class="chip" data-act="ask">${p.stops.length > 0 ? '問 AI' : '問 AI 幫我排'}</button></p>
      <label>規劃名稱<input type="text" data-f="title" maxlength="30" value="${esc(p.title)}" placeholder="例如：清邁三天兩夜"></label>
      <div class="ps-two"><label>幾天<select data-f="days">${Array.from({ length: PLAN_DAYS_MAX }, (_, i) => `<option value="${i + 1}"${i + 1 === p.days ? ' selected' : ''}>${i + 1} 天</option>`).join('')}</select></label>
      <label>出發日期（選填）<input type="date" data-f="startDate" value="${p.startDate ?? ''}"></label></div>
      <label>整個行程的備註（選填）<textarea data-f="note" rows="3" maxlength="${PLAN_NOTE_MAX}" placeholder="例如：換泰銖、買網卡、帶轉接頭">${esc(p.note ?? '')}</textarea></label>
      ${todosForm(p)}
      ${giftsForm(p)}
      <div class="ps-add">
        <label>加一站${p.days > 1 ? `，排在<select data-f="addDay" aria-label="加到哪一天">${Array.from({ length: p.days }, (_, i) => `<option value="${i + 1}"${i + 1 === day ? ' selected' : ''}>第 ${i + 1} 天</option>`).join('')}</select>` : ''}
        <input type="text" class="ps-search" enterkeyhint="search" autocomplete="off" placeholder="名稱、地址，或貼 Google 地圖連結"></label>
        <ul class="place-hits" hidden></ul>
        <button type="button" class="chip" data-act="spot">在雷達上點位置</button>${p.days > 1 ? `<button type="button" class="chip${hotel ? ' on' : ''}" data-act="hotel" aria-expanded="${!!hotel}">設定住宿</button>` : ''}<small class="muted">也可以直接點雷達上的景點加進來</small>${hotelHtml(p)}
      </div>
      ${list}${legNote(p)}
      <label class="ps-public"><input type="checkbox" data-f="public"${p.public ? ' checked' : ''}><span><b>公開</b><small>${p.public ? '大家在景點雷達上看得到，不會顯示出發日期' : '現在不公開，只有拿到連結的人看得到'}</small></span></label>
      ${bad ? `<p class="ps-bad" role="alert">${esc(bad.text)}</p>` : ''}
      <div class="sheet-actions"><button type="button" class="btn primary" data-act="save"${busy ? ' disabled' : ''}>${busy ? '儲存中…' : '儲存'}</button><button type="button" class="btn" data-act="preview">預覽</button>${draft?.base ? '<button type="button" class="btn" data-act="drop">不要這次的修改</button>' : ''}</div>
      <p class="muted sheet-note small">還沒存的會留在這個瀏覽器，下次打開還在。最多 ${PLAN_DAYS_MAX} 天、一天 ${PLAN_DAY_STOPS} 站。</p>
      </div>`;
  }

  /** focus：畫好後游標放在哪（同一個按鈕按了會重畫，鍵盤的位置要留著） */
  function render(focus = ''): void {
    const p = plan();
    if (!p || player || paste) return;
    const top = sheet.scrollTop;
    const search = sheet.querySelector<HTMLInputElement>('.ps-search')?.value ?? '';
    sheet.innerHTML = editing() ? editHtml(p) : viewHtml(p);
    // 正在看的那一天先查
    const order = Array.from({ length: p.days }, (_, i) => i + 1).sort((a, b) => Number(b === day) - Number(a === day));
    legs.want(order.map((d) => stopsOfDay(p.stops, d)));
    const input = sheet.querySelector<HTMLInputElement>('.ps-search');
    if (input) {
      input.value = search;
      wirePlaceSearch({ input, list: sheet.querySelector('.place-hits')!, near: h.center, sights: h.sights, pick: add });
    }
    const inn = sheet.querySelector<HTMLInputElement>('.ps-hotel-search');
    // 在別的城市也找得到：照已經排的站附近找
    if (inn) wirePlaceSearch({ input: inn, list: inn.nextElementSibling as HTMLUListElement, near: () => p.stops[0] ?? h.center(), pick: (x) => stayAt({ name: [...(x.name || '飯店')].slice(0, 40).join(''), place: x.place === x.name ? '' : [...x.place].slice(0, 100).join(''), lat: x.lat, lng: x.lng }) });
    sheet.scrollTop = top;
    if (focus) {
      const el = sheet.querySelector<HTMLElement>(focus);
      // 移到最前面、最後面，按鈕變成不能按：換到同一站
      const to = el instanceof HTMLButtonElement && el.disabled ? el.parentElement?.querySelector<HTMLElement>('.ps-main') : el;
      to?.focus({ preventScroll: true });
      to?.scrollIntoView({ block: 'nearest' });
    }
  }
  function show(): void {
    sheet.hidden = false;
    render();
    h.changed();
  }

  /** 換了一天：「第幾天」那排黏在面板最上面，那一天從它下面開始看；always 是在上面看待辦、備註時也捲下來（點雷達上的路線） */
  function toDayTop(always: boolean): void {
    const tabs = sheet.querySelector<HTMLElement>('.ps-tabs');
    const first = tabs?.nextElementSibling;
    if (!tabs || !first) return;
    tabs.querySelector<HTMLElement>('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const top = sheet.scrollTop + first.getBoundingClientRect().top - sheet.getBoundingClientRect().top - sheet.clientTop - tabs.offsetHeight;
    if (always || sheet.scrollTop > top) sheet.scrollTop = top;
  }

  // ---- 加、移、改 ----

  const shown = (p: PlanBody): PlanStop[] => (player ? stopsOfDay(p.stops, playDay) : editing() || day === 0 ? p.stops : stopsOfDay(p.stops, day));
  /** 正在看、正在播第幾天；0 是全部（編輯時也是） */
  const focusDay = (): number => (player ? playDay : editing() ? 0 : day);
  /** 目前看的那幾站都看得到 */
  function fit(): void {
    const p = plan();
    if (!p) return;
    const pts = shown(p);
    if (pts.length > 1) h.fit(pts);
    else if (pts.length === 1) h.goTo(pts[0]);
  }

  function add(at: PickedPlace): void {
    if (!draft) return;
    const p = draft.plan;
    const d = Math.min(Math.max(day, 1), p.days);
    if (stopsOfDay(p.stops, d).length >= PLAN_DAY_STOPS) {
      h.banner(`一天最多 ${PLAN_DAY_STOPS} 站，第 ${d} 天已經滿了`, 3500);
      return;
    }
    const known = h.types().some((t) => t.key === at.type);
    const s: PlanStop = {
      id: newStopId(),
      day: d,
      name: [...at.name].slice(0, 40).join(''),
      type: known ? at.type! : typeOfKind(at.kind, at.name),
      lat: at.lat,
      lng: at.lng,
      place: at.place === at.name ? '' : [...at.place].slice(0, 100).join(''),
      time: null,
      stay: null,
      what: null,
      note: null,
      by: null,
      photos: [],
    };
    const input = sheet.querySelector<HTMLInputElement>('.ps-search');
    if (input) input.value = '';
    bad = null;
    picked = s.id;
    // 沒有名稱的（在雷達上點的）直接打開來寫；其他的接著加下一站
    openStop = s.name ? null : s.id;
    edit({ stops: addStop(p.stops, s) }, s.name ? '.ps-search' : '[data-s="name"]');
    fit();
  }

  /** 雷達上點的位置：很近（80 公尺）有地標就先帶它的名稱 */
  async function nameNear(at: LatLng): Promise<{ name: string; kind: string }> {
    const { pois } = await loadLocal();
    let best = { name: '', kind: '' };
    let km = 0.08;
    for (const [name, lat, lng] of pois) {
      if (Math.abs(lat - at.lat) > 0.002) continue;
      const d = haversineKm(at, { lat, lng });
      if (d < km) {
        km = d;
        best = { name, kind: '' };
      }
    }
    return best;
  }
  function pickSpot(at: LatLng, label: string, type: string, done: (p: LatLng) => void): void {
    picking = true;
    sheet.hidden = true;
    h.pickSpot({
      at,
      label,
      type,
      done: (to) => {
        picking = false;
        // 選位置時別的地方把規劃關掉了
        if (!draft) return;
        sheet.hidden = false;
        if (to) done(to);
        h.changed();
      },
    });
  }

  // ---- 貼上文字變成行程（2026-12-24） ----

  /** from：AI 從零排的草稿，用同一個畫面看 */
  function openPaste(from?: AiDraft): void {
    if (!draft || busy) return;
    openStop = hotel = bad = null;
    paste = createPaste({
      sheet,
      // 幾天、哪天出發照問的時候選的（規劃還是空的）
      plan: () => (from ? { ...draft!.plan, days: from.plan.days, startDate: from.plan.startDate } : draft!.plan),
      from: from && {
        ...from,
        back: () => {
          endPaste();
          openAsk(1, null);
        },
      },
      center: h.center,
      sights: h.sights,
      types: h.types,
      done: (r) => {
        endPaste();
        sheet.scrollTop = 0;
        if (r) {
          todosOpen = giftsOpen = false;
          if (from) aiDraft = null;
          edit(r.plan, '[data-f="title"]');
          fit();
          h.banner(r.text, 7000);
        } else render(from ? '[data-act="ask"]' : '[data-act="paste"]');
      },
    });
  }
  function endPaste(): void {
    paste?.stop();
    paste = null;
  }

  // ---- 問 AI（2026-12-28） ----

  /** 路上的時間還在查：最多等 8 秒 */
  async function legsReady(p: PlanBody): Promise<Array<readonly [PlanStop, PlanStop]>> {
    const pairs = p.stops.flatMap((s, i) => (p.stops[i + 1]?.day === s.day && haversineKm(s, p.stops[i + 1]) > 0.03 ? [[s, p.stops[i + 1]] as const] : []));
    for (let i = 0; i < 40 && pairs.some(([a, b]) => legGo(a, b, legs).waiting); i++) await new Promise((r) => setTimeout(r, 200));
    return pairs;
  }
  /** back：從看的畫面按的，沒放進去就回到看的樣子 */
  function openAsk(at: number, back: Plan | null): void {
    if (!draft || busy) return;
    openStop = hotel = bad = null;
    if (talk.id !== draft.base) talk = { id: draft.base, turns: [] };
    paste = createAsk({
      sheet,
      plan: () => draft!.plan,
      turns: talk.turns,
      put: (p) => {
        draft!.plan = p;
        keep();
        h.changed();
      },
      day: at,
      sights: h.sights,
      facts: async () => {
        const p = draft!.plan;
        const pairs = await legsReady(p);
        const all = clocks(p);
        return {
          go: Object.fromEntries(
            pairs.flatMap(([a, b]) => {
              const go = legGo(a, b, legs);
              return go.min === null || (go.look !== 'car' && go.look !== 'walk') ? [] : [[a.id, { by: go.look, min: go.min }]];
            }),
          ),
          late: Object.fromEntries(p.stops.flatMap((s) => (all.get(s.id)?.late ? [[s.id, all.get(s.id)!.late!]] : []))),
        };
      },
      admin: h.admin,
      coins: h.coins,
      spent: h.spentCoin,
      last: draft.plan.stops.length === 0 ? aiDraft : null,
      drafted: (d) => {
        aiDraft = d;
        endPaste();
        openPaste(d);
      },
      done: (r) => {
        endPaste();
        sheet.scrollTop = 0;
        if (r) {
          edit(r.plan, '[data-act="ask"]');
          fit();
          h.banner(r.text, 7000);
        } else if (back && !touched) {
          draft = null;
          view = back;
          day = at;
          show();
          fit();
        } else render('[data-act="ask"]');
      },
    });
  }

  // ---- 播放行程（2026-12-23） ----

  /** 看某一天的從那天開始播，播完接著下一天（2026-12-24 使用者說的）；裡面可以切換哪一天 */
  function play(): void {
    const p = plan();
    if (!p || editing() || player) return;
    const stops = Array.from({ length: p.days }, (_, i) => i + 1).flatMap((d) => stopsOfDay(p.stops, d).map((stop, i, list) => ({ stop, day: d, i: i + 1, n: list.length })));
    if (stops.length < 2) {
      h.banner('只有一站，加到兩站以上就可以播放', 3500);
      return;
    }
    // 選的那天沒有站：從後面最近的一天開始
    playDay = (stops.find((s) => s.day >= day) ?? stops[0]).day;
    sheet.scrollTop = 0;
    // 開始播就先畫第一站，畫面跟著換成那一天
    const hooks = {
      title: p.title,
      days: p.days,
      note: p.note?.trim() ?? '',
      dayNote: (d: number) => dayNote(p, d).trim(),
      stops,
      from: playDay,
      go: (a: PlanStop, b: PlanStop) => legGo(a, b, legs),
      clock: (id: string) => clocks(p).get(id) ?? null,
      mark: (s: { stop: PlanStop; i: number }) => num(p, s.stop, s.i - 1),
      photos: (s: PlanStop) => photosHtml(s, false),
      move: h.mover,
      frame: h.frame,
      flying: h.flying,
      at: (s: { stop: PlanStop; day: number }) => {
        playDay = s.day;
        picked = s.stop.id;
        h.changed();
      },
    };
    player = { toggle: () => {}, pause: () => {}, skip: () => {}, jump: () => {}, faster: () => {}, day: () => {}, stop: () => {} };
    player = createPlayer(sheet, hooks);
  }
  function endPlay(): void {
    player?.stop();
    player = null;
  }

  // ---- 匯出 PDF（2026-12-24 使用者說的） ----

  /** 匯出文字（2026-12-24 使用者說的）：整個行程複製起來，貼到「貼上文字變成行程」就變回來；複製不了的瀏覽器下載文字檔 */
  async function exportText(): Promise<void> {
    const p = view;
    if (!p) return;
    const all = clocks(p);
    const text = planToText(p, {
      types: h.types(),
      at: (s) => atText(s, all.get(s.id)).trim(),
      leg: (a, b) => {
        if (haversineKm(a, b) <= 0.03) return '';
        const go = legGo(a, b, legs);
        return go.waiting ? '' : [go.label, go.text].filter(Boolean).join(' ');
      },
    });
    try {
      await navigator.clipboard.writeText(text);
      h.banner('整個行程的文字複製好了；貼到「貼上文字變成行程」就會變回行程', 5000);
    } catch {
      download(new Blob([text], { type: 'text/plain;charset=utf-8' }), planFile(p.title, 'txt'));
      h.banner('這個瀏覽器不能直接複製，改成下載文字檔', 5000);
    }
  }
  function download(blob: Blob, name: string): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }

  let pdfBusy = false;
  function paintPdf(): void {
    const b = sheet.querySelector<HTMLButtonElement>('[data-act="pdf"]');
    if (!b) return;
    b.disabled = pdfBusy;
    b.textContent = pdfBusy ? '匯出中…' : '匯出 PDF';
  }
  /** 整個規劃（不管現在看哪一天）；在瀏覽器裡做好直接下載 */
  async function exportPdf(): Promise<void> {
    const p = view;
    if (!p || pdfBusy) return;
    pdfBusy = true;
    paintPdf();
    try {
      const { planPdf } = await import('./plan-pdf');
      const pairs = await legsReady(p);
      const legOf = new Map(
        pairs.map(([a, b]) => {
          const go = legGo(a, b, legs);
          return [a.id, go.waiting ? '' : [go.label, go.text].filter(Boolean).join(' ')];
        }),
      );
      const all = clocks(p);
      /** 每一張照片第一次出現在第幾天的第幾站，跟雷達上的編號一樣（來源那一段用） */
      const from = new Map<string, string>();
      for (const s of p.stops) for (const id of s.photos) if (!from.has(id)) from.set(id, `${s.day}-${stopsOfDay(p.stops, s.day).indexOf(s) + 1}`);
      const blob = await planPdf(
        {
          title: p.title,
          sub: daysText(p),
          note: p.note?.trim() ?? '',
          todos: todosOf(p).map((t) => ({ text: t.text, due: dueText(t.due, new Date()).text.split('・')[0], done: t.done })),
          gifts: giftsOf(p).map((g) => ({ text: g.text, due: [g.place && !findMapLink(g.place) ? g.place : '', splitLinks(g.note ?? '').text].filter(Boolean).join('・'), done: g.done })),
          days: Array.from({ length: p.days }, (_, i) => i + 1).map((d) => ({
            head: `第 ${d} 天${p.startDate ? `　${dateOfDay(p.startDate, d)}` : ''}`,
            color: dayColor(d),
            note: dayNote(p, d).trim(),
            stops: stopsOfDay(p.stops, d).map((s, i) => ({
              mark: String(i + 1),
              time: atText(s, all.get(s.id)).trim(),
              name: s.name,
              what: s.what ?? '',
              stay: s.stay ? `停留 ${spanText(s.stay)}` : '',
              note: s.note ?? '',
              photos: s.photos,
              map: stopMapUrl(s),
              leg: legOf.get(s.id) ?? '',
            })),
          })),
          credits: [...from].flatMap(([id, at]) => (p.credits?.[id] ? [{ text: `${at}　${p.credits[id].text}`, url: p.credits[id].url }] : [])),
          roads: [...legOf.values()].some((x) => /約 /.test(x)),
        },
        async (id) => {
          const r = await fetch(planPhotoUrl(id));
          return r.ok ? createImageBitmap(await r.blob()) : null;
        },
      );
      download(blob, planFile(p.title, 'pdf'));
      h.banner('PDF 做好了，已經開始下載', 3500);
    } catch (e) {
      console.warn('plan pdf', e);
      h.banner('PDF 做不出來，請再試一次', 4000);
    } finally {
      pdfBusy = false;
      paintPdf();
    }
  }

  function problem(p: PlanBody): { sel: string; text: string; stop?: string } | null {
    if (!p.title.trim()) return { sel: '[data-f="title"]', text: '請幫這個規劃取個名稱，例如「清邁三天兩夜」' };
    if (p.stops.length === 0) return { sel: '.ps-search', text: '至少要加一站' };
    const s = p.stops.find((x) => !x.name.trim());
    if (s) return { sel: '[data-s="name"]', text: '有一站還沒寫名稱', stop: s.id };
    const g = p.gifts?.find((x) => !x.text.trim() && (x.place?.trim() || x.note?.trim()));
    if (g) return { sel: `[data-gift="${g.id}"] [data-g="text"]`, text: '有一樣伴手禮還沒寫要買什麼' };
    for (const [k, max, what] of [['text', GIFT_MAX, '名稱'], ['place', GIFT_PLACE_MAX, '去哪買'], ['note', GIFT_NOTE_MAX, '備註']] as const) {
      const long = p.gifts?.find((x) => [...(x[k] ?? '').trim()].length > max);
      if (long) return { sel: `[data-gift="${long.id}"] [data-g="${k}"]`, text: `伴手禮的${what}最多 ${max} 個字` };
    }
    return null;
  }

  async function save(): Promise<void> {
    if (!draft || busy) return;
    if (uploading.size > 0) {
      h.banner('照片還在上傳，等一下再按儲存', 3000);
      return;
    }
    if (giftReading.size > 0) {
      h.banner('AI 還在讀貼文，等一下再按儲存', 3000);
      return;
    }
    const d = draft;
    const wrong = problem(d.plan);
    if (wrong) {
      preview = false;
      bad = wrong;
      if (wrong.stop) openStop = wrong.stop;
      if (wrong.sel.startsWith('[data-gift')) giftsOpen = true;
      render(wrong.sel);
      return;
    }
    busy = true;
    bad = null;
    preview = false;
    render();
    // 改到一半時，別的裝置（或管理者）存過新的：先問，不要直接蓋掉
    if (d.base && d.rev) {
      const now = await fetchPlan(d.base, h.admin());
      if (now.ok && now.data.updatedAt !== d.rev && !window.confirm('這個行程後來在別的地方改過。現在存的話，會用你這份蓋掉，要存嗎？')) {
        busy = false;
        if (draft === d) render('[data-act="save"]');
        return;
      }
    }
    const r = await savePlan(d.base, d.plan, h.admin());
    busy = false;
    if (!r.ok) {
      // 刪掉了的規劃：這份當成新的，再按一次就存得進去
      if (r.status === 404 && d.base) d.base = null;
      if (draft === d) {
        bad = { sel: '', text: r.message };
        render('.ps-bad');
      } else h.banner(r.message, 5000);
      return;
    }
    if (draft === d || readDraft()?.base === d.base) writeDraft(null);
    // 新的規劃存好了，問過的照樣接得下去
    if (talk.id === d.base) talk.id = r.data.plan.id;
    if (draft === d) {
      draft = null;
      view = r.data.plan;
      resumed = false;
      day = 0;
      openStop = picked = null;
      sheet.scrollTop = 0;
      h.url(view.id);
      show();
      fit();
    }
    h.banner(r.data.note ?? (r.data.plan.public ? '存好了，已經公開在景點雷達上' : '存好了，只有拿到連結的人看得到'), r.data.note ? 8000 : 4000);
    await h.saved();
  }

  async function remove(): Promise<void> {
    if (!view || !window.confirm(`要刪掉「${view.title}」嗎？${view.public ? '雷達上的也會拿掉，' : ''}連結會打不開。`)) return;
    const id = view.id;
    const r = await deletePlan(id, h.admin());
    if (!r.ok) {
      h.banner(r.message, 4000);
      return;
    }
    if (readDraft()?.base === id) writeDraft(null);
    if (view?.id === id) close();
    h.banner('規劃刪掉了', 3000);
    await h.saved();
  }

  function startEdit(d: PlanDraft, isResumed: boolean): void {
    seq++;
    endPlay();
    endPaste();
    hotel = null;
    todosOpen = giftsOpen = false;
    // 重新開始一份：前面問的不算
    if (!isResumed && d.base === null) talk = { id: null, turns: [] };
    draft = { base: d.base, rev: d.rev, plan: { ...d.plan, stops: sorted(d.plan.stops) } };
    view = null;
    preview = false;
    touched = isResumed;
    resumed = isResumed;
    day = 1;
    openStop = picked = null;
    bad = null;
    sheet.scrollTop = 0;
    show();
    fit();
  }
  /** 有別的規劃還沒存：問要不要丟掉；不丟就接著改那一個（回傳 false） */
  function mayDiscard(base: string | null): boolean {
    const d = readDraft();
    if (!d || d.base === base) return true;
    if (window.confirm(`「${d.plan.title || '還沒取名稱的規劃'}」${d.base ? '有還沒存的修改' : '還沒存'}，要丟掉嗎？`)) return true;
    startEdit(d, true);
    return false;
  }

  /** 不要還沒存的修改：回到存好的樣子（2026-12-24 使用者：改到一半的看起來像多了一個行程） */
  async function drop(): Promise<void> {
    const id = draft?.base ?? view?.id;
    if (!id || busy) return;
    if ((!draft || touched) && !window.confirm('要丟掉還沒存的修改嗎？存好的行程不會變。')) return;
    writeDraft(null);
    // 前面問的寫著「放進去了」，已經不對了
    talk = { id: null, turns: [] };
    if (!draft) {
      render();
      h.changed();
      return;
    }
    // 先關掉，抓不到（沒有網路）時才不會停在改到一半的樣子
    touched = false;
    close();
    await open(id);
  }

  async function open(id: string): Promise<boolean> {
    const my = ++seq;
    const r = await fetchPlan(id, h.admin());
    if (my !== seq) return true;
    if (!r.ok) {
      // 刪掉了的：網址也清掉，重新整理不會再找一次；連不上的留著
      if (r.status === 404 && !active()) h.url(null);
      h.banner(r.message, 5000);
      return false;
    }
    endPlay();
    endPaste();
    draft = null;
    preview = false;
    view = { ...r.data, stops: sorted(r.data.stops) };
    picked = openStop = null;
    todosShown = giftsShown = false;
    // 出發後打開先看今天的
    day = todayOf(view, new Date()) ?? 0;
    sheet.scrollTop = 0;
    h.url(r.data.id.length === 16 ? r.data.id : null);
    show();
    fit();
    return true;
  }

  function close(): void {
    if (!active()) return;
    seq++;
    endPlay();
    endPaste();
    hotel = null;
    const left = draft !== null && touched && draftWorth(draft.plan) ? draft : null;
    // 只是打開來看、沒改的不留草稿
    if (draft && !touched) writeDraft(null);
    draft = null;
    view = null;
    preview = false;
    openStop = picked = null;
    if (picking) h.cancelPick();
    picking = false;
    sheet.hidden = true;
    sheet.replaceChildren();
    h.url(null);
    if (left) h.banner(left.base ? '修改還沒存，先留在這個瀏覽器；打開這個行程就能接著改' : '還沒存的規劃留在這個瀏覽器，下次按「＋規劃行程」接著排', 5000);
    h.changed();
  }

  // ---- 事件 ----

  const stopId = (t: Element): string | null => t.closest<HTMLElement>('.ps-stop')?.dataset.id ?? null;
  const ACTS: Record<string, (id: string | null, el: HTMLElement) => void> = {
    close,
    share: () => view && h.share(view.title, view.id),
    delete: () => void remove(),
    drop: () => void drop(),
    save: () => void save(),
    edit: () => {
      if (!view || !mayDiscard(view.id)) return;
      const d = readDraft();
      const { title, days, startDate, note, dayNotes, todos, gifts, stops } = view;
      // 有待辦清單、伴手禮以前存的草稿：用存好的
      if (d?.base === view.id) startEdit({ ...d, plan: { ...d.plan, todos: d.plan.todos ?? todos, gifts: d.plan.gifts ?? gifts } }, true);
      else startEdit({ base: view.id, rev: view.updatedAt, plan: { title, days, startDate, note, dayNotes, todos, gifts, public: view.public, stops } }, false);
    },
    preview: () => {
      preview = true;
      day = 0;
      sheet.scrollTop = 0;
      render();
      h.changed();
      fit();
    },
    unpreview: () => {
      preview = false;
      day = 1;
      render();
      h.changed();
    },
    restart: () => {
      if (!window.confirm('要丟掉還沒存的，重新開始嗎？')) return;
      writeDraft(null);
      startEdit({ base: null, plan: emptyPlan() }, false);
    },
    paste: () => openPaste(),
    ask: (_id, el) => {
      if (draft) return openAsk(day, null);
      const from = view;
      if (!from?.mine) return;
      const at = day;
      // 改的是草稿：先打開修改（有還沒存的修改就接著那份）
      ACTS.edit(null, el);
      if (draft && (draft as PlanDraft).base === from.id) openAsk(at, from);
    },
    hotel: () => {
      if (!draft) return;
      hotel = hotel ? null : { from: 1, to: draft.plan.days - 1 };
      render(hotel ? '.ps-hotel-search' : '[data-act="hotel"]');
    },
    usehotel: (_id, el) => {
      const at = draft && hotelsIn(draft.plan.stops)[Number(el.dataset.i)];
      if (at) stayAt(at);
    },
    todo: () => {
      if (!draft) return;
      todosOpen = true;
      const id = newStopId();
      edit({ todos: [...(draft.plan.todos ?? []), { id, text: '', due: null, done: false }] }, `[data-todo="${id}"] [data-t="text"]`);
    },
    untodo: (_id, el) => {
      const id = el.closest<HTMLElement>('[data-todo]')?.dataset.todo;
      if (draft) edit({ todos: (draft.plan.todos ?? []).filter((t) => t.id !== id) }, '[data-act="todo"]');
    },
    giftai: (_id, el) => void giftPost(el.closest<HTMLElement>('[data-gift]')?.dataset.gift ?? ''),
    gift: () => {
      if (!draft || (draft.plan.gifts?.length ?? 0) >= GIFTS_MAX) return;
      giftsOpen = true;
      const id = newStopId();
      edit({ gifts: [...(draft.plan.gifts ?? []), { id, text: '', place: null, note: null, done: false }] }, `[data-gift="${id}"] [data-g="text"]`);
    },
    ungift: (_id, el) => {
      const id = el.closest<HTMLElement>('[data-gift]')?.dataset.gift ?? '';
      giftReading.delete(id);
      if (draft) edit({ gifts: (draft.plan.gifts ?? []).filter((g) => g.id !== id) }, '[data-act="gift"]');
    },
    spot: () => {
      pickSpot(h.center(), '這一站', 'other', (at) => {
        void nameNear(at).then(({ name, kind }) => add({ name, kind, place: '', ...at }));
      });
    },
    go: (id) => {
      const s = plan()?.stops.find((x) => x.id === id);
      if (!s) return;
      picked = s.id;
      render(`[data-id="${s.id}"] .ps-main`);
      h.goTo(s);
      h.changed();
    },
    toggle: (id) => {
      openStop = openStop === id ? null : id;
      picked = id;
      render(`[data-id="${id}"] .ps-main`);
      h.changed();
    },
    done: (id) => {
      openStop = null;
      render(`[data-id="${id}"] .ps-main`);
    },
    up: (id) => draft && id && edit({ stops: moveStop(draft.plan.stops, id, -1, draft.plan.days) }, `[data-id="${id}"] [data-act="up"]`),
    down: (id) => draft && id && edit({ stops: moveStop(draft.plan.stops, id, 1, draft.plan.days) }, `[data-id="${id}"] [data-act="down"]`),
    remove: (id) => {
      if (!draft || !id) return;
      openStop = null;
      edit({ stops: draft.plan.stops.filter((s) => s.id !== id) }, '.ps-search');
    },
    by: (_id, el) => {
      const from = el.closest<HTMLElement>('[data-leg]')?.dataset.leg;
      const stops = draft?.plan.stops ?? [];
      const to = stops[stops.findIndex((s) => s.id === from) + 1];
      if (to) edit({ stops: stops.map((s) => (s === to ? { ...s, by: el.dataset.by as LegBy } : s)) }, `[data-leg="${from}"] [data-by="${el.dataset.by}"]`);
    },
    photo: (_id, el) => {
      const img = el.querySelector('img');
      if (!img?.naturalWidth) return;
      player?.pause();
      h.showPhoto(img);
    },
    pdf: () => void exportPdf(),
    text: () => void exportText(),
    play,
    playtoggle: () => player?.toggle(),
    playprev: () => player?.skip(-1),
    playnext: () => player?.skip(1),
    playspeed: () => player?.faster(),
    playday: (_id, el) => player?.day(Number(el.dataset.d)),
    playend: () => {
      endPlay();
      // 只看某一天的，結束後看播到的那天
      if (day > 0) day = playDay;
      sheet.scrollTop = 0;
      render('[data-act="play"]');
      h.changed();
      fit();
    },
    pastephoto: (id) => id && void pastePhoto(id),
    addphoto: (_id, el) => (el.nextElementSibling as HTMLInputElement).click(),
    unphoto: (id, el) => id && setPhotos(id, (list) => list.filter((x) => x !== el.dataset.photo)),
    move: (id) => {
      const s = draft?.plan.stops.find((x) => x.id === id);
      if (!s) return;
      h.goTo(s);
      pickSpot(s, s.name || '這一站', s.type, (at) => {
        if (draft) edit({ stops: draft.plan.stops.map((x) => (x.id === id ? { ...x, lat: at.lat, lng: at.lng } : x)) });
      });
    },
  };
  sheet.addEventListener('click', (e) => {
    const t = e.target as Element;
    const tab = t.closest<HTMLElement>('[data-day]');
    if (tab) {
      day = Number(tab.dataset.day);
      picked = null;
      render(`[data-day="${day}"]`);
      toDayTop(false);
      h.changed();
      fit();
      return;
    }
    const el = t.closest<HTMLElement>('[data-act]');
    // 剛剛是在選站名的字，不是要移過去
    if (el?.dataset.act === 'go' && !(getSelection()?.isCollapsed ?? true) && el.contains(getSelection()!.anchorNode)) return;
    if (el) ACTS[el.dataset.act!]?.(stopId(t), el);
  });
  sheet.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.dataset.act !== 'go' || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    ACTS.go(stopId(t), t);
  });
  // 收合待辦、伴手禮（toggle 不冒泡，用捕捉）
  sheet.addEventListener(
    'toggle',
    (e) => {
      const d = e.target as HTMLDetailsElement;
      if (d.classList.contains('ps-gift-edit')) giftsOpen = d.open;
      else if (d.classList.contains('ps-gifts')) giftsShown = d.open;
      else if (d.classList.contains('ps-todo-edit')) todosOpen = d.open;
      else if (d.classList.contains('ps-todos')) todosShown = d.open;
    },
    true,
  );
  // 待辦、伴手禮按 Enter 接著寫下一件
  sheet.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if ((t.dataset.t !== 'text' && t.dataset.g !== 'text') || e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (t.dataset.g) {
      if (t.value.trim() && (draft?.plan.gifts?.length ?? 0) < GIFTS_MAX) ACTS.gift(null, t);
    } else if (t.value.trim() && (draft?.plan.todos?.length ?? 0) < TODOS_MAX) ACTS.todo(null, t);
  });
  // 照片打不開（草稿放太久，伺服器上的已經刪掉）：寫出來，不要留一個破圖
  sheet.addEventListener('error', (e) => (e.target as Element).closest('.ps-photo')?.classList.add('gone'), true);
  // 打開一站時貼上複製的圖片（跟漂流瓶一樣；剪貼簿裡也有文字的照樣貼字）
  sheet.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    if (!editing() || !openStop || !cd || cd.getData('text/plain').trim()) return;
    const files = [...cd.items].filter((it) => it.kind === 'file' && it.type.startsWith('image/')).flatMap((it) => it.getAsFile() ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    void addPhotos(openStop, files);
  });
  // 打字：只記下來、不重畫（游標才不會跑掉）
  sheet.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!draft) return;
    if (t.dataset.f === 'title') draft.plan.title = t.value;
    else if (t.dataset.daynote) draft.plan.dayNotes = Array.from({ length: draft.plan.days }, (_, i) => (i + 1 === Number(t.dataset.daynote) ? t.value || null : (draft!.plan.dayNotes?.[i] ?? null)));
    else if (t.dataset.f === 'note') draft.plan.note = t.value || null;
    else if (t.dataset.t) {
      const id = t.closest<HTMLElement>('[data-todo]')?.dataset.todo;
      const patch = t.dataset.t === 'done' ? { done: t.checked } : t.dataset.t === 'due' ? { due: t.value || null } : { text: t.value };
      draft.plan.todos = (draft.plan.todos ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x));
    }
    else if (t.dataset.g) {
      const id = t.closest<HTMLElement>('[data-gift]')?.dataset.gift ?? '';
      const key = t.dataset.g as 'text' | 'place' | 'note' | 'done';
      const had = postOf(draft.plan.gifts?.find((g) => g.id === id));
      draft.plan.gifts = (draft.plan.gifts ?? []).map((g) => (g.id === id ? { ...g, [key]: key === 'done' ? t.checked : key === 'text' ? t.value : t.value || null } : g));
      // 停下來才問連結是哪裡，不是每個字都問
      if (key === 'place') {
        const raw = t.value;
        window.clearTimeout(giftTimer);
        giftTimer = window.setTimeout(() => void giftPlace(id, raw), 300);
      }
      // 剛貼上貼文連結：直接讀，不用再按
      const link = postOf(draft.plan.gifts.find((g) => g.id === id));
      if (link !== had) {
        giftButton(id);
        window.clearTimeout(postTimer);
        if (link) postTimer = window.setTimeout(() => void giftPost(id), 400);
      }
    }
    else if (t.dataset.s && ['name', 'what', 'note'].includes(t.dataset.s)) {
      const id = stopId(t);
      const key = t.dataset.s as 'name' | 'what' | 'note';
      draft.plan.stops = draft.plan.stops.map((s) => (s.id === id ? { ...s, [key]: key === 'name' ? t.value : t.value || null } : s));
    } else return;
    keep();
  });
  sheet.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.tick) {
      void tick(t.dataset.tick, t.checked);
      return;
    }
    if (t.dataset.giftTick) {
      void tickGift(t.dataset.giftTick, t.checked);
      return;
    }
    if (!draft) return;
    if (t.dataset.hotel && hotel) {
      const n = Number(t.value);
      // 開始比結束晚：一起移
      hotel = t.dataset.hotel === 'from' ? { from: n, to: Math.max(n, hotel.to) } : { from: Math.min(n, hotel.from), to: n };
      render(`[data-hotel="${t.dataset.hotel}"]`);
      return;
    }
    if (t.type === 'file') {
      void addPhotos(stopId(t)!, [...(t.files ?? [])]);
      return;
    }
    const p = draft.plan;
    const f = t.dataset.f;
    if (f === 'days') {
      const days = Number(t.value);
      const stops = setDays(p.stops, days);
      if (!stops) {
        h.banner(`後面幾天的併進第 ${days} 天會超過 ${PLAN_DAY_STOPS} 站，先移掉幾站再改`, 4000);
        render('[data-f="days"]');
        return;
      }
      const dayNotes = mergeDayNotes(p.dayNotes, days);
      if (!dayNotes) {
        h.banner(`後面幾天的備註併進第 ${days} 天會太長，先刪短一點再改`, 4000);
        render('[data-f="days"]');
        return;
      }
      day = Math.min(day, days);
      hotel = null;
      edit({ days, stops, dayNotes }, '[data-f="days"]');
    } else if (f === 'startDate') edit({ startDate: t.value || null }, '[data-f="startDate"]');
    else if (f === 'addDay') day = Number(t.value);
    else if (f === 'public') edit({ public: t.checked }, '[data-f="public"]');
    else if (t.dataset.s === 'time' || t.dataset.s === 'type') {
      const id = stopId(t);
      const key = t.dataset.s;
      edit({ stops: p.stops.map((s) => (s.id === id ? { ...s, [key]: key === 'time' ? t.value || null : t.value } : s)) }, `[data-s="${key}"]`);
    } else if (t.dataset.s === 'stay') {
      const id = stopId(t);
      edit({ stops: p.stops.map((s) => (s.id === id ? { ...s, stay: Number(t.value) || null } : s)) }, '[data-s="stay"]');
    } else if (t.dataset.s === 'day') {
      const id = stopId(t)!;
      const to = Number(t.value);
      if (stopsOfDay(p.stops, to).length >= PLAN_DAY_STOPS) {
        h.banner(`一天最多 ${PLAN_DAY_STOPS} 站，第 ${to} 天已經滿了`, 3500);
        render('[data-s="day"]');
      } else edit({ stops: toDay(p.stops, id, to) }, '[data-s="day"]');
    } else if (t.dataset.s === 'name') h.changed();
  });

  return {
    active,
    composing: () => draft !== null && draft.base === null,
    openNew: () => {
      if (!mayDiscard(null)) return;
      const d = readDraft();
      if (d?.base === null) startEdit(d, true);
      else startEdit({ base: null, plan: emptyPlan() }, false);
    },
    resume: () => {
      const d = readDraft();
      if (d) startEdit(d, true);
    },
    open,
    close,
    radarView: (at, km) => {
      const p = plan();
      if (!p) return null;
      const list = shown(p);
      const inDay = new Map<number, number>();
      const stops = list.map((s) => {
        const i = (inDay.get(s.day) ?? 0) + 1;
        inDay.set(s.day, i);
        return { stop: s, mark: dayMark(s.day, i, p.days), color: dayColor(s.day), selected: s.id === picked };
      });
      // 每一天的路線都畫（2026-12-25 使用者說的）：正在看的那天最後畫、蓋在上面，其他天的淡淡的；站只畫正在看的
      const on = focusDay();
      const all = p.stops.flatMap((s, i) => {
        const next = p.stops[i + 1];
        if (next?.day !== s.day) return [];
        const by = legBy(s, next, legs);
        const mine = { color: dayColor(s.day), faint: on > 0 && s.day !== on, ...(p.days > 1 && !editing() ? { day: s.day } : {}) };
        return legLines(`${s.id}-${next.id}`, s, next, legs.get(by, s, next), by, at, km).map((l) => ({ ...l, ...mine }));
      });
      const lines = [...all.filter((l) => l.faint), ...all.filter((l) => !l.faint)];
      return { stops, lines, others: editing() };
    },
    tapStop: (i) => {
      const p = plan();
      const s = p && shown(p)[i];
      if (!s) return;
      if (player) {
        player.jump(s.id);
        return;
      }
      picked = s.id;
      if (editing()) openStop = s.id;
      render(`[data-id="${s.id}"] .ps-main`);
      h.changed();
    },
    tapRoute: (days) => {
      const d = active() && !editing() && !paste ? dayTapped(days, focusDay()) : null;
      if (d === null) return false;
      if (player) player.day(d);
      else {
        day = d;
        picked = null;
        render(`[data-day="${d}"]`);
        toDayTop(true);
        h.changed();
      }
      return true;
    },
    tapSight: (at) => {
      if (!editing()) return;
      if (window.confirm(`把「${at.name}」加進規劃${plan()!.days > 1 ? `的第 ${day} 天` : ''}嗎？`)) add(at);
    },
  };
}
