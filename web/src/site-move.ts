/**
 * 搬家（2026-12-21 使用者說雷達首頁改成 current.taipeiopen.com，選了「舊網址自動搬到新網址」）：
 * 瀏覽器存的東西照網址分開，舊網址的頁面（functions/_middleware.ts 換成 move.html）把這台存的設定全部帶到新網址：
 * 在瀏覽器裡用 AES-GCM 加密、放到伺服器（worker/src/siteMove.ts，10 分鐘、拿一次就清掉），鑰匙只放在網址 # 後面（不會送到伺服器）。
 * 裝置代碼（dr.device）跟著搬，伺服器上的卡片、順幣、道具、願望、收藏的漂流瓶都跟著裝置，所以全部一起過去；登入帳號的 token 也是。
 * 推播通知的訂閱綁網址搬不過去（舊網址的訂閱照樣收得到通知），那兩個設定不搬。
 */
export const OLD_HOST = 'current-radar.pages.dev';
export const NEW_ORIGIN = 'https://current.taipeiopen.com';
/** 3D 的網址（打開就進地球的 3D 國館、待在 3D，main.ts stayIn3D） */
export const HOST_3D = '3d.taipeiopen.com';
/** 舊網址搬過了（之後打開舊網址直接轉過去，不再搬一次） */
export const LS_MOVED_TO = 'dr.movedTo';
/** 新網址搬進來過了（之後再搬進來不蓋掉） */
export const LS_MOVED_IN = 'dr.movedIn';
/** 不搬的：推播訂閱綁網址、搬家自己的記號 */
export const SKIP_KEYS = ['dr.push', 'dr.adminPush', LS_MOVED_TO, LS_MOVED_IN];
/** 送出去等多久（毫秒）：等不到就不帶資料直接過去 */
const TIMEOUT_MS = 8000;

const ID_RE = /^[0-9a-f]{32}$/;
const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

function b64u(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** 這個網址存的全部設定（不搬的除外） */
export function collect(ls: Storage): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k === null || SKIP_KEYS.includes(k)) continue;
    const v = ls.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

/** 加密：回加密後的字（前 12 bytes 是 iv）和鑰匙（都是 base64url） */
export async function seal(obj: Record<string, string>): Promise<{ data: string; key: string }> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const all = new Uint8Array(iv.length + ct.length);
  all.set(iv);
  all.set(ct, iv.length);
  return { data: b64u(all), key: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', key))) };
}

/** 解密；不對的（鑰匙錯、內容被改過）會丟錯 */
export async function unseal(data: string, key: string): Promise<Record<string, string>> {
  const all = unb64u(data);
  const k = await crypto.subtle.importKey('raw', unb64u(key), { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, k, all.subarray(12));
  const obj = JSON.parse(new TextDecoder().decode(plain)) as unknown;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('bad move data');
  return Object.fromEntries(Object.entries(obj as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

/** 新網址搬家頁的 #：編號.鑰匙 和要去的地方 */
export const moveHash = (id: string, key: string, to: string): string => `#m=${id}.${key}&to=${encodeURIComponent(to)}`;

/** 讀搬家頁的 #；要去的地方只能是這個網站裡的路徑（不能是別的網站） */
export function parseMoveHash(hash: string): { id: string; key: string; to: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const [id, key] = (p.get('m') ?? '').split('.');
  if (!id || !key || !ID_RE.test(id) || !KEY_RE.test(key)) return null;
  const to = p.get('to') ?? '/';
  return { id, key, to: safePath(to) };
}

/** 只留這個網站裡的路徑（/ 開頭、不是 // 或 /\ 開頭） */
export function safePath(to: string): string {
  return /^\/(?![/\\])/.test(to) ? to : '/';
}

async function post(fetcher: typeof fetch, url: string, body: unknown): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    return await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

/**
 * 舊網址：把設定帶走，回要轉去的網址。搬過的、什麼都沒存的、送不出去的直接轉到新網址同一個路徑（不帶資料，網站照樣能用）；
 * 送出去了才記「搬過了」
 */
export async function moveOut(o: { ls: Storage; api: string; path: string; fetcher?: typeof fetch }): Promise<string> {
  const path = safePath(o.path);
  const plain = NEW_ORIGIN + path;
  try {
    if (o.ls.getItem(LS_MOVED_TO)) return plain;
    const all = collect(o.ls);
    if (!Object.keys(all).length) return plain;
    const { data, key } = await seal(all);
    const res = await post(o.fetcher ?? fetch, `${o.api}/api/site-move`, { data });
    if (!res.ok) return plain;
    const { id } = (await res.json()) as { id?: unknown };
    if (typeof id !== 'string' || !ID_RE.test(id)) return plain;
    o.ls.setItem(LS_MOVED_TO, String(Date.now()));
    return `${NEW_ORIGIN}/move.html${moveHash(id, key, path)}`;
  } catch {
    return plain;
  }
}

/**
 * 新網址：拿回設定、寫進這個網址，回要去的路徑。搬進來過的不再蓋掉（之後在新網址的進度比較新）；
 * 拿不到、解不開的照樣去（只是沒有帶到資料）
 */
export async function moveIn(o: { ls: Storage; api: string; hash: string; fetcher?: typeof fetch }): Promise<{ to: string; moved: number }> {
  const m = parseMoveHash(o.hash);
  if (!m) return { to: '/', moved: 0 };
  try {
    const res = await post(o.fetcher ?? fetch, `${o.api}/api/site-move/take`, { id: m.id });
    if (!res.ok) return { to: m.to, moved: 0 };
    const { data } = (await res.json()) as { data?: unknown };
    if (typeof data !== 'string') return { to: m.to, moved: 0 };
    const all = await unseal(data, m.key);
    if (o.ls.getItem(LS_MOVED_IN)) return { to: m.to, moved: 0 };
    let moved = 0;
    for (const [k, v] of Object.entries(all)) {
      if (SKIP_KEYS.includes(k)) continue;
      o.ls.setItem(k, v);
      moved++;
    }
    o.ls.setItem(LS_MOVED_IN, String(Date.now()));
    return { to: m.to, moved };
  } catch {
    return { to: m.to, moved: 0 };
  }
}
