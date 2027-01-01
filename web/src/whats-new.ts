/**
 * 新功能（2026-12-29 使用者說「新增新功能通知 例如新增遊戲 在進入首頁後顯示未讀取」）：
 * 進首頁時「⋯」和選單的「新功能」掛著還沒看的有幾則，第一次看到的那則跳一次橫幅；點開是清單，打開就算看過（記在這個瀏覽器）。
 * 之後上線大家用得到的新功能，在 NEWS 最上面加一則（id 不要重複、不要改）。
 */
export interface NewsItem {
  id: string;
  /** 上線的日期（台灣，YYYY-MM-DD） */
  date: string;
  title: string;
  text: string;
  /** 按了直接過去 */
  go?: { to: 'rat' | 'td' | '3d' | 'plan' | 'album'; label: string };
}

export const NEWS: readonly NewsItem[] = [
  { id: 'td-market', date: '2027-01-01', title: '小遊戲「守住果菜市場」', text: '請蕃薯、洋蔥、辣椒站上屋頂，擋住往第二果菜市場來的話術，再派小法把事實卡片拿回來。第一次過關有 3 枚順幣，每週有排行榜。', go: { to: 'td', label: '去玩' } },
  { id: 'plan-ask-more', date: '2027-01-01', title: '問 AI 可以接著問', text: 'AI 看完行程後，可以接著說「第二個換近一點的」「那第三天呢」，不用從頭講一次。一次一樣 1 枚順幣。', go: { to: 'plan', label: '排行程' } },
  { id: 'plan-gifts', date: '2026-12-29', title: '行程可以列伴手禮', text: '在規劃行程裡寫下想買什麼、去哪買，到了當地按一下就打開地圖，買到了打勾。貼上 Threads 貼文，AI 會讀文字和照片、幫你抓重點。', go: { to: 'plan', label: '排行程' } },
  { id: 'leash', date: '2026-12-29', title: '牽著小法散步', text: '在汪星的 3D 餵小法一根雞肉乾、帶牠走出國館，出門 5 次就會拿到一條綠色的牽繩和一張收集卡。之後點小法就能扣上牽繩，不會用完。牽著牠開飛船，牠也會跳上去一起飛。' },
  { id: 'woof-fly', date: '2026-12-29', title: '在汪星開自己的飛船', text: '到汪星的 3D 點建造小幫手，請他蓋一台「可以駕駛的飛船」（一次 10 枚順幣）。蓋好走過去按「駕駛」，就能飛在汪星的台北上空，之後怎麼開都不用順幣。' },
  { id: 'cards-4-5', date: '2026-12-29', title: '兩張新的收集卡', text: '一張在「滅鼠行動」，過關就拿得到；另一張在 3D 台北很高很高的地方。拿到的卡收在選單「收藏」的卡冊。', go: { to: 'album', label: '看卡冊' } },
  { id: 'rat', date: '2026-12-29', title: '小遊戲「滅鼠行動」', text: '在民權東路三段60巷噴水、撒網抓老鼠，把鼠洞全部封好才過關。第一次過關有 3 枚順幣，每週還有排行榜。', go: { to: 'rat', label: '去玩' } },
  { id: '3d-zhongshan', date: '2026-12-28', title: '3D 走得到中山區', text: '行天宮、中山站、圓山大飯店、大直、美麗華都走得到，懶得走可以在馬路邊叫車。', go: { to: '3d', label: '走進 3D' } },
  { id: 'plan-ask', date: '2026-12-28', title: '排行程可以問 AI', text: '說想去哪裡、喜歡什麼、幾天，AI 排出草稿給你挑；排好的行程也可以用一句話請它改。一次 1 枚順幣。', go: { to: 'plan', label: '排行程' } },
  { id: 'plan-tools', date: '2026-12-24', title: '行程可以播放、匯出 PDF', text: '在地圖上照順序播放一整天，也可以匯出 PDF，或貼上別人寫好的文字變成行程。', go: { to: 'plan', label: '排行程' } },
];

export const LS_NEWS = 'dr.news';
/** 這個功能上線以前的不算沒看過（不要一打開就一堆紅點） */
const SINCE = '2026-12-29';

interface Seen {
  read: string[];
  told: string[];
}
function parse(raw: string | null): Seen | null {
  try {
    const j = JSON.parse(raw ?? 'null') as Partial<Seen> | null;
    const ids = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
    return j && typeof j === 'object' && !Array.isArray(j) ? { read: ids(j.read), told: ids(j.told) } : null;
  } catch {
    return null;
  }
}
/** 看過哪些、橫幅跳過哪些；第一次來的人什麼都是新的，全部當看過 */
export function readNews(raw: string | null, firstVisit: boolean, list: readonly NewsItem[] = NEWS): Seen {
  const old = list.filter((n) => firstVisit || n.date < SINCE).map((n) => n.id);
  return parse(raw) ?? { read: old, told: old };
}
export const unreadNews = (s: Seen, list: readonly NewsItem[] = NEWS): NewsItem[] => list.filter((n) => !s.read.includes(n.id));
/** 還沒跳過橫幅的 */
export const untoldNews = (s: Seen, list: readonly NewsItem[] = NEWS): NewsItem[] => unreadNews(s, list).filter((n) => !s.told.includes(n.id));

export const newsBanner = (items: readonly NewsItem[]): string => (items.length === 1 ? `新功能：${items[0].title}，點這裡看` : `有 ${items.length} 個新功能還沒看，點這裡看`);

/** 12/29 */
const dayText = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** 清單；unread 的標「新」 */
export function newsHtml(unread: readonly string[], list: readonly NewsItem[] = NEWS): string {
  return `<div class="tc-box">
      <div class="tc-head"><h2>新功能</h2><button type="button" class="chip" data-close>關閉</button></div>
      <ul class="tc-news-list">${list
        .map(
          (n) => `<li><div class="tc-news-top"><time datetime="${n.date}">${dayText(n.date)}</time>${unread.includes(n.id) ? '<i>新</i>' : ''}<b>${n.title}</b></div><p>${n.text}</p>${n.go ? `<button type="button" class="chip" data-news-go="${n.go.to}">${n.go.label}</button>` : ''}</li>`,
        )
        .join('')}</ul>
    </div>`;
}
