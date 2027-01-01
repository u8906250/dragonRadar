/**
 * 規劃「問 AI」的畫面（2026-12-28 使用者說好）：打一句話 → AI 回答、列出建議改的 → 勾要的 → 放進行程（還沒儲存）。
 * 規劃還沒有任何一站時是從零排（使用者說「一開始從0開始規劃 也提供問AI」）：說想去哪裡、幾天，草稿接到「貼上文字變成行程」的畫面看過才放。
 * 可以接著問（2027-01-01 使用者問的）：前幾次的問答留在這個網頁裡（plan-sheet.ts 的 talk），跟新的問題一起送；勾了的先放進行程再問。
 * 新加的地方在地圖上找到位置才能勾；AI 只提議，沒勾的都不動。怎麼放在 plan-edits.ts，伺服器在 worker/src/planAsk.ts；plan-sheet.ts 用
 */
import { askPlan, searchPlaces } from './api';
import { loadLocal } from './find';
import type { LatLng } from './geo';
import { type PickedPlace, wirePlaceSearch } from './place-search';
import { adviceText, applyAdvice, type AskTurn, daysIn, type EditLine, editLine, needsSpot, type PlanAnswer, type PlanEdit } from './plan-edits';
import { createFinder, type Spot, type TextPlan } from './plan-locate';
import { PLAN_DAY_STOPS, type PlanBody, PLAN_DAYS_MAX, stopsOfDay } from './plans';

/** 跟伺服器一樣（worker/src/planAsk.ts） */
const ASK_MAX = 300;
const ASK_COINS = 1;
/** 接著問最多帶前面幾次 */
const PAST_MAX = 5;

/** 從零排的草稿 */
export interface AiDraft {
  plan: TextPlan;
  answer: string;
  left?: number;
}
export interface AskHooks {
  sheet: HTMLElement;
  plan: () => PlanBody;
  /** 這份規劃前面問過的（新的在後面）；這裡會加、會清掉 */
  turns: AskTurn[];
  /** 接著問之前，勾的先放進行程（還沒儲存） */
  put: (p: PlanBody) => void;
  /** 正在看第幾天（0 是全部） */
  day: number;
  sights: (q: string, max: number) => PickedPlace[];
  /** 路上多久、趕不上的（路線還在查的等一下） */
  facts: () => Promise<{ go: Record<string, { by: 'car' | 'walk'; min: number }>; late: Record<string, string> }>;
  admin: () => string | undefined;
  coins: () => number;
  /** 用掉一枚順幣 */
  spent: () => void;
  /** 從零排好了；last 是上次排好、還沒放進去的 */
  drafted: (d: AiDraft) => void;
  last: AiDraft | null;
  /** 放進去了（還沒儲存）；null 是不要了 */
  done: (r: { plan: PlanBody; text: string } | null) => void;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const pad = (n: number): string => String(n).padStart(2, '0');
/** 裝置現在幾點（旅行中問「現在」是當地時間） */
const localNow = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const newToken = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => (b % 36).toString(36)).join('');
/** 關掉再打開，打的字還在 */
let kept = '';

interface Found {
  /** 哪一項的第幾個動作 */
  k: string;
  e: Extract<PlanEdit, { op: 'swap' | 'add' }>;
  state: 'wait' | 'ok' | 'none';
  at: Spot | null;
}

