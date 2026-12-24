import { describe, expect, it } from 'vitest';
import { adminPending } from '../src/adminPending';
import worker from '../src/index';

/** 管理者還沒處理的回報有哪些（2026-12-24 使用者說進到頁面時顯示有幾則新的） */
describe('adminPending', () => {
  const rows: Array<[RegExp, unknown[]]> = [
    [/event_feedback WHERE status = 'open'/, [{ k: 12 }, { k: 9 }]],
    [/posts WHERE confirm_state = 'review'/, [{ k: 'link-A.taipai@100' }]],
    [/taipai_supports WHERE status = 'pending'/, []],
    [/issue_updates WHERE status = 'pending'/, [{ k: 3 }]],
    [/wishes WHERE status = 'pending'/, []],
  ];
  // 每個請求順手做的事（跟這裡無關）也會用到資料庫：都回空的
  const stmt = (q: string): Record<string, unknown> => ({ q, bind: () => stmt(q), first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) });
  const env = {
    ADMIN_TOKEN: 'secret-for-test',
    ALLOWED_ORIGINS: 'https://x.test',
    DB: { prepare: (q: string) => stmt(q), batch: async (l: Array<{ q: string }>) => l.map(({ q }) => ({ results: rows.find(([re]) => re.test(q))?.[1] ?? [] })) },
  } as never;

  it('各區只給還沒處理的編號', async () => {
    expect(await adminPending(env)).toEqual({ feedback: ['12', '9'], reviews: ['link-A.taipai@100'], supports: [], updates: ['3'], wishes: [] });
  });

  it('沒有管理 token 拿不到', async () => {
    const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as never;
    const ask = (token?: string): Promise<Response> =>
      worker.fetch!(new Request('https://x.test/api/admin/pending', { headers: token ? { authorization: `Bearer ${token}` } : {} }) as never, env, ctx) as Promise<Response>;
    expect((await ask()).status).toBe(401);
    expect((await ask('wrong')).status).toBe(401);
    const ok = await ask('secret-for-test');
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { feedback: string[] }).feedback).toEqual(['12', '9']);
  });
});
