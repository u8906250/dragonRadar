/**
 * 貼上文字變成行程的畫面（2026-12-24 使用者說四個功能都做）：貼文字 → AI 讀成每天每一站 → 一站一站找位置 → 看過、改位置 → 放進規劃（還沒儲存）。
 * 「問 AI」從零排的草稿也用這個畫面看（from，plan-ask.ts，2026-12-28）。
 * 讀文字在 worker/src/planText.ts，找位置、合併在 plan-locate.ts；plan-sheet.ts 用
 */
import { readPlanText, searchPlaces } from './api';
import { loadLocal } from './find';
import type { LatLng } from './geo';
import { createFinder, type Finder, mergeText, type Placed, type TextPlan } from './plan-locate';
import { type PickedPlace, wirePlaceSearch } from './place-search';
import type { AiDraft } from './plan-ask';
import { sameTrip, swapText, textToPlan } from './plan-text';
import { dateOfDay, dayColor, type PlanBody, PLAN_DAY_STOPS, spanText, stopsOfDay } from './plans';

/** 交給 AI 讀的最多 6,000 字（伺服器會說）；匯出的文字直接讀，可以比較長 */
const TEXT_MAX = 40_000;
/** 一次要查三、四十個地方：慢慢問，免得佔滿大家每分鐘的次數；說太多次就等一下再問一次 */
const ASK_GAP_MS = 1300;
const BUSY_MS = 30_000;
/** AI 從零排的，離那天那一區這麼近才放心（公里） */
const AREA_KM = 25;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface PasteHooks {
  sheet: HTMLElement;
  plan: () => PlanBody;
  center: () => LatLng;
  sights: (q: string, max: number) => PickedPlace[];
  types: () => Array<{ key: string; label: string }>;
  /** AI 從零排的草稿：不用貼文字，直接看；back 是回去重新排 */
  from?: AiDraft & { back: () => void };
  /** 放進去了（還沒儲存）；null 是不要了 */
  done: (r: { plan: PlanBody; text: string } | null) => void;
}
export interface Paste {
  stop: () => void;
}
interface Item extends Placed {
  k: number;
  state: 'wait' | 'ok' | 'none';
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
/** 關掉再打開，打的字還在 */
let kept = '';

export function createPaste(h: PasteHooks): Paste {
  // 事件掛在自己的這一層，面板換掉就跟著不見
  const root = document.createElement('div');
  root.style.display = 'contents';
  let step: 'write' | 'read' | 'check' = 'write';
  let bad = '';
  let text: TextPlan | null = null;
  let items: Item[] = [];
  let use = new Set<number>();
  /** 匯出的文字貼回同一個行程：勾了的那幾天換掉，不是再加一份 */
  let swap = false;
  let finder: Finder | null = null;
  /** 正在幫哪一站找位置 */
  let finding: number | null = null;
  let gone = false;
  let busy = false;

  const { from } = h;
  const head = `<div class="sheet-head"><strong>${from ? 'AI 排的草稿' : '貼上文字變成行程'}</strong><button type="button" class="chip" data-p="cancel">取消</button></div>`;
  const waiting = (): number => items.filter((x) => x.state === 'wait').length;
  const has = (d: number): number => stopsOfDay(h.plan().stops, d).length;
  const picked = (): Item[] => items.filter((x) => use.has(x.day));

  function rowHtml(x: Item): string {
    const where = x.state === 'wait' ? '找位置中…' : !x.at ? '還沒有位置' : x.at.unsure ? `請看一下對不對${x.at.place ? `：${x.at.place}` : ''}` : x.at.place || '找到位置了';
    const sub = [x.stay ? `停留 ${spanText(x.stay)}` : '', x.what].filter(Boolean).join('・');
    return `<div class="pt-line"><span class="ps-text"><b>${x.time ? `<time>${x.time}</time>` : ''}${esc(x.name)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}<small class="pt-where">${esc(where)}</small></span>
      ${x.state === 'wait' ? '' : `<button type="button" class="chip small" data-p="find" aria-expanded="${finding === x.k}">${x.at ? '改位置' : '找位置'}</button>`}<button type="button" class="chip small" data-p="drop" aria-label="不要${esc(x.name)}">✕</button></div>
      ${finding === x.k ? `<div class="pt-find"><input type="text" enterkeyhint="search" autocomplete="off" aria-label="找${esc(x.name)}的位置" placeholder="名稱、地址，或貼 Google 地圖連結" value="${esc(x.find[0] ?? x.name)}"><ul class="place-hits" hidden></ul></div>` : ''}`;
  }
  const rowClass = (x: Item): string => `pt-row${x.state === 'none' ? ' none' : x.at?.unsure ? ' unsure' : ''}`;
  function sumText(): string {
    const list = picked();
    const left = waiting();
    if (left > 0) return `找位置 ${items.length - left}/${items.length}…${busy ? '現在查的人比較多，等半分鐘再繼續' : ''}`;
    const no = list.filter((x) => !x.at).length;
    const over = [...use].filter((d) => (swap ? 0 : has(d)) + list.filter((x) => x.day === d && x.at).length > PLAN_DAY_STOPS);
    return [
      `${from ? '排了' : '讀到'} ${text!.days} 天、${items.length} 站`,
      no === 0 ? '都有位置了' : from ? `${no} 站在地圖上找不到，可能名稱不對或沒有這個地方：按「找位置」，或按 ✕ 不要；沒處理的會寫進當天的備註` : `${no} 站沒有位置：按「找位置」，不找的會寫進當天的備註`,
      over.length > 0 ? `第 ${over.join('、')} 天超過 ${PLAN_DAY_STOPS} 站，放不下的也寫進備註` : '',
      finder?.stopped() ?? '',
    ]
      .filter(Boolean)
      .join('。');
  }
  const goText = (): string => `放進規劃（${picked().filter((x) => x.at).length} 站）`;
  const goOff = (): boolean => waiting() > 0 || (picked().length === 0 && has(1) > 0);

  function checkHtml(): string {
    const t = text!;
    const start = h.plan().startDate ?? t.startDate;
    const more = [t.todos.length > 0 ? `待辦 ${t.todos.length} 件` : '', t.gifts?.length ? `伴手禮 ${t.gifts.length} 樣` : '', t.note ? '整個行程的備註' : '', t.dayNotes.some(Boolean) ? '每天的備註' : ''].filter(Boolean);
    return `${head}<div class="sheet-body ps-edit">
      ${from ? `<p class="ps-about pa-answer">${esc(from.answer)}</p>` : ''}
      <p class="pt-sum" role="status">${esc(sumText())}</p>
      ${more.length > 0 ? `<p class="muted sheet-note small">一起放進去：${more.join('、')}。</p>` : ''}
      ${Array.from({ length: t.days }, (_, i) => i + 1)
        .map((d) => {
          const list = items.filter((x) => x.day === d);
          if (list.length === 0) return '';
          return `<label class="pt-day"><input type="checkbox" data-p-day="${d}"${use.has(d) ? ' checked' : ''}><i style="background:${dayColor(d)}"></i><span>第 ${d} 天${start ? `<small>${dateOfDay(start, d)}</small>` : ''}${has(d) > 0 ? `<small>${swap ? `會換掉現在的 ${has(d)} 站` : `這天已經有 ${has(d)} 站`}</small>` : ''}</span></label>
            <ul class="pt-list${use.has(d) ? '' : ' off'}">${list.map((x) => `<li class="${rowClass(x)}" data-k="${x.k}">${rowHtml(x)}</li>`).join('')}</ul>`;
        })
        .join('')}
      <div class="sheet-actions"><button type="button" class="btn primary" data-p="go"${goOff() ? ' disabled' : ''}>${goText()}</button><button type="button" class="btn" data-p="back">${from ? '重新排' : '回去改文字'}</button></div>
      <p class="muted sheet-note small">放進去後還可以一站一站改${from ? '，也可以再按「問 AI」請它檢查' : ''}，按「儲存」才會存。${from ? `AI 沒有上網查，營業時間、公休、價格可能記錯，出發前請再確認。${from.left === undefined ? '' : `這個月的額度剩 ${from.left}%。`}` : ''}</p></div>`;
  }
  function draw(focus = ''): void {
    if (gone) return;
    const top = h.sheet.scrollTop;
    root.innerHTML =
      step === 'check'
        ? checkHtml()
        : `${head}<div class="sheet-body ps-edit">
      <label>行程的文字<textarea class="pt-text" rows="12" maxlength="${TEXT_MAX}" placeholder="例如：&#10;Day 1 1/3（日）&#10;16:00 抵達清邁機場&#10;17:45 帕辛寺，從飯店走路 10 分鐘"${step === 'read' ? ' disabled' : ''}>${esc(kept)}</textarea></label>
      ${bad ? `<p class="ps-bad" role="alert">${esc(bad)}</p>` : ''}
      <div class="sheet-actions"><button type="button" class="btn primary" data-p="read"${step === 'read' ? ' disabled' : ''}>${step === 'read' ? '讀取中，大約半分鐘…' : '讀出行程'}</button></div>
      <p class="muted sheet-note small">文字會交給 AI（Claude）讀，不會存下來；訂位代號、電話、證件號碼請先刪掉。「匯出文字」複製的直接讀，不經過 AI。</p></div>`;
    h.sheet.scrollTop = top;
    if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    wireFind();
  }
  /** 只換一站、上面的那一行：別站正在打的字不會不見 */
  function paint(x: Item): void {
    const li = root.querySelector<HTMLElement>(`[data-k="${x.k}"]`);
    if (li) {
      li.className = rowClass(x);
      li.innerHTML = rowHtml(x);
    }
    paintSum();
  }
  function paintSum(): void {
    const sum = root.querySelector('.pt-sum');
    if (sum) sum.textContent = sumText();
    const go = root.querySelector<HTMLButtonElement>('[data-p="go"]');
    if (go) {
      go.textContent = goText();
      go.disabled = goOff();
    }
  }
  function wireFind(): void {
    const x = items.find((i) => i.k === finding);
    const box = root.querySelector('.pt-find');
    if (!x || !box) return;
    const input = box.querySelector('input')!;
    wirePlaceSearch({
      input,
      list: box.querySelector('ul')!,
      near: () => near(x.day),
      sights: h.sights,
      pick: (p) => {
        // 同一個地方的（每天都回的飯店）一起換
        const same = items.filter((i) => i === x || (i.name === x.name && !i.at));
        for (const i of same) Object.assign(i, { at: { lat: p.lat, lng: p.lng, place: p.place === p.name ? '' : p.place }, state: 'ok' });
        finding = null;
        same.forEach(paint);
        root.querySelector<HTMLElement>(`[data-k="${x.k}"] [data-p="find"]`)?.focus({ preventScroll: true });
      },
    });
    input.focus({ preventScroll: true });
    input.select();
    // 打開就先列出像的，不用再打一次
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  let asked = 0;
  let waited = false;
  const search: typeof searchPlaces = async (q, at) => {
    const rest = asked + ASK_GAP_MS - Date.now();
    if (rest > 0) await sleep(rest);
    asked = Date.now();
    const r = await searchPlaces(q, at);
    if (r.ok || r.status !== 429 || waited || gone) return r;
    waited = busy = true;
    paintSum();
    await sleep(BUSY_MS);
    busy = false;
    if (gone) return r;
    paintSum();
    return searchPlaces(q, at);
  };
  const near = (d: number): LatLng => text?.near[d - 1] ?? h.center();

  async function read(): Promise<void> {
    bad = '';
    step = 'read';
    draw();
    // 從這裡匯出的文字：直接讀，不用 AI
    const own = textToPlan(kept, h.types());
    const r = own ? { ok: true as const, data: own } : await readPlanText(kept);
    if (gone) return;
    if (!r.ok) {
      step = 'write';
      bad = r.message;
      draw('.pt-text');
      return;
    }
    await check(r.data, own);
  }
  /** 讀好了：列出每一站，一站一站找位置；own 是從這裡匯出的文字 */
  async function check(t: TextPlan, own: TextPlan | null): Promise<void> {
    text = t;
    items = text.stops.map((s, k) => ({ ...s, k, at: s.at ?? null, state: s.at ? 'ok' : 'wait' }));
    // 已經排了的那幾天先不勾，免得同一天放兩次
    swap = !!own && sameTrip(h.plan(), own);
    use = new Set(items.map((x) => x.day).filter((d) => swap || has(d) === 0));
    step = 'check';
    h.sheet.scrollTop = 0;
    draw();
    if (waiting() === 0) return;
    const data = await loadLocal();
    // AI 說得出那天在哪一區：遠一點的同名地點（大阪也有天龍寺）請使用者看一下
    const f = createFinder({ ...(from && { sureKm: AREA_KM }), data, near, known: (d) => !!text?.near[d - 1], have: h.plan().stops, search });
    finder = f;
    const mine = items;
    // 找到一半刪掉的站不會再輪到
    for (const x of [...mine]) {
      if (!mine.includes(x) || x.state !== 'wait') continue;
      const at = await f.find(x);
      // 關掉了、重讀了；使用者自己先選好了、刪掉了
      if (gone || items !== mine) return;
      if (x.state !== 'wait') continue;
      x.at = at;
      x.state = at ? 'ok' : 'none';
      paint(x);
    }
    paintSum();
  }

  root.addEventListener('input', (e) => {
    const t = e.target as HTMLTextAreaElement;
    if (t.classList.contains('pt-text')) kept = t.value;
  });
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const d = Number(t.dataset.pDay);
    if (!d) return;
    if (t.checked) use.add(d);
    else use.delete(d);
    t.closest('.pt-day')?.nextElementSibling?.classList.toggle('off', !t.checked);
    paintSum();
  });
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-p]');
    if (!b) return;
    const k = Number(b.closest<HTMLElement>('[data-k]')?.dataset.k);
    const x = items.find((i) => i.k === k);
    const act = b.dataset.p;
    if (act === 'cancel') h.done(null);
    else if (act === 'read') void read();
    else if (act === 'back' && from) from.back();
    else if (act === 'back') {
      step = 'write';
      items = [];
      finding = null;
      draw('.pt-text');
    } else if (act === 'drop' && x) {
      items.splice(items.indexOf(x), 1);
      b.closest('li')?.remove();
      paintSum();
    } else if (act === 'find' && x) {
      const was = items.find((i) => i.k === finding);
      finding = finding === x.k ? null : x.k;
      if (was && was !== x) paint(was);
      paint(x);
      wireFind();
    } else if (act === 'go' && text && !goOff()) {
      const r = (swap ? swapText : mergeText)(h.plan(), text, items, use);
      if (!from) kept = '';
      const said = [swap ? `換成文字裡的 ${r.added} 站，照片留著；看過沒問題再按「儲存」` : `放進 ${r.added} 站，看過沒問題再按「儲存」`, r.noted > 0 ? `${r.noted} 站沒有位置，寫在當天的備註` : '', r.lost.length > 0 ? `備註放不下的：${r.lost.join('、')}` : ''].filter(Boolean);
      h.done({ plan: r.plan, text: said.join('。') });
    }
  });

  h.sheet.replaceChildren(root);
  h.sheet.scrollTop = 0;
  if (from) void check(from.plan, null);
  else draw('.pt-text');
  return {
    stop: () => {
      gone = true;
    },
  };
}