export function createAsk(h: AskHooks): { stop: () => void } {
  // 事件掛在自己的這一層，面板換掉就跟著不見
  const root = document.createElement('div');
  root.style.display = 'contents';
  let step: 'write' | 'wait' | 'answer' = 'write';
  let bad = '';
  let got: PlanAnswer | null = null;
  /** 建議的每個動作怎麼寫（照回答的那時候；放進去後行程變了也一樣） */
  let lines: EditLine[][] = [];
  let use = new Set<number>();
  let spots = new Map<string, Found>();
  let finding: string | null = null;
  let gone = false;
  /** 斷線沒收到回答：同一個代碼再問一次，伺服器不再收順幣 */
  let token = '';
  /** 還沒有任何一站：從零排 */
  const blank = h.plan().stops.length === 0;
  let days = blank && h.plan().days > 1 ? h.plan().days : (daysIn(kept) ?? 0);
  let start = h.plan().startDate ?? '';
  /** 自己選過幾天：不再照打的字改 */
  let ownDays = blank && h.plan().days > 1;

  const head = '<div class="sheet-head"><strong>問 AI</strong><button type="button" class="chip" data-a="cancel">取消</button></div>';
  const spotOf = (i: number, j: number): Found | undefined => spots.get(`${i}.${j}`);
  /** 這一項新加的地方都有位置了 */
  const ready = (i: number): boolean => !isPut(i) && got!.items[i].edits.every((e, j) => !needsSpot(e) || spotOf(i, j)?.at);
  /** 這一次（畫面上的回答）是最後一筆 */
  const turn = (): AskTurn | undefined => h.turns[h.turns.length - 1];
  /** 接著問的時候已經放進去了 */
  const isPut = (i: number): boolean => turn()?.items[i]?.put === true;

  const costHtml = (): string => `<p class="muted sheet-note small">問一次 ${ASK_COINS} 枚順幣，你有 ${h.coins()} 枚；沒問成會退回。</p>`;
  const daysHtml = (): string => `<option value="">選幾天</option>${Array.from({ length: PLAN_DAYS_MAX }, (_, i) => `<option value="${i + 1}"${i + 1 === days ? ' selected' : ''}>${i + 1} 天</option>`).join('')}`;
  /** 從零排：想去哪裡、幾天、哪天出發 */
  const blankHtml = (): string => `${head}<div class="sheet-body ps-edit">
      ${h.last ? '<p class="ps-resume">剛才排好的草稿還在。<button type="button" class="chip small" data-a="last">接著看</button></p>' : ''}
      <label>想去哪裡？喜歡什麼？<textarea class="pa-text" rows="3" maxlength="${ASK_MAX}" placeholder="例如：清邁五天四夜，第一次去，喜歡寺廟、按摩和在地小吃">${esc(kept)}</textarea></label>
      <p class="pa-eg" role="group" aria-label="加上">${['步調慢一點', '喜歡在地小吃', '喜歡拍照', '帶長輩', '帶小孩', '多排室內的'].map((t) => `<button type="button" class="chip" data-a="add">${t}</button>`).join('')}</p>
      <div class="ps-two"><label>幾天<select class="pa-days">${daysHtml()}</select></label><label>出發日期（選填）<input type="date" class="pa-start" value="${esc(start)}"></label></div>
      ${bad ? `<p class="ps-bad" role="alert">${esc(bad)}</p>` : ''}
      <div class="sheet-actions"><button type="button" class="btn primary" data-a="ask">幫我排草稿（${ASK_COINS} 枚順幣）</button></div>
      ${costHtml()}
      <p class="muted sheet-note small">知道幾點到、幾點離開、住哪裡，寫進去會排得比較準。按了才會把你寫的話、天數、日期交給 AI（Claude），不會另外存下來；訂位代號、電話不用寫。排好先給你看，你按了才放進規劃。</p></div>`;
  /** 前面問的：收成一行，點開看 */
  function pastHtml(list: AskTurn[]): string {
    if (list.length === 0) return '';
    return `<details class="pa-past"><summary>前面問的（${list.length}）</summary><ul>${list
      .map((t) => `<li><b>${esc(t.q)}</b><p>${esc(t.a)}</p>${t.items.map((i) => `<small>${i.put ? '✓ 放進去了' : '沒有放'}　${esc(i.text)}</small>`).join('')}</li>`)
      .join('')}</ul></details>`;
  }
  const badHtml = (): string => (bad ? `<p class="ps-bad" role="alert">${esc(bad)}</p>` : '');
  /** 接著問的格子 */
  const nextHtml = (): string => `<label>接著問<textarea class="pa-text" rows="2" maxlength="${ASK_MAX}" placeholder="例如：第二個換近一點的；那第三天呢？">${esc(kept)}</textarea></label>${badHtml()}
      <div class="sheet-actions"><button type="button" class="btn${step === 'write' ? ' primary' : ''}" data-a="ask"></button><button type="button" class="btn" data-a="again">問新的</button></div>`;
  function writeHtml(): string {
    if (blank) return blankHtml();
    if (h.turns.length > 0) return `${head}<div class="sheet-body ps-edit">${pastHtml(h.turns)}${nextHtml()}${costHtml()}</div>`;
    const p = h.plan();
    const d = h.day > 0 ? h.day : Math.min(2, p.days);
    const day = p.days > 1 ? `第 ${d} 天` : '';
    // 有還沒排的那幾天：先幫忙排
    const none = [d, ...Array.from({ length: p.days }, (_, i) => i + 1)].find((x) => stopsOfDay(p.stops, x).length === 0);
    const eg = ['幫我檢查哪裡太趕、哪裡繞路', none ? `幫我排第 ${none} 天` : `${day}輕鬆一點`, ...(none === d ? [] : [`下雨了，${day}改成室內的`])];
    return `${head}<div class="sheet-body ps-edit">
      <label>想怎麼改？想問什麼？<textarea class="pa-text" rows="3" maxlength="${ASK_MAX}" placeholder="例如：第二天下午輕鬆一點">${esc(kept)}</textarea></label>
      <p class="pa-eg">${eg.map((t) => `<button type="button" class="chip" data-a="eg">${esc(t)}</button>`).join('')}</p>
      ${badHtml()}
      <div class="sheet-actions"><button type="button" class="btn primary" data-a="ask">問 AI（${ASK_COINS} 枚順幣）</button></div>
      ${costHtml()}
      <p class="muted sheet-note small">按了才會把整份行程（時間、備註、待辦）交給 AI（Claude）讀，不會另外存下來；備註裡的訂位代號、電話請先刪掉。AI 只提議，你勾了才會改。</p></div>`;
  }
  const waitHtml = (): string => `${head}<div class="sheet-body ps-edit"><p class="pa-q">${esc(kept.trim())}</p><p class="pa-wait" role="status"><span aria-hidden="true">🤔</span>${blank ? 'AI 在排草稿，大約半分鐘，先不要關掉…' : 'AI 在看你的行程，大約 20 秒…'}</p></div>`;

  function spotHtml(f: Found): string {
    const near = f.at?.place ?? '';
    const text = f.state === 'wait' ? '找位置中…' : f.state === 'none' ? '地圖上找不到，請確認有沒有這個地方；按「找位置」選好才能勾' : f.at?.unsure ? `位置請看一下對不對${near ? `：${near}` : ''}` : `找到位置了${near ? `：${near}` : ''}`;
    return `<div class="pa-spot${f.state === 'none' || f.at?.unsure ? ' check' : ''}" data-k="${f.k}"><div class="pt-line"><small>${esc(text)}</small>${
      f.state === 'wait' ? '' : `<button type="button" class="chip small" data-a="find" aria-expanded="${finding === f.k}" aria-label="${esc(f.e.name)}${f.at ? '改位置' : '找位置'}">${f.at ? '改位置' : '找位置'}</button>`
    }</div>${finding === f.k ? `<div class="pt-find"><input type="text" enterkeyhint="search" autocomplete="off" aria-label="找${esc(f.e.name)}的位置" placeholder="名稱、地址，或貼 Google 地圖連結" value="${esc(f.e.find[0] ?? f.e.name)}"><ul class="place-hits" hidden></ul></div>` : ''}</div>`;
  }
  function answerHtml(): string {
    const a = got!;
    return `${head}<div class="sheet-body ps-edit">${pastHtml(h.turns.slice(0, -1))}
      <p class="pa-q">${esc(turn()!.q)}</p>
      <p class="ps-about pa-answer">${esc(a.answer)}</p>
      ${a.items.length > 0 ? `<p class="pa-pick"><b>建議改的，勾要的才會改</b>${a.items.length > 1 ? '<button type="button" class="chip small" data-a="all"></button>' : ''}</p>` : ''}
      <ul class="pa-items">${a.items
        .map(
          (it, i) => `<li${isPut(i) ? ' class="put"' : ''}><label><input type="checkbox" data-use="${i}" aria-label="${esc(it.why || '這一項')}"><b>${esc(it.why || '建議')}${isPut(i) ? '（放進去了）' : ''}</b></label><ul>${it.edits
            .map((_, j) => {
              const l = lines[i][j];
              const f = isPut(i) ? undefined : spotOf(i, j);
              return `<li><i>${l.tag}</i><div><span>${esc(l.text)}</span>${l.more.map((m) => `<small>${esc(m)}</small>`).join('')}${f ? spotHtml(f) : ''}</div></li>`;
            })
            .join('')}</ul></li>`,
        )
        .join('')}</ul>
      ${a.items.length > 0 ? '<div class="sheet-actions"><button type="button" class="btn primary" data-a="go"></button></div>' : ''}
      <div class="pa-next">${nextHtml()}</div>
      <p class="muted sheet-note small">問一次 ${ASK_COINS} 枚順幣，你有 ${h.coins()} 枚。${a.items.length > 0 ? '放進去後還可以再改，按「儲存」才會存。' : ''}AI 可能記錯店家的營業時間、公休、價格，出發前請再確認。${a.left === undefined ? '' : `這個月的額度剩 ${a.left}%。`}</p></div>`;
  }
  function draw(focus = ''): void {
    if (gone) return;
    root.innerHTML = step === 'write' ? writeHtml() : step === 'wait' ? waitHtml() : answerHtml();
    h.sheet.scrollTop = 0;
    if (step === 'answer') sync();
    else askText();
    if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
  /** 接著問的按鈕：有勾的先放進去，寫清楚 */
  function askText(): void {
    const b = root.querySelector<HTMLElement>('[data-a="ask"]');
    if (b && !blank && h.turns.length > 0) b.textContent = step === 'answer' && use.size > 0 ? `放進勾的 ${use.size} 項，接著問` : `接著問（${ASK_COINS} 枚順幣）`;
  }
  /** 勾選、按鈕的字；別的不重畫（正在找位置的那格還在打字） */
  function sync(): void {
    const a = got!;
    a.items.forEach((_, i) => {
      const box = root.querySelector<HTMLInputElement>(`[data-use="${i}"]`)!;
      if (!ready(i)) use.delete(i);
      box.disabled = !ready(i);
      box.checked = use.has(i) || isPut(i);
    });
    const can = a.items.map((_, i) => i).filter(ready);
    const all = root.querySelector<HTMLButtonElement>('[data-a="all"]');
    if (all) {
      all.textContent = can.length > 0 && can.every((i) => use.has(i)) ? '全部不勾' : '全部勾選';
      all.disabled = can.length === 0;
    }
    const go = root.querySelector<HTMLButtonElement>('[data-a="go"]');
    if (go) {
      go.textContent = use.size > 0 ? `放進行程（${use.size} 項）` : '放進行程';
      go.disabled = use.size === 0;
    }
    askText();
  }
  function paint(f: Found): void {
    const el = root.querySelector<HTMLElement>(`[data-k="${f.k}"]`);
    if (el) el.outerHTML = spotHtml(f);
    sync();
  }
  /** 新地方附近：換掉的那一站、排在它前面的那一站，沒有就那天第一站 */
  function nearOf(e: Found['e']): LatLng {
    const p = h.plan();
    const id = e.op === 'swap' ? e.id : e.after;
    return p.stops.find((s) => s.id === id) ?? stopsOfDay(p.stops, e.op === 'add' ? e.day : 1)[0] ?? p.stops[0];
  }
  async function findAll(): Promise<void> {
    const mine = spots;
    if (mine.size === 0) return;
    const data = await loadLocal();
    for (const f of mine.values()) {
      if (gone || spots !== mine) return;
      if (f.state !== 'wait') continue;
      const at = nearOf(f.e);
      const finder = createFinder({ sureKm: 25, data, near: () => at, known: () => true, have: h.plan().stops, search: searchPlaces });
      const spot = await finder.find({ day: 1, time: null, stay: null, name: f.e.name, type: f.e.type, what: null, note: null, find: f.e.find });
      // 關掉了、又問了一次；使用者自己先選好了
      if (gone || spots !== mine) return;
      if (f.state !== 'wait') continue;
      f.at = spot;
      f.state = spot ? 'ok' : 'none';
      paint(f);
    }
  }
  function wireFind(f: Found): void {
    const box = root.querySelector(`[data-k="${f.k}"] .pt-find`);
    if (!box) return;
    const input = box.querySelector('input')!;
    wirePlaceSearch({
      input,
      list: box.querySelector('ul')!,
      near: () => nearOf(f.e),
      sights: h.sights,
      pick: (p) => {
        f.at = { lat: p.lat, lng: p.lng, place: p.place === p.name ? '' : p.place };
        f.state = 'ok';
        finding = null;
        paint(f);
        root.querySelector<HTMLElement>(`[data-k="${f.k}"] [data-a="find"]`)?.focus({ preventScroll: true });
      },
    });
    input.focus({ preventScroll: true });
    input.select();
    // 打開就先列出像的，不用再打一次
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function ask(): Promise<void> {
    const question = kept.trim();
    bad = '';
    if ([...question].length < 2) {
      bad = blank ? '先寫想去哪裡，例如「清邁，喜歡寺廟和在地小吃」' : step === 'answer' ? '先寫想接著問什麼' : '先寫想怎麼改，例如「第二天下午輕鬆一點」';
      return draw('.pa-text');
    }
    if (blank && !days) {
      bad = '要去幾天？選一下再排';
      return draw('.pa-days');
    }
    if (h.coins() < ASK_COINS && !token) {
      bad = `順幣不夠：問一次要 ${ASK_COINS} 枚。回報活動或店家放上雷達就有`;
      return draw('.pa-text');
    }
    const was = step === 'answer' ? 'answer' : 'write';
    // 勾了還沒放的：先放進行程，AI 看到的才是新的
    if (was === 'answer' && use.size > 0) {
      const r = applyAdvice(h.plan(), got!.items, use, (i, j) => spotOf(i, j)?.at ?? null);
      if (r.left.length > 0) {
        bad = `${lostText(r.left)}。先不要勾，再問`;
        return draw('.pa-text');
      }
      markPut(r.left);
      use = new Set();
      h.put(r.plan);
    }
    step = 'wait';
    draw();
    const p = h.plan();
    const facts = blank ? {} : await h.facts();
    if (gone) return;
    token ||= newToken();
    const plan = blank ? { days, startDate: start || null, stops: [] } : { title: p.title, days: p.days, startDate: p.startDate, note: p.note, dayNotes: p.dayNotes, todos: p.todos, stops: p.stops };
    const r = await askPlan({ plan, question, ...(blank || h.turns.length === 0 ? {} : { past: h.turns }), ...facts, local: localNow(new Date()), token }, h.admin());
    // 問的時候關掉了：照樣算問過
    if (r.ok) h.spent();
    if (gone) return;
    if (!r.ok) {
      // 斷線（沒有狀態碼）、上一次的還在想：伺服器可能已經收了，留著代碼，再問一次不會多收
      if (r.status !== undefined && r.status !== 409) token = '';
      bad = r.message;
      step = was;
      return draw('.pa-text');
    }
    token = '';
    if (r.data.draft) {
      // 放進規劃之後可以接著問
      h.turns.splice(0, h.turns.length, { q: question, a: r.data.answer, items: [] });
      return h.drafted({ plan: r.data.draft, answer: r.data.answer, left: r.data.left });
    }
    got = r.data;
    lines = got.items.map((it) => it.edits.map((e) => editLine(p, e)));
    h.turns.push({ q: question, a: got.answer, items: got.items.map((it, i) => ({ text: adviceText(it, lines[i]), put: false })) });
    h.turns.splice(0, h.turns.length - PAST_MAX);
    kept = '';
    use = new Set();
    finding = null;
    spots = new Map(got.items.flatMap((it, i) => it.edits.flatMap((e, j): Array<[string, Found]> => (needsSpot(e) ? [[`${i}.${j}`, { k: `${i}.${j}`, e, state: 'wait', at: null }]] : []))));
    step = 'answer';
    draw();
    void findAll();
  }
  const lostText = (left: number[]): string => `放不進去的：${left.map((i) => got!.items[i].why || `第 ${i + 1} 項`).join('、')}（那天滿 ${PLAN_DAY_STOPS} 站，或那一站剛才已經改掉了）`;
  /** 勾的放進去了（放不進去的不算） */
  const markPut = (left: number[]): void => {
    for (const i of use) if (!left.includes(i)) turn()!.items[i].put = true;
  };
  /** 正在改了：剛才缺什麼的紅字拿掉 */
  function clearBad(): void {
    bad = '';
    root.querySelector('.ps-bad')?.remove();
  }
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLTextAreaElement;
    if (t.classList.contains('pa-text')) wrote(t.value);
  });
  /** 打的字裡寫了幾天，下面跟著選好 */
  function wrote(v: string): void {
    clearBad();
    kept = v;
    const n = daysIn(v);
    if (!blank || ownDays || !n || n === days) return;
    days = n;
    root.querySelector<HTMLSelectElement>('.pa-days')!.value = String(n);
  }
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.classList.contains('pa-days')) {
      clearBad();
      days = Number(t.value);
      ownDays = days > 0;
      return;
    }
    if (t.classList.contains('pa-start')) {
      start = t.value;
      return;
    }
    if (t.dataset.use === undefined) return;
    if (t.checked) use.add(Number(t.dataset.use));
    else use.delete(Number(t.dataset.use));
    sync();
  });
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-a]');
    if (!b) return;
    const act = b.dataset.a;
    if (act === 'cancel') h.done(null);
    else if (act === 'last' && h.last) h.drafted(h.last);
    else if (act === 'add') {
      const t = root.querySelector<HTMLTextAreaElement>('.pa-text')!;
      const add = b.textContent ?? '';
      if (!t.value.includes(add)) t.value = [t.value.trim().replace(/[，,、]$/, ''), add].filter(Boolean).join('，').slice(0, ASK_MAX);
      wrote(t.value);
      t.focus({ preventScroll: true });
    }
    else if (act === 'eg') {
      const t = root.querySelector<HTMLTextAreaElement>('.pa-text')!;
      t.value = b.textContent ?? '';
      wrote(t.value);
      t.focus({ preventScroll: true });
    } else if (act === 'ask') void ask();
    else if (act === 'again') {
      step = 'write';
      kept = bad = token = '';
      h.turns.length = 0;
      got = null;
      spots = new Map();
      draw('.pa-text');
    } else if (act === 'all') {
      const can = got!.items.map((_, i) => i).filter(ready);
      use = can.every((i) => use.has(i)) ? new Set() : new Set(can);
      sync();
    } else if (act === 'find') {
      const f = spots.get(b.closest<HTMLElement>('[data-k]')!.dataset.k!)!;
      const was = finding === null ? undefined : spots.get(finding);
      finding = finding === f.k ? null : f.k;
      if (was && was !== f) paint(was);
      paint(f);
      if (finding) wireFind(f);
    } else if (act === 'go' && use.size > 0) {
      const r = applyAdvice(h.plan(), got!.items, use, (i, j) => spotOf(i, j)?.at ?? null);
      markPut(r.left);
      h.done({ plan: r.plan, text: [r.done > 0 ? `改了 ${r.done} 項，看過沒問題再按「儲存」` : '', r.left.length > 0 ? lostText(r.left) : ''].filter(Boolean).join('。') });
    }
  });

  h.sheet.replaceChildren(root);
  draw('.pa-text');
  return {
    stop: () => {
      gone = true;
    },
  };
}
