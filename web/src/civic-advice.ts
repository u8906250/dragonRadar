/**
 * 市政小幫手的建議（2026-12-22 使用者說「可以詢問 市政小幫手 有什麼建議」，選了：自己打問題、大家都看得到、一次 1 枚順幣）：
 * 公民雷達的卡片、3D 的市政問題卡片下面列出大家問過的建議（worker/src/civicAdvice.ts），可以評分（1～5 顆星，自己問的不能評），
 * 管理員採用、不採用、刪掉；採用別人問的給那個人 100 枚順幣（使用者說「被管理員選擇的解決方法 可以提供獎勵 例如100枚順幣」）。
 * 問建議只在 3D 裡問（2026-12-22 使用者說的）：3D 的卡片按「問小幫手」打開小幫手的面板；雷達的卡片按「到 3D 問小幫手」進 3D、打開面板（onAsk）
 */
import { ADOPT_COINS, ADVICE_COINS, decideCivicAdvice, fetchCivicAdvice, rateCivicAdvice, removeCivicAdvice, type CivicAdvice } from './api';

export interface AdviceOpts {
  issue: number;
  /** 管理員的 token（全部都看得到、不用順幣、可以採用） */
  token?: string;
  /** 結案的：只看、不能問 */
  closed?: boolean;
  /** 按「問小幫手」：3D 打開小幫手的面板，雷達進 3D 再打開（沒給就不能問） */
  onAsk?: () => void;
  /** 按鈕上寫什麼（沒給是「問小幫手（1 枚順幣）」） */
  askLabel?: string;
  /** 3D：蓋得出來的建議按「照這個蓋」，請小幫手蓋成提案 */
  onBuild?: (text: string) => void;
  msg(text: string): void;
}
export interface AdviceBox {
  /** 重新讀（3D 的面板問完） */
  refresh(): Promise<void>;
}

/** 先列幾個（其他按「看全部」） */
const SHOW = 3;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 卡片重畫（雷達的卡片隔一陣子會重寫）不要閃 */
const cache = new Map<number, CivicAdvice[]>();
/** 評分、管理員按的錯誤（重畫後還在） */
const errors = new Map<number, string>();

