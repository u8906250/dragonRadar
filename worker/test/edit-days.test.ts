import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import type { ManualActivity, PlanItem } from '../src/events';
import { confirmLink, editItemsOf, editLink, editSummary, parseEditItems, previewResult } from '../src/reports';

/** 好幾天的活動，補充資料是一場（開始日期、結束日期），雷達上照舊一天一場（2026-12-28）：用全部的 migration 開一個真的 D1 */
const files = import.meta.glob('../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const f of Object.keys(files).sort()) {
    for (const s of files[f].replace(/^\s*--.*$/gm, '').split(';').map((x) => x.trim()).filter(Boolean)) await DB.prepare(s).run();
  }
  env = { DB, REPORTS_OPEN: 'true' } as unknown as Env;
}, 60_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  for (const t of ['events', 'posts', 'submissions']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const at = (s: string): number => Date.parse(`${s}+08:00`) / 1000;
const NOW = at('2026-12-28T10:00:00');
const DAY = 86400;
const PLACE = '華山文創園區';
const judged = (d: string, group: number): PlanItem => ({
  group,
  reason: 'planned',
  plan: { kind: 'activity', title: '冬日市集', item: null, start_at: at(`${d}T11:00:00`), end_at: at(`${d}T18:00:00`), place_text: PLACE, place_query: PLACE, lat: 25.044, lng: 121.529, confidence: 0.9, all_day: false, spot: false, approx_area: null, end_open: false, until_open: false, weekdays: null, tz: null, extra: JSON.stringify({ topic: '市集', tags: ['市集'] }) },
});
const card = (o: Record<string, unknown> = {}) => ({ title: '冬日市集', topic: '市集', tags: ['市集'], startAt: at('2027-01-01T11:00:00'), endAt: at('2027-01-01T18:00:00'), lastAt: at('2027-01-03T11:00:00'), place: PLACE, lat: 25.044, lng: 121.529, ref: null, ...o });

async function seed(items: PlanItem[]): Promise<{ postId: string; token: string }> {
  const id = 'link-DAYS1';
  await env.DB.prepare("INSERT INTO posts (id, source, text, permalink, posted_at, fetched_at, confirm_state, confirm_plan, module) VALUES (?, 'link', '冬日市集 1/1–1/3 每天 11:00–18:00 華山文創園區', 'https://www.threads.com/@a/post/DAYS1', ?, ?, 'pending', ?, 'current')")
    .bind(id, NOW - 3600, NOW - 3600, JSON.stringify({ items, early: null }))
    .run();
  const post = (await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first()) as never;
  const r = await previewResult(env, post, { items, early: null }, false, NOW);
  return r.confirm!;
}
const supplement = async (): Promise<string | null> => (await env.DB.prepare("SELECT supplement FROM posts WHERE id = 'link-DAYS1'").first<{ supplement: string | null }>())!.supplement;
const three = (): PlanItem[] => ['2027-01-01', '2027-01-02', '2027-01-03'].map(judged);

describe('好幾天的活動：補充資料送一場，雷達上一天一場（2026-12-28）', () => {
  it('puts one entry per day on the radar and says nothing changed when nothing did', async () => {
    const c = await seed(three());
    const r = await editLink(env, { ...c, items: [card()], localTimes: true }, 'ip', NOW);
    expect(r.outcome).toBe('preview');
    expect(r.preview?.map((p) => [p.startAt, p.endAt])).toEqual([0, 1, 2].map((d) => [at('2027-01-01T11:00:00') + d * DAY, at('2027-01-01T18:00:00') + d * DAY]));
    expect(await supplement()).toBeNull();
    const done = await confirmLink(env, c, NOW);
    expect(done.outcome).toBe('added');
    const { results } = await env.DB.prepare("SELECT start_at, end_at FROM events WHERE post_id = 'link-DAYS1' ORDER BY start_at").all<{ start_at: number; end_at: number }>();
    expect(results.map((e) => e.end_at - e.start_at)).toEqual([7 * 3600, 7 * 3600, 7 * 3600]);
  });

  it('adds days when the end date moves later and notes it as one change', async () => {
    const c = await seed(three());
    const r = await editLink(env, { ...c, items: [card({ lastAt: at('2027-01-10T11:00:00') })], localTimes: true }, 'ip', NOW);
    expect(r.preview).toHaveLength(10);
    expect(r.edit).toHaveLength(10);
    expect(await supplement()).toBe('改了時間 1/1 到 1/10 每天 11:00–18:00');
  });

  it('still takes one entry per day from an older page', async () => {
    const c = await seed(three());
    const days = editItemsOf(three()).map((x) => ({ ...x, ref: null }));
    const r = await editLink(env, { ...c, items: days, localTimes: true }, 'ip', NOW);
    expect(r.preview).toHaveLength(3);
    expect(await supplement()).toBeNull();
  });

  it('moves every day to the marked position', async () => {
    const c = await seed(three());
    const r = await editLink(env, { ...c, items: [card({ lat: 25.05, lng: 121.53 })], localTimes: true }, 'ip', NOW);
    expect(r.preview?.map((p) => p.lat)).toEqual([25.05, 25.05, 25.05]);
    expect(await supplement()).toBe('改了在地圖上標了位置');
  });

  it('rejects a bad end date, a day longer than a day, more than a month, and too many days in all', async () => {
    expect(() => parseEditItems([card({ lastAt: at('2027-01-01T11:00:00') })])).toThrow('結束日期要在開始日期之後');
    expect(() => parseEditItems([card({ lastAt: at('2027-01-03T12:00:00') })])).toThrow('結束日期要在開始日期之後');
    expect(() => parseEditItems([card({ endAt: at('2027-01-02T12:00:00') })])).toThrow('24 小時內');
    expect(parseEditItems([card({ lastAt: at('2027-01-31T11:00:00') })])[0].lastAt).toBe(at('2027-01-31T11:00:00'));
    expect(() => parseEditItems([card({ lastAt: at('2027-02-01T11:00:00') })])).toThrow('最長 1 個月');
    const c = await seed(three());
    await expect(editLink(env, { ...c, items: [card({ lastAt: at('2027-01-31T11:00:00') }), card({ title: '另一場', lastAt: at('2027-01-31T11:00:00') })], localTimes: true }, 'ip', NOW)).rejects.toThrow('最多 40 場');
    // 其他雷達（羽球臨打）不收，照一場
    expect(parseEditItems([card()], 'badminton')[0].lastAt).toBeUndefined();
  });

  it('writes both dates for one that runs through the night', () => {
    expect(editSummary([], [{ title: '營隊', startAt: at('2027-01-01T10:00:00'), endAt: at('2027-01-03T16:00:00'), place: 'B', lat: null, lng: null }])).toBe('改了內容「營隊」、時間 1/1 10:00–1/3 16:00、地點「B」');
  });
});
