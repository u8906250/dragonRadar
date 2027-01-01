import { describe, expect, it } from 'vitest';
import { GAME_LIST, gamesHtml } from '../src/games';

describe('選單的小遊戲', () => {
  it('開放中的都列出來，沒開放的不列', () => {
    const html = gamesHtml();
    for (const g of GAME_LIST.filter((x) => x.open)) expect(html).toContain(`data-play="${g.id}"`);
    expect(html).toContain('守住果菜市場');
    expect(html).toContain('滅鼠行動');
    expect(gamesHtml(GAME_LIST.map((g) => ({ ...g, open: g.id === 'rat' })))).not.toContain('data-play="td"');
  });
});
