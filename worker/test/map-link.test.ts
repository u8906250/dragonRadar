import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { mapLink } from '../src/mapLink';
import { ReportError } from '../src/reports';

/** Google 地圖的短連結（2026-12-24）：只跟著短連結轉，不打開別的網站 */
const env = {
  NOMINATIM_USER_AGENT: 'test',
  DB: { prepare: () => ({ bind: () => ({}) }), batch: async (l: unknown[]) => l.map(() => ({ results: [{ n: 1 }] })) },
} as unknown as Env;
const FULL = 'https://www.google.com/maps/place/Baannalin+Hometel/@18.79,98.98,17z/data=!8m2!3d18.794668!4d98.981903';
function site(map: Record<string, string>) {
  const asked: string[] = [];
  const load = (async (u: string) => {
    asked.push(u);
    return new Response(null, map[u] ? { status: 302, headers: { location: map[u] } } : { status: 404 });
  }) as unknown as typeof fetch;
  return { asked, load };
}
const code = (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));

describe('Google 地圖的短連結', () => {
  it('轉到哪裡就讀哪裡，不打開 Google 地圖的頁面', async () => {
    const s = site({ 'https://maps.app.goo.gl/abc': FULL });
    expect(await mapLink(env, '飯店 https://maps.app.goo.gl/abc', 'ip', 0, s.load)).toEqual({ name: 'Baannalin Hometel', place: '', at: { lat: 18.794668, lng: 98.981903 }, rough: false });
    expect(s.asked).toEqual(['https://maps.app.goo.gl/abc']);
  });
  it('轉到同意頁：讀 continue 裡的', async () => {
    const s = site({ 'https://maps.app.goo.gl/abc': `https://consent.google.com/m?continue=${encodeURIComponent(FULL)}&gl=DE` });
    expect(await mapLink(env, 'https://maps.app.goo.gl/abc', 'ip', 0, s.load)).toMatchObject({ name: 'Baannalin Hometel', rough: false });
  });
  it('轉到別的網站、轉不停、打不開：不跟，說清楚', async () => {
    const away = site({ 'https://maps.app.goo.gl/abc': 'http://169.254.169.254/latest' });
    expect(await code(mapLink(env, 'https://maps.app.goo.gl/abc', 'ip', 0, away.load))).toBe(422);
    expect(away.asked).toHaveLength(1);
    const loop = site({ 'https://maps.app.goo.gl/abc': 'https://maps.app.goo.gl/abc' });
    expect(await code(mapLink(env, 'https://maps.app.goo.gl/abc', 'ip', 0, loop.load))).toBe(422);
    expect(loop.asked).toHaveLength(3);
    expect(await code(mapLink(env, 'https://maps.app.goo.gl/zzz', 'ip', 0, site({}).load))).toBe(422);
    expect(await code(mapLink(env, 'https://maps.app.goo.gl/abc', 'ip', 0, (async () => { throw new Error('down'); }) as unknown as typeof fetch))).toBe(503);
  });
  it('不是地圖的連結不收', async () => {
    for (const u of ['https://example.com/', '帕邢寺', null, 'x'.repeat(3000)]) expect(await code(mapLink(env, u, 'ip', 0, site({}).load))).toBe(400);
  });
});
