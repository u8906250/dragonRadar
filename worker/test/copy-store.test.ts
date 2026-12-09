import { describe, expect, it, vi } from 'vitest';

// 重讀原貼文不真的連 Threads、YouTube：照代碼回刪了沒
vi.mock('../src/sources/link', async (orig) => ({
  ...(await orig<typeof import('../src/sources/link')>()),
  fetchThreadsPost: vi.fn(async (code: string) => (code === 'GONE123' ? { status: 'gone' } : code === 'FAIL123' ? { status: 'error', message: 'x' } : { status: 'ok', text: '還在', username: 'owner' })),
}));
vi.mock('../src/sources/youtube', async (orig) => ({
  ...(await orig<typeof import('../src/sources/youtube')>()),
  fetchYoutubePost: vi.fn(async () => ({ status: 'gone' })),
}));

import { copyPostId, copyStore, COPY_STORE_TARGETS } from '../src/copyStore';
import { recheckLinks } from '../src/reports';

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

/** 假的 D1：複製過去的店家（copy-）那個查詢回 copies，其他都查不到；記下跑過的 SQL */
const fakeEnv = (copies: Array<{ id: string; permalink: string | null }>) => {
  const seen: Array<{ q: string; b: unknown[] }> = [];
  const stmt = (q: string, b: unknown[] = []): unknown => ({
    bind: (...x: unknown[]) => stmt(q, x),
    first: async () => (seen.push({ q, b }), null),
    all: async () => (seen.push({ q, b }), { results: /p\.source = 'copy'/.test(q) ? copies.map((c) => ({ ...c, text: '', module: 'dog' })) : [] }),
    run: async () => (seen.push({ q, b }), { meta: { changes: 1 } }),
  });
  return { env: { DB: { prepare: (q: string) => stmt(q), batch: async () => [] } } as never, seen };
};

describe('複製過去的店家跟著原貼文下架（2026-12-09）', () => {
  it('ends a copy when its original Threads or YouTube post is deleted, and leaves the rest', async () => {
    const { env, seen } = fakeEnv([
      { id: 'copy-1.dog', permalink: 'https://www.threads.com/@shop/post/GONE123' },
      { id: 'copy-2.dog', permalink: 'https://www.threads.com/@shop/post/KEEP123' },
      { id: 'copy-3.food', permalink: 'https://www.threads.com/@shop/post/FAIL123' },
      { id: 'copy-4.dog', permalink: 'https://www.youtube.com/post/UgkxAbcdefghijklmnopqrstuvwxyz012345' },
      { id: 'copy-5.dog', permalink: 'https://docs.google.com/document/d/abc' },
    ]);
    const out = await recheckLinks(env, 1_800_000_000);
    const ended = seen.filter((s) => /UPDATE events SET status = 'ended'/.test(s.q)).map((s) => s.b);
    expect(ended).toEqual([
      ['deleted', 1_800_000_000, 'copy-1.dog'],
      ['deleted', 1_800_000_000, 'copy-4.dog'],
    ]);
    expect(out.deleted).toBe(2);
    // 每一家都記下看過了（一天看一次），讀不到的明天再看
    const checked = seen.filter((s) => /UPDATE posts SET checked_at/.test(s.q)).map((s) => s.b[1]);
    expect(checked).toEqual(['copy-1.dog', 'copy-2.dog', 'copy-3.food', 'copy-4.dog', 'copy-5.dog']);
    // 一天一次、只看還在雷達上的
    const q = seen.find((s) => /p\.source = 'copy'/.test(s.q))!;
    expect(q.q).toContain("e.status IN ('upcoming', 'active')");
    expect(q.b).toEqual([1_800_000_000 - 86400, 10]);
  });
});
