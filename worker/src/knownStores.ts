/**
 * 查地點時參考台派雷達上的店家（2026-12-31 使用者說活動雷達查地址也可以參考台派雷達的地圖）：
 * 活動常辦在店裡，小店在 OpenStreetMap 上多半查不到、或查到別縣市同名的，台派雷達上的位置是看過的。
 * - 地點寫的是店名：matchStore。整個地點就是那家店的（exact）比地圖先用；只是裡面有寫到店名的，地圖查不到才用
 * - 地點寫了門牌、地圖上沒有那個門牌：storeAtAddress，同一個門牌的店家；或店名一樣、同一條路的（storeOnStreet）
 * - 雷達上的搜尋（geo-search.ts）：findStores，打店名（一部分也可以）找得到
 * 只用有確切位置的店家（約略位置的不用）；縣市、區、分店名對不上，或好幾家分不出是哪一家的都不用
 */
import { parseTwAddress, type TwAddress } from './address';
import type { Env } from './env';
import { nameCore, storeKey } from './storeNames';

export interface KnownStore {
  id: number;
  title: string;
  place: string;
  lat: number;
  lng: number;
}

/** 一則貼文好幾場、一次定位好幾個地方時不用每次重讀 */
const KEEP_MS = 60_000;
const kept = new WeakMap<object, { at: number; stores: KnownStore[] }>();

