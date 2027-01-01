/**
 * 「守住果菜市場」小法拿回來的五張事實卡片（2027-01-01）：只寫新聞寫了的，每張附出處；不寫店名、不寫哪一個人。
 * 查到 2026-12-30：沒有任何一則說這場活動已經認定違法；解散案是「已聲請、還沒辦法開會審理」。有新進度要改這裡
 */
export interface TdFact {
  q: string;
  a: string;
  from: string;
  url: string;
}
export const TD_FACTS: readonly TdFact[] = [
  { q: '發生了什麼事？', a: '2026 年 12 月 27 日，台北第二果菜市場樓上的宴會館，辦了「中國共產黨十一屆三中全會 48 週年」的紀念活動，同時辦「和平統一、一國兩制」論壇。', from: '自由時報 2026/12/30', url: 'https://news.ltn.com.tw/news/politics/breakingnews/5686951' },
  { q: '誰辦的？', a: '主辦的是中華統一促進黨（統促黨）。', from: '中央社 2026/12/30', url: 'https://www.cna.com.tw/news/aipl/202612300055.aspx' },
  { q: '場地誰在管？', a: '台北農產公司（北農）說，場地是委外經營的餐廳自己受理訂席，「北農並未參與活動規劃及安排」。', from: 'TVBS 2026/12/30', url: 'https://news.tvbs.com.tw/politics/4072632' },
  { q: '政府怎麼說？', a: '陸委會說「政府將依法瞭解是否有涉及違法情事」。到 12 月 30 日的報導，還沒有認定違法。', from: 'TVBS 2026/12/30', url: 'https://news.tvbs.com.tw/politics/4072632' },
  { q: '這個政黨會被解散嗎？', a: '內政部 2026 年 8 月 7 日已經向憲法法庭聲請解散統促黨；內政部次長說，因為大法官人數不足，還沒辦法開會審理。', from: '中央社 2026/12/30', url: 'https://www.cna.com.tw/news/aipl/202612300055.aspx' },
];
