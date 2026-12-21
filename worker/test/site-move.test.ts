import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import movesSql from '../migrations/0078_site_moves.sql?raw';
import { rpFor } from '../src/account';
import type { Env } from '../src/env';
import { MOVE_MAX_CHARS, MOVES_PER_HOUR, MOVE_TTL_SEC, parseMoveData, parseMoveId, purgeMoves, putMove, takeMove } from '../src/siteMove';

describe('搬家：檢查送來的東西', () => {
  it('只收加密後的字（base64url）、不能太大；編號是 32 個十六進位字', () => {
    expect(parseMoveData({ data: 'AbC-_09' })).toBe('AbC-_09');
    for (const b of [{ data: '' }, { data: 'a b' }, { data: '<script>' }, { data: 1 }, {}, null]) expect(parseMoveData(b)).toEqual({ error: '搬家的資料格式不對' });
    expect(parseMoveData({ data: 'a'.repeat(MOVE_MAX_CHARS + 1) })).toEqual({ error: '搬家的資料太大了' });
    expect(parseMoveId({ id: 'a'.repeat(32) })).toBe('a'.repeat(32));
    for (const b of [{ id: 'A'.repeat(32) }, { id: 'a'.repeat(31) }, { id: '../x' }, {}, null]) expect(parseMoveId(b)).toBeNull();
  });
  it('新網址也能用 pages.dev 的 passkey（相關網域），別的網站不行', () => {
    const allowed = 'https://current-radar.pages.dev,http://localhost:5173';
    expect(rpFor('https://current.taipeiopen.com', allowed)).toEqual({ rpID: 'current-radar.pages.dev', origin: 'https://current.taipeiopen.com' });
    expect(rpFor('https://3d.taipeiopen.com', allowed)).toEqual({ rpID: 'current-radar.pages.dev', origin: 'https://3d.taipeiopen.com' });
    expect(rpFor('https://current-radar.pages.dev', allowed)?.rpID).toBe('current-radar.pages.dev');
    for (const o of ['http://current.taipeiopen.com', 'https://taipeiopen.com', 'https://evil.current.taipeiopen.com', 'https://current.taipeiopen.com.evil.example']) expect(rpFor(o, allowed)).toBeNull();
  });
});

describe('搬家：放進去、拿一次', () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
  let env: Env;
  beforeAll(async () => {
    const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
    for (const s of movesSql.replace(/^--.*$/gm, '').split(';')) if (s.trim()) await DB.prepare(s.trim()).run();
    env = { DB } as Env;
  }, 30_000);
  afterAll(() => mf.dispose());
  const NOW = 1797500000;

  it('拿一次就沒了，第二次拿不到', async () => {
    const { id } = await putMove(env, 'ip1', { data: 'secret-blob' }, NOW);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(await takeMove(env, { id }, NOW + 5)).toEqual({ data: 'secret-blob' });
    await expect(takeMove(env, { id }, NOW + 6)).rejects.toThrow('找不到或過期');
    // 伺服器上只留空的（算次數用）
    const row = await env.DB.prepare('SELECT data, taken_at FROM site_moves WHERE id = ?').bind(id).first<{ data: string; taken_at: number }>();
    expect(row).toEqual({ data: '', taken_at: NOW + 5 });
  });
  it('10 分鐘後拿不到；之後放新的時候過期的內容清掉', async () => {
    const { id } = await putMove(env, 'ip2', { data: 'old' }, NOW);
    await expect(takeMove(env, { id }, NOW + MOVE_TTL_SEC + 1)).rejects.toThrow('找不到或過期');
    await putMove(env, 'ip2', { data: 'new' }, NOW + MOVE_TTL_SEC + 2);
    expect((await env.DB.prepare('SELECT data FROM site_moves WHERE id = ?').bind(id).first<{ data: string }>())?.data).toBe('');
  });
  it('同一個 IP 一小時搬太多次擋下來，一小時後又可以', async () => {
    for (let i = 0; i < MOVES_PER_HOUR; i++) await putMove(env, 'ip3', { data: 'x' }, NOW + i);
    await expect(putMove(env, 'ip3', { data: 'x' }, NOW + 100)).rejects.toThrow('太多次');
    await expect(putMove(env, 'ip4', { data: 'x' }, NOW + 100)).resolves.toBeTruthy();
    await expect(putMove(env, 'ip3', { data: 'x' }, NOW + 3700)).resolves.toBeTruthy();
  });
  it('排程清掉過期沒拿的內容、一小時前的整筆', async () => {
    const { id } = await putMove(env, 'ip6', { data: 'left' }, NOW + 5000);
    await purgeMoves(env, NOW + 5000 + MOVE_TTL_SEC + 1);
    expect((await env.DB.prepare('SELECT data FROM site_moves WHERE id = ?').bind(id).first<{ data: string }>())?.data).toBe('');
    await purgeMoves(env, NOW + 5000 + 3601);
    expect(await env.DB.prepare('SELECT id FROM site_moves WHERE id = ?').bind(id).first()).toBeNull();
  });
  it('格式不對的不收', async () => {
    await expect(putMove(env, 'ip5', { data: 'no spaces' }, NOW)).rejects.toThrow('格式不對');
    await expect(takeMove(env, { id: 'nope' }, NOW)).rejects.toThrow('編號不對');
  });
});
