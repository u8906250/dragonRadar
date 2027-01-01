/** 小遊戲的排行榜（滅鼠行動、守住果菜市場共用；樣式 .rg-board） */
import { PRIZE_PLAYERS, PRIZES, type RatBoard, type RatRow } from './rat-rules';

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 排行榜：這週、全部 */
export function boardHtml(b: RatBoard | null, tab: 'week' | 'all', msg = ''): string {
  const rows = b?.[tab] ?? [];
  const row = (r: RatRow): string => `<li class="${r.me ? 'me' : ''}"><i class="r${r.rank}">${r.rank}</i><span>${r.name ? esc(r.name) : '沒取名字的玩家'}${r.me ? '（你）' : ''}</span><b>${r.score.toLocaleString()}</b></li>`;
  const ends = b ? new Date((b.ends + 8 * 3600) * 1000) : null;
  return `<div class="rg-board">
    <div class="rg-tabs" role="tablist"><button type="button" role="tab" data-tab="week" aria-selected="${tab === 'week'}">這週排行</button><button type="button" role="tab" data-tab="all" aria-selected="${tab === 'all'}">歷來最高</button></div>
    ${rows.length ? `<ol>${rows.map(row).join('')}</ol>` : `<p class="rg-none">${msg || (b ? '還沒有人上榜，第一名等你' : '排行榜讀取中…')}</p>`}
    ${b && tab === 'week' && ends ? `<small>${ends.getUTCMonth() + 1}/${ends.getUTCDate()}（一）0 點結算，前三名 ${PRIZES.join('、')} 枚順幣：要登入帳號，那週滿 ${PRIZE_PLAYERS} 個人玩過才發${b.account ? '' : '。在選單的「帳號」登入、取暱稱，名字就會出現在這裡'}</small>` : ''}
  </div>`;
}
