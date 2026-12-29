/**
 * 找地點的框貼 Google 地圖的連結、座標（2026-12-24 使用者說四個功能都做：站內搜尋找不到他的飯店，要能貼 Google 地圖連結定位）。不碰畫面、不連網，worker 也用（mapLink.ts）。
 *
 * - 完整的連結：地點的座標（!3d…!4d…）最準，再來是 q=緯度,經度，最後才是畫面中間（@緯度,經度）
 * - 手機分享的短連結（maps.app.goo.gl）：伺服器問它轉到哪裡（mapLink.ts），再用這裡讀
 * - 轉過去常常沒有座標，只有地點代碼（0x…:0x…）：前半段是 S2 格子的編號，算得出大概位置。實測一般店家差 100 公尺以內，
 *   大景點差到 2 公里多（代碼是當初建的時候的位置），所以標成 rough，用的地方先拿名稱在附近找，找不到才用
 */
import type { LatLng } from './geo';

export interface MapSpot {
  name: string;
  /** 名稱後面的地址 */
  place: string;
  at: LatLng | null;
  /** 只是大概的位置（從地點代碼算的、畫面中間） */
  rough: boolean;
}

const ok = (lat: number, lng: number): LatLng | null => (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 85 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 } : null);

/** 「18.7946, 98.9819」「18.7946,98.9819」；度分秒的「18°47'40.8"N 98°58'54.9"E」（Google 地圖長按出現的兩種） */
export function readCoords(text: string): LatLng | null {
  const t = text.trim().replace(/^[(（]|[)）]$/g, '').replace(/，/g, ',');
  const d = /^(-?\d{1,2}\.\d{2,})\s*,?\s+(-?\d{1,3}\.\d{2,})$|^(-?\d{1,2}\.\d{2,}),(-?\d{1,3}\.\d{2,})$/.exec(t);
  if (d) return ok(Number(d[1] ?? d[3]), Number(d[2] ?? d[4]));
  const m = /^(\d{1,2})°\s*(\d{1,2})['′’]\s*([\d.]+)["″”]\s*([NS])[\s,]+(\d{1,3})°\s*(\d{1,2})['′’]\s*([\d.]+)["″”]\s*([EW])$/i.exec(t);
  if (!m) return null;
  const deg = (a: string, b: string, c: string, neg: boolean): number => (Number(a) + Number(b) / 60 + Number(c) / 3600) * (neg ? -1 : 1);
  return ok(deg(m[1], m[2], m[3], /s/i.test(m[4])), deg(m[5], m[6], m[7], /w/i.test(m[8])));
}

/** 短連結：要問伺服器轉到哪裡 */
export const isShortLink = (u: URL): boolean => u.protocol === 'https:' && (u.hostname === 'maps.app.goo.gl' || (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/')));
/** google.com、google.com.tw、maps.google.co.th … 的地圖 */
export const isMapUrl = (u: URL): boolean => /^https?:$/.test(u.protocol) && /^(?:www\.|maps\.)?google\.(?:com(?:\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2})$/.test(u.hostname) && (u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'));

/** 打的字裡有沒有地圖的連結：手機分享時前面常常帶著店名（「Baannalin Hometel https://maps.app.goo.gl/…」） */
export function findMapLink(text: string): { url: URL; name: string } | null {
  const m = /https?:\/\/[^\s<>"]+/.exec(text);
  if (!m) return null;
  let url: URL;
  try {
    url = new URL(m[0]);
  } catch {
    return null;
  }
  return isShortLink(url) || isMapUrl(url) ? { url, name: text.slice(0, m.index).replace(/\s+/g, ' ').trim() } : null;
}

// S2 格子的編號 → 位置（Hilbert 曲線，30 層）
const TO_IJ = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]];
const TURN = [1, 0, 0, 3];
/** 地點代碼的前半段（16 進位）→ 大概位置 */
export function cellSpot(hex: string): LatLng | null {
  if (!/^[0-9a-f]{12,16}$/i.test(hex)) return null;
  const id = BigInt(`0x${hex}`);
  const face = Number(id >> 61n);
  if (face > 5) return null;
  let turn = face & 1;
  let i = 0;
  let j = 0;
  for (let k = 0; k < 30; k++) {
    const pos = Number((id >> BigInt(59 - 2 * k)) & 3n);
    const ij = TO_IJ[turn][pos];
    i = i * 2 + (ij >> 1);
    j = j * 2 + (ij & 1);
    turn ^= TURN[pos];
  }
  const flat = (n: number): number => {
    const s = (n + 0.5) / 2 ** 30;
    return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3;
  };
  const u = flat(i);
  const v = flat(j);
  const [x, y, z] = [[1, u, v], [-u, 1, v], [-u, -v, 1], [-1, -v, -u], [v, -1, -u], [v, u, -1]][face];
  return ok((Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, (Math.atan2(y, x) * 180) / Math.PI);
}

const text = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).replace(/\s+/g, ' ').trim();
  } catch {
    return s;
  }
};

/** 讀完整的 Google 地圖連結；不是一個地點的（路線、只有搜尋的字）回 null */
export function readMapUrl(u: URL): MapSpot | null {
  if (!isMapUrl(u) || /^\/maps\/dir\b/.test(u.pathname)) return null;
  const path = u.pathname;
  const all = path + u.search;
  const query = u.searchParams.get('q') ?? u.searchParams.get('query') ?? u.searchParams.get('destination') ?? '';
  const named = /\/maps\/(?:place|search)\/([^/@]+)/.exec(path);
  const words = named ? text(named[1]) : query.trim();
  const typed = readCoords(words) ?? readCoords(u.searchParams.get('ll') ?? '');
  // 名稱是座標的（丟大頭針）不當名稱
  const said = readCoords(words) || /^[\d°'"′″.\s,NSEW+-]+$/i.test(words) ? '' : words;
  // 「店名, 地址, 城市」：第一段是名稱
  const parts = said.split(/,\s*|，/);
  // 「11, Ponganes Coffee Roasters, 2 …」：前面多了門牌號碼（2026-12-29 使用者貼的）
  if (parts.length > 2 && /^\d{1,5}(?:\/\d{1,5})?$/.test(parts[0].trim())) parts.shift();
  const [first, ...rest] = parts;
  const base = { name: first.trim(), place: rest.join(', ').trim() };
  const pin = [...all.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)].pop();
  const exact = (pin && ok(Number(pin[1]), Number(pin[2]))) || typed;
  if (exact) return { ...base, at: exact, rough: false };
  const code = /(?:!1s|ftid=)0x([0-9a-f]+)(?::|%3A)0x[0-9a-f]+/i.exec(all);
  const cell = code && cellSpot(code[1]);
  if (cell) return { ...base, at: cell, rough: true };
  const view = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(path);
  const mid = view && ok(Number(view[1]), Number(view[2]));
  if (mid) return { ...base, at: mid, rough: true };
  return base.name ? { ...base, at: null, rough: true } : null;
}