export async function knownStores(env: Env): Promise<KnownStore[]> {
  const old = kept.get(env.DB);
  if (old && Date.now() - old.at < KEEP_MS) return old.stores;
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.title, e.place_text AS place, e.lat, e.lng FROM events e JOIN posts p ON p.id = e.post_id
      WHERE p.module = 'taipai' AND e.kind = 'store' AND e.status IN ('upcoming', 'active') AND e.lat IS NOT NULL AND e.lng IS NOT NULL AND e.approx_area IS NULL
      ORDER BY e.id LIMIT 3000`,
  ).all<KnownStore>();
  const stores = results ?? [];
  kept.set(env.DB, { at: Date.now(), stores });
  return stores;
}

const norm = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/臺/g, '台');
const HAN_ONLY = /^\p{Script=Han}+$/u;
const CITY = '(?:台北|新北|桃園|台中|台南|高雄|基隆|新竹|嘉義|苗栗|彰化|南投|雲林|屏東|宜蘭|花蓮|台東|澎湖|金門|連江)';
const CITY_WORD = new RegExp(`${CITY}[市縣]`);
/** 沒寫「市」「縣」的：一段字的開頭（「台中大里 …」）；新北投不是新北 */
const CITY_START = new RegExp(`(?<![^\\s\\p{P}])(?!新北投)${CITY}`, 'u');
const CITY_G = new RegExp(`(?:台灣)?${CITY}[市縣]`, 'g');
/** 縣市（前兩個字）；沒寫是 null */
const cityOf = (s: string): string | null => (CITY_WORD.exec(norm(s)) ?? CITY_START.exec(norm(s)))?.[0].slice(0, 2) ?? null;
/** 「大同區」；「園區」「社區」不算 */
const districtOf = (s: string): string | null => /(?:[市縣]|^|[\s\p{P}\d])([\u4e00-\u9fff]{1,2})區(?!域)/u.exec(norm(s))?.[1] ?? null;
const clash = (a: string | null, b: string | null): boolean => a !== null && b !== null && a !== b;
/** 縣市、區對得上（有一邊沒寫就不比） */
const sameArea = (place: string, store: KnownStore): boolean => !clash(cityOf(place), cityOf(store.place)) && !clash(districtOf(place), districtOf(store.place));

/** 夠不夠特別，可以只看名字認出是哪一家：拿掉「咖啡」「書店」、地名之後還有 2 個中文字、或 5 個英數字 */
const special = (name: string): boolean => {
  const core = nameCore(name);
  return HAN_ONLY.test(core) ? [...core].length >= 2 && [...storeKey(name)].length >= 3 : core.length >= 5;
};

/** 一家店會被怎麼寫：整個店名、「｜」「（」前面那段、那一段只寫中文或只寫英文的 */
export function namesOf(title: string): string[] {
  const t = norm(title);
  const first = t.split(/[|·・()[\]【】/]|\s[-–—]|[-–—]\s/).map((x) => x.trim()).find(Boolean) ?? t;
  const names = [t, first, first.replace(/[^\p{Script=Han}\d]+/gu, ' '), first.replace(/[^\p{Script=Latin}\d&'. ]+/gu, ' ')];
  return [...new Set(names.filter(special).map(storeKey))];
}

const namesKept = new WeakMap<KnownStore, string[]>();
function storeNames(store: KnownStore): string[] {
  let names = namesKept.get(store);
  if (!names) namesKept.set(store, (names = namesOf(store.title)));
  return names;
}

/** 地點拆成一段一段（拿掉縣市、樓層、「門口」「旁邊」） */
function tokensOf(place: string): string[] {
  return norm(place)
    .replace(CITY_G, ' ')
    .replace(/(?:地下|b)?[\d一二三四五六七八九十]+(?:樓|f(?![a-z]))(?:之\d+)?|地下室|\d+號?出口/g, ' ')
    .split(/[\s\p{P}\p{S}]+/u)
    .flatMap((x) => {
      const t = x.replace(/(?:門口|旁邊|店內|店裡|對面|附近|旁|前)$/, '');
      // 「大同區角公園咖啡」
      const m = /^([\u4e00-\u9fff]{2}區)(.{2,})$/u.exec(t);
      return m ? [m[1], m[2]] : t ? [t] : [];
    })
    .slice(0, 14);
}

const DISTRICT = /^[\u4e00-\u9fff]{2}區$/;
/** 在別的地方擺攤的，不是在店裡 */
const STALL = /攤|市集|快閃|展位|園遊會/;

interface Written {
  tokens: string[];
  /** 連續幾段接起來的字 → 除了這幾段之外還寫了別的東西（地名不算） */
  runs: Map<string, boolean>;
  all: string;
  /** 拿掉區之後剩下的 */
  bare: string;
  city: string | null;
}
function readPlace(place: string): Written {
  const tokens = tokensOf(place);
  const runs = new Map<string, boolean>();
  for (let i = 0; i < tokens.length; i++)
    for (let j = i; j < Math.min(tokens.length, i + 7); j++) {
      const rest = [...tokens.slice(0, i), ...tokens.slice(j + 1)].filter((t) => !DISTRICT.test(t)).join(' ');
      const k = storeKey(tokens.slice(i, j + 1).join(''));
      runs.set(k, nameCore(rest).length >= 2 && runs.get(k) !== false);
    }
  return { tokens, runs, all: storeKey(tokens.join('')), bare: storeKey(tokens.filter((t) => !DISTRICT.test(t)).join('')), city: cityOf(place) };
}
/** 這個地點寫的就是這家店嗎：exact 整個地點就是店名（其他只剩地名）；inside 裡面有寫到 */
function howNamed(w: Written, store: KnownStore, names: string[]): 'exact' | 'inside' | null {
  // 整個地點剛好就是整個店名：短的、普通的（「叫咖啡」「CUP」）也算；只有兩個字的（「厝邊」）要有寫縣市
  if (w.bare === storeKey(store.title) && ([...w.bare].length >= 3 || (w.bare.length === 2 && w.city !== null))) return 'exact';
  const found = names.filter((n) => w.runs.has(n));
  if (found.some((n) => w.runs.get(n) === false)) return 'exact';
  if (STALL.test(w.all) && !STALL.test(store.title)) return null;
  return found.length > 0 || names.some((n) => [...n].length >= 4 && w.all.includes(n)) ? 'inside' : null;
}

/** 地點寫了分店（「角公園咖啡 大安店」），這家店的店名、地址都沒有那個分店的字：不是這一家 */
function otherBranch(tokens: string[], store: KnownStore): boolean {
  const own = storeKey(`${store.title}${store.place}`);
  return tokens.some((t) => {
    const b = /^([\u4e00-\u9fff]{2,4})(?:分店|店)$/.exec(t)?.[1];
    return !!b && !own.includes(b) && !own.includes(t);
  });
}

/** 好幾家：都在同一個地方（約 150 m）才用，不然分不出是哪一家 */
function onlyOne<T extends { store: KnownStore }>(hits: T[]): T | null {
  const [a, ...rest] = hits;
  return a && rest.every((b) => Math.abs(a.store.lat - b.store.lat) <= 0.0014 && Math.abs(a.store.lng - b.store.lng) <= 0.0014) ? a : null;
}

/** 地點寫的是台派雷達上的哪一家；places 是地點的幾種寫法（查詢用的、原文） */
export function matchStore(stores: KnownStore[], ...places: Array<string | null | undefined>): { store: KnownStore; exact: boolean } | null {
  const written = [...new Set(places.map((p) => p?.trim()).filter((p): p is string => !!p))];
  const parts = written.map(readPlace);
  const hits = stores.flatMap((store) => {
    const names = storeNames(store);
    const how = parts.map((w) => howNamed(w, store, names));
    if (!how.some(Boolean) || !written.every((p) => sameArea(p, store)) || parts.some((w) => otherBranch(w.tokens, store))) return [];
    return [{ store, exact: how.includes('exact') }];
  });
  const exact = hits.filter((h) => h.exact);
  return onlyOne(exact.length > 0 ? exact : hits);
}

const sameRaw = (a: string, b: string): boolean => a.replace(/[之-]/g, '-') === b.replace(/[之-]/g, '-');
/** 同一個門牌的店家（地圖上沒有那個門牌時用）：路、號碼一樣，縣市或區至少對得上一個 */
export function storeAtAddress(stores: KnownStore[], addr: TwAddress, city: string | null): KnownStore | null {
  const [c, d] = [(addr.city ?? city)?.replace(/臺/g, '台').slice(0, 2) ?? null, addr.district?.replace(/區$/, '') ?? null];
  const hits = stores.flatMap((store) => {
    const a = parseTwAddress(store.place);
    if (!a || a.street !== addr.street || !sameRaw(a.raw, addr.raw)) return [];
    const [sc, sd] = [cityOf(store.place), districtOf(store.place)];
    if (clash(c, sc) || clash(d, sd) || !((c && c === sc) || (d && d === sd))) return [];
    return [{ store }];
  });
  return onlyOne(hits)?.store ?? null;
}

/** 地點有店名也有門牌、門牌查不到：店名對得上、店家的地址也在那條路上的 */
export function storeOnStreet(stores: KnownStore[], addr: TwAddress, ...places: Array<string | null | undefined>): KnownStore | null {
  const road = addr.street.replace(/\d.*$/, '');
  return matchStore(
    stores.filter((s) => parseTwAddress(s.place)?.street.startsWith(road)),
    ...places,
  )?.store ?? null;
}

/** 搜尋用：exact 打的就是這家店；some 店名裡有打的字（2 個中文字、3 個英數字以上），開頭一樣的先，再照離畫面中間的遠近 */
export function findStores(stores: KnownStore[], q: string, near: { lat: number; lng: number } | null, max: number): { exact: KnownStore | null; some: KnownStore[] } {
  const hit = matchStore(stores, q);
  const exact = hit?.exact ? hit.store : null;
  const k = storeKey(norm(q));
  if ([...k].length < (HAN_ONLY.test(k) ? 2 : 3) || nameCore(q).length === 0) return { exact, some: [] };
  const far = (s: KnownStore): number => (near ? Math.hypot(s.lat - near.lat, (s.lng - near.lng) * 0.9) : 0);
  const some = stores
    .filter((s) => s !== exact)
    .map((s) => ({ s, at: storeKey(norm(s.title)).indexOf(k) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => Number(a.at > 0) - Number(b.at > 0) || far(a.s) - far(b.s))
    .slice(0, max)
    .map((x) => x.s);
  return { exact, some };
}
