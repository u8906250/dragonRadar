import { describe, expect, it } from 'vitest';
import { copyPostId, copyStore, COPY_STORE_TARGETS } from '../src/copyStore';

/** 只用到參數檢查的部分：資料庫被碰到就算失敗 */
const noDb = { DB: { prepare: () => { throw new Error('should not touch the database'); } } } as never;

describe('管理者把店家複製到其他雷達（2026-12-03）', () => {
  it('only copies into radars that have store types', () => {
    expect(COPY_STORE_TARGETS).toEqual(['taipai', 'dog', 'books', 'food', 'sights']);
    expect(copyPostId(123, 'dog')).toBe('copy-123.dog');
  });
  it('checks the radar and the type before reading anything', async () => {
    await expect(copyStore(noDb, 1, { module: 'current', type: 'cafe' }, 0)).rejects.toThrow('這個雷達不能放店家');
    await expect(copyStore(noDb, 1, { module: 'badminton', type: 'cafe' }, 0)).rejects.toThrow('這個雷達不能放店家');
    await expect(copyStore(noDb, 1, { module: 'dog', type: 'zine' }, 0)).rejects.toThrow('請選這個雷達的店家類型');
    await expect(copyStore(noDb, 1, { module: 'books', type: 'vet' }, 0)).rejects.toThrow('請選這個雷達的店家類型');
  });
});
