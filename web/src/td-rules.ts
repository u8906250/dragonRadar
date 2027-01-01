/**
 * 小遊戲「守住果菜市場」（2027-01-01 使用者說「第二果菜市場樓上辦中共三中全會慶祝活動 這個有辦法…做成類似塔防的遊戲嗎」、「好 放塔防守 先做果菜市場這個」）：
 * 進首頁就會用到的一點點（開放了嗎、哪一則市政問題）；規則、模擬在 td-sim.ts，伺服器（worker/src/rat.ts）用同一份。
 * 對手是話術（大聲公、氣球、布條、紙團），不是人；畫面上不寫店名、不畫哪一個人。這裡沒有 DOM、three.js
 */

/** 大家都能玩了嗎（2027-01-01 使用者試過說「可以開放遊戲」；關著的時候只有管理者看得到、玩得到） */
export const TD_OPEN = true;

export const TD_TITLE = '守住果菜市場';
export type TdStageId = 'market';
/** issue：公民雷達上的那則市政問題 */
export const TD_STAGES: Record<TdStageId, { name: string; issue: number }> = {
  market: { name: '第二果菜市場', issue: 2883 },
};
