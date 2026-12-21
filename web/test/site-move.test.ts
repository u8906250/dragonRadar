import { describe, expect, it } from 'vitest';
import { onRequestGet } from '../functions/index';
import { collect, LS_MOVED_IN, LS_MOVED_TO, moveHash, moveIn, moveOut, NEW_ORIGIN, parseMoveHash, safePath, seal, unseal } from '../src/site-move';

/** 假的 localStorage */
class Mem implements Storage {
  private m = new Map<string, string>();
  constructor(init: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(init)) this.m.set(k, v);
  }
  get length(): number {
    return this.m.size;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, String(v));
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  clear(): void {
    this.m.clear();
  }
  dump(): Record<string, string> {
    return Object.fromEntries(this.m);
  }
}

/** 假的伺服器（worker/src/siteMove.ts 的兩個 API） */
function fakeServer() {
  const box = new Map<string, string>();
  let n = 0;
  const fetcher = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { data?: string; id?: string };
    if (url.endsWith('/api/site-move')) {
      const id = (++n).toString(16).padStart(32, '0');
      box.set(id, body.data ?? '');
      return new Response(JSON.stringify({ id }), { status: 200 });
    }
    if (url.endsWith('/api/site-move/take')) {
      const data = box.get(body.id ?? '');
      box.delete(body.id ?? '');
      return data === undefined ? new Response('{}', { status: 404 }) : new Response(JSON.stringify({ data }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { box, fetcher };
}

describe('搬家：加密、網址', () => {
  it('加密後解得回來；鑰匙錯了解不開；伺服器看到的不是原文', async () => {
    const obj = { 'dr.device': 'abc123', 'dr.module': 'taipai', 中文: '台北' };
    const { data, key } = await seal(obj);
    expect(data).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(data).not.toContain('abc123');
    expect(await unseal(data, key)).toEqual(obj);
    const other = await seal({});
    await expect(unseal(data, other.key)).rejects.toThrow();
  });
  it('# 裡的編號、鑰匙、要去的地方；只能去這個網站裡的路徑', () => {
    const id = 'a'.repeat(32);
    const key = 'k'.repeat(43);
    expect(parseMoveHash(moveHash(id, key, '/?e=12&open=3d'))).toEqual({ id, key, to: '/?e=12&open=3d' });
    expect(parseMoveHash(moveHash(id, key, 'https://evil.example/'))?.to).toBe('/');
    expect(parseMoveHash(moveHash(id, key, '//evil.example/'))?.to).toBe('/');
    expect(parseMoveHash(moveHash(id, key, '/\\evil.example'))?.to).toBe('/');
    expect(parseMoveHash('#m=nope&to=%2F')).toBeNull();
    expect(parseMoveHash('')).toBeNull();
    expect(safePath('/admin.html')).toBe('/admin.html');
  });
  it('推播訂閱、搬家自己的記號不搬', () => {
    expect(collect(new Mem({ 'dr.device': 'd', 'dr.push': 'on', 'dr.adminPush': 'on', [LS_MOVED_TO]: '1', 'dr.adminToken': 't' }))).toEqual({ 'dr.device': 'd', 'dr.adminToken': 't' });
  });
});

describe('搬家：舊網址帶走、新網址拿回', () => {
  const API = 'https://api.example';
  it('全部設定（裝置代碼、登入、管理 token、3D 位置）帶過去，回到原本要去的地方', async () => {
    const srv = fakeServer();
    const old = new Mem({ 'dr.device': 'dev-1', 'dr.account': 'tok', 'dr.adminToken': 'adm', 'dr.park3dEarth': '{"lat":25}', 'dr.push': 'on' });
    const go = await moveOut({ ls: old, api: API, path: '/?e=99', fetcher: srv.fetcher });
    expect(go.startsWith(`${NEW_ORIGIN}/move.html#m=`)).toBe(true);
    expect(old.getItem(LS_MOVED_TO)).not.toBeNull();
    // 伺服器上的是加密過的
    expect([...srv.box.values()][0]).not.toContain('dev-1');
    const fresh = new Mem({ 'dr.full': '1' });
    const r = await moveIn({ ls: fresh, api: API, hash: new URL(go).hash, fetcher: srv.fetcher });
    expect(r).toEqual({ to: '/?e=99', moved: 4 });
    expect(fresh.dump()).toMatchObject({ 'dr.device': 'dev-1', 'dr.account': 'tok', 'dr.adminToken': 'adm', 'dr.park3dEarth': '{"lat":25}', 'dr.full': '1' });
    expect(fresh.getItem('dr.push')).toBeNull();
    expect(fresh.getItem(LS_MOVED_IN)).not.toBeNull();
    // 同一個連結再打開一次拿不到（拿一次就清掉），照樣去原本的地方
    expect(await moveIn({ ls: new Mem(), api: API, hash: new URL(go).hash, fetcher: srv.fetcher })).toEqual({ to: '/?e=99', moved: 0 });
  });
  it('搬過的、什麼都沒存的：直接到新網址同一個地方', async () => {
    const srv = fakeServer();
    expect(await moveOut({ ls: new Mem({ 'dr.device': 'd', [LS_MOVED_TO]: '1' }), api: API, path: '/?open=3d&from=taipeiopen', fetcher: srv.fetcher })).toBe(`${NEW_ORIGIN}/?open=3d&from=taipeiopen`);
    expect(await moveOut({ ls: new Mem(), api: API, path: '/', fetcher: srv.fetcher })).toBe(`${NEW_ORIGIN}/`);
    expect(srv.box.size).toBe(0);
  });
  it('伺服器連不上：不帶資料照樣過去、不記搬過了（下次再搬）', async () => {
    const old = new Mem({ 'dr.device': 'd' });
    const down = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await moveOut({ ls: old, api: API, path: '/', fetcher: down })).toBe(`${NEW_ORIGIN}/`);
    expect(old.getItem(LS_MOVED_TO)).toBeNull();
  });
  it('新網址搬進來過了：不蓋掉之後的進度', async () => {
    const srv = fakeServer();
    const go = await moveOut({ ls: new Mem({ 'dr.device': 'old' }), api: API, path: '/', fetcher: srv.fetcher });
    const now = new Mem({ 'dr.device': 'newer', [LS_MOVED_IN]: '1' });
    expect((await moveIn({ ls: now, api: API, hash: new URL(go).hash, fetcher: srv.fetcher })).moved).toBe(0);
    expect(now.getItem('dr.device')).toBe('newer');
  });
});

describe('首頁：舊網址換成搬家頁', () => {
  const MOVE_HTML = '<!doctype html><title>搬家</title>';
  const ctx = (url: string, dest: string | null) => ({
    request: new Request(url, { headers: dest ? { 'sec-fetch-dest': dest } : {} }),
    next: async () => new Response('INDEX', { headers: { 'content-type': 'text/html' } }),
    env: {
      ASSETS: {
        fetch: async (u: Request | URL | string) => {
          const p = new URL(String(u instanceof Request ? u.url : u)).pathname;
          // Pages 的漂亮網址：/move.html 轉到 /move
          if (p === '/move.html') return new Response(null, { status: 308, headers: { location: '/move' } });
          if (p === '/move') return new Response(MOVE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
          return new Response('nope', { status: 404 });
        },
      },
    },
  });
  it('開關關著：照原本的首頁；現在開著', async () => {
    expect(await (await onRequestGet(ctx('https://current-radar.pages.dev/?e=1', 'document'), false)).text()).toBe('INDEX');
    expect(await (await onRequestGet(ctx('https://current-radar.pages.dev/?e=1', 'document'))).text()).toBe(MOVE_HTML);
  });
  it('打開後：舊網址的瀏覽器拿到搬家頁、機器人直接轉過去；新網址、預覽網址照原本的首頁', async () => {
    const page = await onRequestGet(ctx('https://current-radar.pages.dev/?e=1', 'document'), true);
    expect(await page.text()).toBe(MOVE_HTML);
    expect(page.headers.get('cache-control')).toBe('no-store');
    const bot = await onRequestGet(ctx('https://current-radar.pages.dev/?e=1', null), true);
    expect(bot.status).toBe(302);
    expect(bot.headers.get('location')).toBe('https://current.taipeiopen.com/?e=1');
    expect(await (await onRequestGet(ctx('https://current.taipeiopen.com/', 'document'), true)).text()).toBe('INDEX');
    expect(await (await onRequestGet(ctx('https://abc123.current-radar.pages.dev/', 'document'), true)).text()).toBe('INDEX');
  });
});
