import { describe, expect, it } from 'vitest';
import { countPending, freshText, freshTotal, pendingKeys, readSeen } from '../src/admin-news';

describe('回報管理有幾則新的（2026-12-24 使用者說的）', () => {
  const p = { feedback: ['12', '9'], reviews: ['link-A.taipai@100'], supports: [], updates: [], wishes: ['9'] };

  it('第一次打開：還沒處理的都是新的，各區分開寫', () => {
    const list = countPending(p, readSeen(null));
    expect(freshTotal(list)).toBe(4);
    expect(list.map((c) => [c.key, c.n, c.fresh])).toEqual([['feedback', 2, 2], ['reviews', 1, 1], ['wishes', 1, 1]]);
    expect(freshText(list)).toBe('回報管理有 4 則新的（回報問題 2、待審核 1、許願 1），點這裡去看');
  });
  it('看過的不再算；同樣編號、不同區的分開算', () => {
    const seen = readSeen(JSON.stringify(pendingKeys({ feedback: ['9'], reviews: ['link-A.taipai@100'] })));
    const list = countPending(p, seen);
    expect(list.map((c) => [c.key, c.n, c.fresh])).toEqual([['feedback', 2, 1], ['reviews', 1, 0], ['wishes', 1, 1]]);
    expect(freshText(list)).toBe('回報管理有 2 則新的（回報問題 1、許願 1），點這裡去看');
    expect(freshText(countPending(p, new Set(pendingKeys(p))))).toBeNull();
  });
  it('同一則退回後又送來審核：算新的', () => {
    const seen = new Set(pendingKeys(p));
    expect(freshTotal(countPending({ reviews: ['link-A.taipai@200'] }, seen))).toBe(1);
  });
  it('存的壞掉、伺服器少給幾區：不出錯', () => {
    expect(readSeen('{oops').size).toBe(0);
    expect(readSeen('{"a":1}').size).toBe(0);
    expect(freshText(countPending({}, new Set()))).toBeNull();
  });
});
