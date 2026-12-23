import { Miniflare } from 'miniflare';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeLine, encodeLine } from '../../web/src/road-leg';
import type { Env } from '../src/env';
import { ReportError } from '../src/reports';
import { LEGS_PER_IP_HOUR, readLegs, readPoints, routeLegs } from '../src/route-time';

/** 規劃兩站之間的搭車時間、路線（2026-12-23） */
const sql = Object.values(import.meta.glob('../migrations/0062_geo_search.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const s of sql.replace(/^\s*--.*$/gm, '').split(';').map((x) => x.trim()).filter(Boolean)) await DB.prepare(s).run();
  env = { DB } as unknown as Env;
}, 60_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  for (const t of ['geo_search', 'geo_search_counts']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});
afterEach(() => vi.unstubAllGlobals());

const T0 = Date.UTC(2026, 11, 23, 4) / 1000;
const A = [18.7685, 98.9687];
const B = [18.78777, 98.99317];
const C = [18.8049, 98.9219];
const TPE = [25.07931, 121.23459];
const ll = ([lat, lng]: number[]) => ({ lat, lng });
const status = async (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));

/** 假的 OSRM：每一段 10 分鐘、5 公里；over 可以改回答 */
function osrm(over: (pts: string[], url: URL) => unknown = () => null) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', async (u: string) => {
    const url = new URL(u);
    asked.push(url);
    const pts = url.pathname.split('/').pop()!.split(';');
    const special = over(pts, url);
    if (special instanceof Response) return special;
    const at = pts.map((p) => p.split(',').map(Number)).map(([lng, lat]) => ({ lat, lng }));
    const legs = at.slice(1).map((b, i) => ({ duration: 600, distance: 5000, steps: [{ mode: 'driving', geometry: encodeLine([at[i], { lat: at[i].lat, lng: b.lng }, b]) }] }));
    return Response.json(special ?? { code: 'Ok', routes: [{ legs }], waypoints: at.map(() => ({ distance: 5 })) });
  });
  return asked;
}

describe('規劃兩站之間的搭車時間', () => {
  it('一天的站一次問完；每一段記住，換順序只問沒查過的', async () => {
    const asked = osrm();
    const r = await routeLegs(env, { points: [A, B, C] }, 'me', T0);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ sec: 600, km: 5 });
    expect(decodeLine((r[0] as { path: string }).path)).toHaveLength(3);
    expect(asked).toHaveLength(1);
    expect(asked[0].hostname).toBe('routing.openstreetmap.de');
    expect(asked[0].pathname).toContain('98.9687,18.7685;98.99317,18.78777;98.9219,18.8049');
    expect(await routeLegs(env, { points: [A, B, C] }, 'you', T0 + 60)).toEqual(r);
    expect(asked).toHaveLength(1);
    await routeLegs(env, { points: [C, A, B] }, 'me', T0 + 60);
    expect(asked).toHaveLength(2);
    expect(asked[1].pathname).toContain('/98.9219,18.8049;98.9687,18.7685');
    // 過了 7 天再問
    await routeLegs(env, { points: [A, B] }, 'me', T0 + 8 * 86400);
    expect(asked).toHaveLength(3);
  }, 15_000);
  it('走路用步行的路線、分開記；太遠的走路不問', async () => {
    const asked = osrm();
    await routeLegs(env, { points: [A, B] }, 'me', T0);
    const r = await routeLegs(env, { points: [A, B, TPE], by: 'walk' }, 'me', T0);
    expect(r).toEqual([expect.objectContaining({ sec: 600 }), { no: 'far' }]);
    expect(asked.map((u) => u.pathname.split('/')[1])).toEqual(['routed-car', 'routed-foot']);
    // 沒有備援（示範主機只有開車的）
    const down = osrm(() => new Response('busy', { status: 502 }));
    expect(await status(routeLegs(env, { points: [B, C], by: 'walk' }, 'me', T0))).toBe(503);
    expect(down).toHaveLength(1);
  }, 15_000);
  it('太遠的（桃園到清邁）不問，其他段照樣有', async () => {
    const asked = osrm();
    const r = await routeLegs(env, { points: [TPE, A, B] }, 'me', T0);
    expect(r[0]).toEqual({ no: 'far' });
    expect(r[1]).toMatchObject({ sec: 600 });
    expect(asked).toHaveLength(1);
    expect(asked[0].pathname).not.toContain('121.23459');
  }, 15_000);
  it('整條沒有路：一段一段問，到不了的那段記成沒有路', async () => {
    osrm((pts) => (pts.length > 2 || pts[1].startsWith('98.9219') ? Response.json({ code: 'NoRoute' }, { status: 400 }) : null));
    expect(await routeLegs(env, { points: [A, B, C] }, 'me', T0)).toEqual([expect.objectContaining({ sec: 600 }), { no: 'road' }]);
  }, 15_000);
  it('第一個連不上換第二個；兩個都連不上說查不到，不記住', async () => {
    const asked = osrm((_p, u) => (u.hostname === 'routing.openstreetmap.de' ? new Response('busy', { status: 429 }) : null));
    expect((await routeLegs(env, { points: [A, B] }, 'me', T0))[0]).toMatchObject({ sec: 600 });
    expect(asked.map((u) => u.hostname)).toEqual(['routing.openstreetmap.de', 'router.project-osrm.org']);
    osrm(() => new Response('busy', { status: 502 }));
    expect(await status(routeLegs(env, { points: [B, C] }, 'me', T0))).toBe(503);
    osrm();
    expect((await routeLegs(env, { points: [B, C] }, 'me', T0))[0]).toMatchObject({ sec: 600 });
  }, 20_000);
  it('要搭船的、離馬路太遠的不給時間；離馬路 1 公里以上的另外寫', () => {
    const leg = (mode: string) => ({ duration: 60, distance: 1000, steps: [{ mode, geometry: encodeLine([ll(A), ll(B)]) }] });
    const read = (mode: string, off: number) => readLegs({ code: 'Ok', routes: [{ legs: [leg(mode)] }], waypoints: [{ distance: 3 }, { distance: off }] })[0];
    expect(read('ferry', 3)).toEqual({ no: 'ferry' });
    expect(read('driving', 33_000)).toEqual({ no: 'road' });
    expect(read('driving', 6824)).toMatchObject({ sec: 60, off: 6.8 });
    expect(read('driving', 400)).not.toHaveProperty('off');
  });
  it('檢查送來的位置，一個人一小時查太多次會擋', async () => {
    expect(() => readPoints({ points: [A] })).toThrow(/2～10/);
    expect(() => readPoints({ points: Array.from({ length: 11 }, () => A) })).toThrow(/2～10/);
    expect(() => readPoints({ points: [A, ['1', 2]] })).toThrow(/位置/);
    expect(() => readPoints({ points: [A, [99, 2]] })).toThrow(/位置/);
    expect(() => readPoints(null)).toThrow();
    osrm();
    await env.DB.prepare('INSERT INTO geo_search_counts (k, n, until) VALUES (?, ?, ?)').bind(`leg:me:${Math.floor(T0 / 3600)}`, LEGS_PER_IP_HOUR, T0 + 7200).run();
    expect(await status(routeLegs(env, { points: [A, B] }, 'me', T0))).toBe(429);
  });
});
