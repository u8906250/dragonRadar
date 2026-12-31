import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { accountInfo, logout } from '../src/account';
import type { Env } from '../src/env';
import { ReportError } from '../src/reports';

/** 登入中的裝置單獨登出（2026-12-31 使用者說的）：用真的 D1 */
const files = import.meta.glob('../migrations/005[789]_*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
const token = (c: string): string => c.repeat(43);
const hash = async (t: string): Promise<string> => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const req = (c: string): Request => new Request('https://x.test/api/account', { headers: { 'x-account': token(c) } });
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const f of Object.keys(files).sort())
    for (const s of files[f].replace(/^\s*--.*$/gm, '').split(';').map((x) => x.trim()).filter((x) => /accounts|passkeys|account_sessions/.test(x))) await DB.prepare(s).run();
  env = { DB } as unknown as Env;
  const now = Math.floor(Date.now() / 1000);
  for (const [id, h] of [['me', 'AAECAwQFBgcICQoLDA0ODw'], ['other', 'BBECAwQFBgcICQoLDA0ODw']]) await DB.prepare('INSERT INTO accounts (id, user_handle, created_at) VALUES (?, ?, ?)').bind(id, h, now).run();
  // 我的三台（兩台同名）、別人的一台
  for (const [c, acc, label, ago] of [['a', 'me', 'iPhone · Safari', 10], ['b', 'me', 'iPhone · Safari', 20], ['c', 'me', 'Windows · Chrome', 30], ['z', 'other', 'Mac · Safari', 5]] as const)
    await DB.prepare('INSERT INTO account_sessions (token_hash, account_id, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)').bind(await hash(token(c)), acc, label, now - ago, now - ago).run();
}, 60_000);
afterAll(() => mf.dispose());

const devices = async (c: string): Promise<Array<{ id: string; label: string; current: boolean }>> => (await accountInfo(env, req(c))).account?.devices ?? [];
const fail = (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: unknown) => (e instanceof ReportError ? `${e.status} ${e.message}` : `!! ${String(e)}`));

it('只登出選的那一台，其他照常；不能登出別人的、寫錯的不會變成登出這台', async () => {
  const mine = await devices('a');
  expect(mine.map((d) => [d.label, d.current])).toEqual([['iPhone · Safari', true], ['iPhone · Safari', false], ['Windows · Chrome', false]]);
  // 代號只是雜湊的前面一段
  expect(mine[0].id).toBe((await hash(token('a'))).slice(0, 16));
  // 別人的裝置：什麼都不動
  const theirs = (await devices('z'))[0].id;
  expect((await logout(env, req('a'), { device: theirs })).account?.devices).toHaveLength(3);
  expect(await devices('z')).toHaveLength(1);
  // 寫錯的、這台的：擋下來，沒有人被登出
  for (const bad of ['', '%', null, 5, 'g'.repeat(16), `${mine[1].id}0`]) expect(await fail(logout(env, req('a'), { device: bad }))).toMatch(/^400 不知道要登出哪一台/);
  expect(await fail(logout(env, req('a'), { device: mine[0].id }))).toMatch(/^400 這是你正在用的這台/);
  expect(await devices('a')).toHaveLength(3);
  // 同名的兩台只登出選的那台
  const r = await logout(env, req('a'), { device: mine[1].id });
  expect(r.account?.devices.map((d) => d.label)).toEqual(['iPhone · Safari', 'Windows · Chrome']);
  expect((await accountInfo(env, req('b'))).account).toBeNull();
  expect(await devices('c')).toHaveLength(2);
  // 再按一次（已經不在了）：照樣回現在的清單
  expect((await logout(env, req('a'), { device: mine[1].id })).account?.devices).toHaveLength(2);
  // 原本的兩種照舊
  expect((await logout(env, req('a'), { others: true })).account?.devices).toHaveLength(1);
  expect((await logout(env, req('a'), {})).account).toBeNull();
  expect(await fail(logout(env, req('a'), { device: mine[2].id }))).toMatch(/^401/);
});
