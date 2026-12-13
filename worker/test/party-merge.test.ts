import { describe, expect, it } from 'vitest';
import { normalizeParty, otherPlaces, PARTY_SPEC } from '../src/party';
import { rekeyIssueUpdates } from '../src/issueUpdates';
import type { Env } from '../src/env';

/** 2026-12-13 使用者說公民雷達的遮陽傘是同一個問題、合成一個點（以後同一個問題都合成一點，點放在最主要的地點） */
describe('公民雷達同一件事好幾個地點合成一點', () => {
  it('tells the model to merge one matter across places and keep separate problems apart', () => {
    expect(PARTY_SPEC.system).toContain('同一件事分布在好幾個地點');
    expect(PARTY_SPEC.system).toContain('各自要處理的不同問題');
    expect(JSON.stringify(PARTY_SPEC.schema)).toContain('other_places');
  });

  it('keeps the other places of the merged issue on the card, without the main one or repeats', () => {
    const r = normalizeParty({
      is_event: true,
      reason: null,
      tags: ['遮陽傘'],
      events: [
        {
          name: '人行道遮陽設施工程（5 處）',
          type: 'road',
          place_text: '遠雄金融中心南側',
          place_query: '台北市信義區 松高路 1 號',
          other_places: ['遠雄金融中心 南側', '基隆路地下道上方公園', '市政大樓東北角', ' 市政大樓東北角 ', '台北101西南角', 3, 'x'],
          confidence: 0.9,
        },
        { name: '民生東路三段人行道坑洞', type: 'road', place_text: '民生東路三段', place_query: null, other_places: [], confidence: 0.9 },
      ],
    });
    expect(r?.events).toHaveLength(2);
    expect(r?.events[0].extra).toMatchObject({ type: 'road', more_places: ['基隆路地下道上方公園', '市政大樓東北角', '台北101西南角'] });
    expect(r?.events[1].extra).not.toHaveProperty('more_places');
  });

  it('caps the list', () => {
    expect(otherPlaces(Array.from({ length: 15 }, (_, i) => `第 ${i} 處路口`), null)).toHaveLength(10);
    expect(otherPlaces('not a list', null)).toEqual([]);
  });

  it('moves follow-up updates of a place that was merged onto the merged card', async () => {
    const writes: Array<{ q: string; args: unknown[] }> = [];
    const cards = [{ id: 2700, place_text: '台北市信義區 遠雄金融中心南側', extra: JSON.stringify({ more_places: ['台北101西南角（信義路五段 7 號）', '市政大樓東北角'] }) }];
    const stmt = (q: string, args: unknown[] = []): Record<string, unknown> => ({
      bind: (...a: unknown[]) => stmt(q, a),
      all: async () => ({ results: q.includes('FROM events') ? cards : [{ place_key: '台北市信義區台北101西南角（信義路五段7號）' }, { place_key: '台北市信義區遠雄金融中心南側' }] }),
      run: async () => (writes.push({ q, args }), { meta: { changes: 3 } }),
    });
    const env = { DB: { prepare: (q: string) => stmt(q) } } as unknown as Env;
    expect(await rekeyIssueUpdates(env, 'link-DcYejd6kr8D')).toBe(3);
    // 只搬對不到的那組（101 西南角），搬到合成的那一點
    expect(writes).toHaveLength(1);
    expect(writes[0].args).toEqual(['台北市信義區遠雄金融中心南側', 2700, 'link-DcYejd6kr8D', '台北市信義區台北101西南角（信義路五段7號）']);
  });

  it('leaves updates alone when there are several cards and none lists the old place', async () => {
    const writes: unknown[] = [];
    const cards = [
      { id: 1, place_text: '民生東路三段', extra: '{}' },
      { id: 2, place_text: '青年公園', extra: '{}' },
    ];
    const stmt = (q: string): Record<string, unknown> => ({
      bind: () => stmt(q),
      all: async () => ({ results: q.includes('FROM events') ? cards : [{ place_key: '承德路二段' }] }),
      run: async () => (writes.push(q), { meta: { changes: 1 } }),
    });
    expect(await rekeyIssueUpdates({ DB: { prepare: (q: string) => stmt(q) } } as unknown as Env, 'link-A')).toBe(0);
    expect(writes).toEqual([]);
  });
});
