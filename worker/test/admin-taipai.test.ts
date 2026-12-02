import { describe, expect, it } from 'vitest';
import { adminView, confirmLink, ReportError } from '../src/reports';
import { sha1Hex } from '../src/sources/text';

/** 管理者回報、手動填的台派店家不用再送給管理者判斷（2026-12-02 使用者說的） */
describe('管理者的台派店家', () => {
  const base = { existed: false, reasons: ['not_taipai'], events: [], permalink: 'https://www.threads.com/@shop/post/ABCDEFG1', preview: [] };
  it('turns 看不出是台派 into a normal preview for the admin only', () => {
    expect(adminView({ ...base, outcome: 'needs_review' })).toMatchObject({ outcome: 'preview', reasons: ['not_taipai'] });
    // 其他結果不動
    expect(adminView({ ...base, outcome: 'preview', reasons: [] }).outcome).toBe('preview');
    expect(adminView({ ...base, outcome: 'not_event', reasons: ['not_event'] }).outcome).toBe('not_event');
  });

  it('lets the admin confirm a store the AI was unsure about; others still have to send it for review', async () => {
    const postId = 'link-ABCDEFG1.taipai';
    const post = { id: postId, module: 'taipai', confirm_state: 'pending', confirm_plan: JSON.stringify({ items: [], early: 'not_taipai', v: 'x' }), permalink: base.permalink, source: 'link', text: '' };
    const writes: string[] = [];
    const stmt = (q: string): Record<string, unknown> => ({
      bind: () => stmt(q),
      first: async () => (/FROM settings/.test(q) ? { value: 'salt' } : /FROM posts/.test(q) ? post : null),
      all: async () => ({ results: [] }),
      run: async () => (writes.push(q), { meta: { changes: 1 } }),
    });
    const env = { DB: { prepare: (q: string) => stmt(q), batch: async (l: unknown[]) => l.map(() => ({ meta: { changes: 1 } })) }, REPORTS_ENABLED: 'current,taipai' } as never;
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    await expect(confirmLink(env, { postId, token }, 1000, null)).rejects.toThrow('送給管理者判斷');
    await expect(confirmLink(env, { postId, token }, 1000, null, true)).resolves.toMatchObject({ permalink: base.permalink });
    expect(ReportError).toBeDefined();
  });
});
