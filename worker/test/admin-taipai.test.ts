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

  it('drops reviewFirst for the admin', () => {
    expect(adminView({ ...base, outcome: 'preview', reasons: [], reviewFirst: true }).reviewFirst).toBeUndefined();
  });
});

/** 台派雷達管理者以外的回報一律先給管理者審核（2026-12-11 使用者說的） */
describe('台派雷達的回報先審核', () => {
  const permalink = 'https://www.threads.com/@shop/post/ABCDEFG2';
  const setup = (module: string, items: unknown[]) => {
    const postId = `link-ABCDEFG2.${module}`;
    const post = { id: postId, module, confirm_state: 'pending', confirm_plan: JSON.stringify({ items, early: null, v: 'x' }), permalink, source: 'link', text: '' };
    const writes: Array<{ q: string; args: unknown[] }> = [];
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      bind: (...a: unknown[]) => stmt(q, a),
      first: async () => (/FROM settings/.test(q) ? { value: 'salt' } : /FROM posts/.test(q) ? post : null),
      all: async () => ({ results: [] }),
      run: async () => (writes.push({ q, args }), { meta: { changes: 1 } }),
    });
    const env = { DB: { prepare: (q: string) => stmt(q), batch: async (l: unknown[]) => l.map(() => ({ meta: { changes: 1 } })) }, REPORTS_ENABLED: 'current,taipai,books,party' } as never;
    return { env, postId, writes };
  };
  const located = [{ reason: 'ok', plan: { lat: 25.03, lng: 121.5, title: '小店', place_text: '台北市', extra: '{}' } }];

  it('sends a store the AI judged taipai to review instead of the radar, and remembers the device', async () => {
    const { env, postId, writes } = setup('taipai', located);
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    const r = await confirmLink(env, { postId, token }, 1000, 'dev1');
    expect(r).toMatchObject({ outcome: 'in_review', existed: false, events: [], permalink });
    expect(writes.some((w) => /SET confirm_state = 'review'/.test(w.q) && w.args.includes(postId))).toBe(true);
    expect(writes.some((w) => /UPDATE submissions SET device = COALESCE/.test(w.q) && w.args[0] === 'dev1')).toBe(true);
    // 沒有寫進雷達
    expect(writes.some((w) => /INSERT INTO events/.test(w.q))).toBe(false);
  });

  it('still needs a location before sending', async () => {
    const { env, postId } = setup('taipai', []);
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    await expect(confirmLink(env, { postId, token }, 1000, 'dev1')).rejects.toThrow('店家還沒有位置');
  });

  it('sends civic issues (公民雷達) from non-admins to review too', async () => {
    const { env, postId, writes } = setup('party', located);
    const token = await sha1Hex(`confirm|${postId}|salt`, 20);
    expect(await confirmLink(env, { postId, token }, 1000, 'dev1')).toMatchObject({ outcome: 'in_review', existed: false });
    expect(writes.some((w) => /SET confirm_state = 'review'/.test(w.q) && w.args.includes(postId))).toBe(true);
    expect(writes.some((w) => /INSERT INTO events/.test(w.q))).toBe(false);
    const empty = setup('party', []);
    const t2 = await sha1Hex(`confirm|${empty.postId}|salt`, 20);
    await expect(confirmLink(empty.env, { postId: empty.postId, token: t2 }, 1000, 'dev1')).rejects.toThrow('市政問題還沒有位置');
  });

  it('lets the admin confirm directly, and leaves other radars alone', async () => {
    for (const [module, admin] of [['taipai', true], ['books', false]] as const) {
      const { env, postId, writes } = setup(module, []);
      const token = await sha1Hex(`confirm|${postId}|salt`, 20);
      const r = await confirmLink(env, { postId, token }, 1000, 'dev1', admin);
      expect(r.outcome).not.toBe('in_review');
      expect(writes.some((w) => /SET confirm_state = 'review'/.test(w.q))).toBe(false);
    }
  });
});
