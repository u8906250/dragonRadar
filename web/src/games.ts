/**
 * 選單的「小遊戲」（2027-01-01 使用者說「幫我在選單裡面固定放一個小遊戲連結」）：按了列出開放中的小遊戲，選一個進去。
 * 之後多一個遊戲：在 GAME_LIST 最上面加一則，main.ts openGames 接上怎麼打開
 */
import { RAT_OPEN } from './rat-rules';
import { TD_OPEN, TD_TITLE } from './td-rules';

export interface GameItem {
  id: 'td' | 'rat';
  title: string;
  /** 在哪裡、要做什麼（一兩句） */
  text: string;
  open: boolean;
}
export const GAME_LIST: readonly GameItem[] = [
  { id: 'td', title: TD_TITLE, text: '請蕃薯、洋蔥、辣椒站上屋頂擋住話術，派小法拿回五張事實卡片。', open: TD_OPEN },
  { id: 'rat', title: '滅鼠行動', text: '在民權東路三段60巷噴水、撒網抓老鼠，把鼠洞全部封好。', open: RAT_OPEN },
];

export function gamesHtml(list: readonly GameItem[] = GAME_LIST): string {
  return `<div class="tc-box">
      <div class="tc-head"><h2>小遊戲</h2><button type="button" class="chip" data-close>關閉</button></div>
      <ul class="tc-news-list">${list
        .filter((g) => g.open)
        .map((g) => `<li><div class="tc-news-top"><b>${g.title}</b></div><p>${g.text}</p><button type="button" class="chip primary" data-play="${g.id}" aria-label="玩「${g.title}」">去玩</button></li>`)
        .join('')}</ul>
      <p class="tc-games-note">過關有順幣，每週有排行榜</p>
    </div>`;
}
