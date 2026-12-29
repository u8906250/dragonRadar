import { describe, expect, it } from 'vitest';
import { bagItems, CARD_DEFS } from '../src/cards';

describe('道具欄列哪些道具（2026-12-24 使用者說「一開始沒有順幣的時候也要顯示0枚」）', () => {
  it('一枚順幣都沒有：列 0 枚；有的照數量，只列一次', () => {
    expect(bagItems([])).toEqual([{ item: 'coin', count: 0 }]);
    expect(bagItems([{ item: 'jerky', count: 3 }])).toEqual([{ item: 'coin', count: 0 }, { item: 'jerky', count: 3 }]);
    expect(bagItems([{ item: 'coin', count: 7 }, { item: 'jerky', count: 3 }])).toEqual([{ item: 'coin', count: 7 }, { item: 'jerky', count: 3 }]);
  });
  it('不認得的道具不列', () => {
    expect(bagItems([{ item: 'later', count: 2 }])).toEqual([{ item: 'coin', count: 0 }]);
  });
});

describe('卡冊有哪些卡', () => {
  it('編號照順序、代號不重複，每張都有圖和提示', () => {
    expect(CARD_DEFS.map((d) => d.no)).toEqual(CARD_DEFS.map((_, i) => i + 1));
    expect(CARD_DEFS.map((d) => d.id)).toEqual(['xiaofa', 'jerky', 'mayor', 'rat', 'tower101', 'leash']);
    for (const d of CARD_DEFS) expect([d.img, d.hints.length > 0]).toEqual([expect.stringMatching(new RegExp(`cards/${d.id}\\.webp$`)), true]);
  });
});