export function mountAdvice(box: HTMLElement, o: AdviceOpts): AdviceBox {
  const admin = !!o.token;
  let all = false;
  let acting = false;
  let timer = 0;
  const list = (): CivicAdvice[] => cache.get(o.issue) ?? [];
  // 採用的在前，其他照伺服器的順序（新的在前）
  const ordered = (): CivicAdvice[] => [...list()].sort((x, y) => Number(y.decision === 'adopted') - Number(x.decision === 'adopted'));

  function one(a: CivicAdvice): string {
    const tag =
      a.decision === 'adopted'
        ? `<span class="ca-tag good">已採用${a.mine && !admin ? `・你拿到 ${ADOPT_COINS} 枚順幣` : ''}</span>`
        : a.decision === 'rejected'
          ? '<span class="ca-tag">不採用</span>'
          : a.status === 'done' && !a.public
            ? '<span class="ca-tag">只有你看得到</span>'
            : '';
    const points = a.items.length
      ? `<ol class="ca-points">${a.items
          .map(
            (i, k) =>
              `<li><b>${esc(i.title)}</b><span>${esc(i.detail)}</span>${o.onBuild && i.build && !o.closed ? `<button type="button" class="chip ca-build" data-ca-build="${a.id}:${k}">照這個蓋</button>` : ''}</li>`,
          )
          .join('')}</ol>`
      : '';
    const rateable = a.status === 'done' && a.public && a.decision !== 'rejected';
    const my = a.myStars ?? 0;
    const rate = rateable
      ? `<div class="ca-rate">${a.mine ? '' : `<span class="ca-stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-ca-star="${a.id}:${n}" class="${n <= my ? 'on' : ''}" aria-label="${n} 顆星">★</button>`).join('')}</span>`}<small>${
          a.votes ? `平均 ${a.stars} 顆星（${a.votes} 人評）` : '還沒有人評分'
        }${a.mine ? '' : my ? `・你給 ${my} 顆` : ''}</small></div>`
      : '';
    const adm =
      admin && a.status === 'done'
        ? `<div class="ca-admin"><button type="button" class="chip" data-ca-decide="${a.id}:adopted">${a.decision === 'adopted' ? '取消採用' : '採用'}</button><button type="button" class="chip" data-ca-decide="${a.id}:rejected">${
            a.decision === 'rejected' ? '取消不採用' : '不採用'
          }</button><button type="button" class="chip" data-ca-del="${a.id}">刪除</button><small>${a.asked ? '別人用順幣問的' : '管理員問的'}${a.usd !== undefined ? `・US$${a.usd.toFixed(2)}` : ''}</small></div>`
        : '';
    return `<li class="ca-one${a.decision === 'adopted' ? ' adopted' : ''}"><p class="ca-q">「${esc(a.question)}」${tag}</p>${
      a.status === 'think' ? '<p class="ca-think">小幫手在想…</p>' : ''
    }${points}${a.note ? `<p class="ca-note">${esc(a.note)}</p>` : ''}${rate}${adm}</li>`;
  }

  function askHtml(): string {
    if (o.closed || !o.onAsk) return '';
    return `<div class="ca-ask-row"><button type="button" class="chip primary" data-ca-panel>${esc(o.askLabel ?? `問小幫手${admin ? '' : `（${ADVICE_COINS} 枚順幣）`}`)}</button></div>`;
  }

  function draw(): void {
    if (!box.isConnected) return;
    const items = ordered();
    const shown = all ? items : items.slice(0, SHOW);
    const err = errors.get(o.issue);
    box.innerHTML = `<div class="civic-advice"><p class="ca-head">小幫手的建議${items.length ? `（${items.length}）` : ''}</p>${
      items.length
        ? `<ul class="ca-list">${shown.map(one).join('')}</ul>${items.length > shown.length ? `<button type="button" class="chip ca-more" data-ca-more>看全部 ${items.length} 個</button>` : ''}`
        : `<p class="ca-empty">${o.closed || !o.onAsk ? '沒有人問過。' : '還沒有人問過。在 3D 裡問市政小幫手有什麼辦法，他會讀過這則問題、原貼文和後續進度再用文字回答。'}</p>`
    }${askHtml()}${err ? `<p class="ca-error" role="status">${esc(err)}</p>` : ''}</div>`;
    for (const b of box.querySelectorAll<HTMLButtonElement>('[data-ca-star], [data-ca-decide], [data-ca-del]')) b.disabled = acting;
  }

  async function refresh(): Promise<void> {
    const got = await fetchCivicAdvice(o.issue, o.token);
    cache.set(o.issue, got);
    draw();
    // 還在想的（3D 的面板剛問的、網頁關掉又打開的）：過幾秒再讀
    window.clearTimeout(timer);
    if (box.isConnected && got.some((a) => a.status === 'think')) timer = window.setTimeout(() => void refresh(), 5000);
  }

  async function act(f: () => Promise<unknown>): Promise<void> {
    if (acting) return;
    acting = true;
    errors.delete(o.issue);
    draw();
    try {
      await f();
    } catch (e) {
      errors.set(o.issue, (e as Error).message);
    }
    acting = false;
    draw();
  }

  box.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t) return;
    const pair = (v: string | undefined): [number, string] => {
      const [id, x] = (v ?? '').split(':');
      return [Number(id), x];
    };
    if (t.dataset.caMore !== undefined) {
      all = true;
      draw();
    } else if (t.dataset.caPanel !== undefined) o.onAsk?.();
    else if (t.dataset.caBuild) {
      const [id, k] = pair(t.dataset.caBuild);
      const i = list().find((a) => a.id === id)?.items[Number(k)];
      if (i) o.onBuild?.(`${i.title}：${i.detail}`);
    } else if (t.dataset.caStar) {
      const [id, n] = pair(t.dataset.caStar);
      void act(async () => {
        const a = await rateCivicAdvice(id, Number(n));
        cache.set(o.issue, list().map((x) => (x.id === id ? a : x)));
      });
    } else if (t.dataset.caDecide && o.token) {
      const [id, d] = pair(t.dataset.caDecide);
      const a = list().find((x) => x.id === id);
      if (!a) return;
      const to = a.decision === d ? null : (d as 'adopted' | 'rejected');
      if (to && !window.confirm(`${to === 'adopted' ? `採用這個建議？${a.asked ? `問的人會拿到 ${ADOPT_COINS} 枚順幣（只給一次，取消採用不會收回）。` : ''}` : '不採用這個建議？不採用的只剩問的人和管理員看得到。'}`)) return;
      const token = o.token;
      void act(async () => {
        const got = await decideCivicAdvice(token, id, to);
        if (got) o.msg(`採用了，給問的人 ${got} 枚順幣`);
        await refresh();
      });
    } else if (t.dataset.caDel && o.token) {
      const id = Number(t.dataset.caDel);
      if (!window.confirm('刪掉這個建議？')) return;
      const token = o.token;
      void act(async () => {
        await removeCivicAdvice(token, id);
        await refresh();
      });
    }
  });
  draw();
  void refresh();
  return { refresh };
}
