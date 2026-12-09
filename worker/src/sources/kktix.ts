/**
 * 使用者貼上的 KKTIX 活動頁（2026-12-09 使用者說加，例子是喜劇俱樂部的多場次巡演）：robots.txt 允許讀
 * （主辦的 xxx.kktix.cc 沒有限制，kktix.com 是 Allow: /），但 kktix.com/events/… 會擋（403），只收主辦網址 xxx.kktix.cc/events/代碼。
 * 頁面附 schema.org Event（JSON-LD，eventpage.ts）：名稱、開始結束時間帶時區、場地名稱、地址；沒有介紹（用 meta description）、
 * 沒有線上或取消的欄位。
 * 多場次的頁面（一頁底下列好幾場，每場有自己的頁面）：JSON-LD 只寫一個籠統的範圍，改讀每一場自己的頁面
 * （使用者選的；隔 1 秒讀一頁，最多 KKTIX_MAX_SESSIONS 場）。
 * 線上活動（使用者選收進「線上」一段）：KKTIX 沒有欄位，線上課也常寫主辦的地址，照場地、名稱判斷（kktixOnline）
 */
import { decodeEntities } from './text';
import { PAGE_UA, pageTime, parseEventPage, type EventPage, type PageFetch, type PageSession } from './eventpage';

const URL_RE = /https?:\/\/([a-z0-9][a-z0-9-]{0,62})\.kktix\.cc\/events\/([A-Za-z0-9][A-Za-z0-9_-]{0,80})/i;
/** 主辦網址不是活動的（kktix.cc 自己的子網域） */
const NOT_ORG = new Set(['www', 'kktix', 'support', 'help', 'blog', 'api', 'assets']);
/** 多場次的頁面最多讀幾場 */
export const KKTIX_MAX_SESSIONS = 12;
/** 讀下一頁前等多久（一秒讀不到一頁） */
export const KKTIX_DELAY_MS = 1100;

/** id 是「主辦_活動代碼」（主辦是網址的子網域，不會有底線） */
export type KktixLink = { id: string };

/** 從貼上的文字找出 KKTIX 的活動頁（xxx.kktix.cc/events/代碼，後面的 /registrations/new、?utm_… 不管） */
export function parseKktixUrl(input: string): KktixLink | null {
  const m = URL_RE.exec(input);
  if (!m || NOT_ORG.has(m[1].toLowerCase())) return null;
  return { id: `${m[1].toLowerCase()}_${m[2]}` };
}

/** kktix.com/events/代碼（讀不到）：請回報的人改貼主辦的活動頁 */
export const isKktixMainUrl = (input: string): boolean => /https?:\/\/(?:www\.)?kktix\.com\/events\/[A-Za-z0-9]/i.test(input);

const split = (id: string): [string, string] => {
  const i = id.indexOf('_');
  return [id.slice(0, i), id.slice(i + 1)];
};
export const kktixPermalink = (id: string): string => {
  const [org, slug] = split(id);
  return `https://${org}.kktix.cc/events/${slug}`;
};

/** 場地寫的是線上（「線上」「Zoom」「YouTube 直播」…） */
const ONLINE_PLACE_RE = /^(?:線上|網路|online|zoom|youtube|google\s*meet|microsoft\s*teams|teams|webex|facebook|fb|直播|視訊)/i;
/** 名稱寫線上課、線上講座、直播課… */
const ONLINE_NAME_RE = /線上(?:課程?|講座|直播|分享會?|讀書會|工作坊|研討會|座談會?|發表會|說明會|活動|演唱會|音樂會|見面會|聚會|小聚)|直播(?:課程?|講座)|\bonline\b|\bwebinar\b/i;
/** 也有實體場的（「實體＋線上」）：照實體活動 */
const PHYSICAL_RE = /實體|現場|線下|in[- ]person/i;

/** 這一場是不是只有線上：場地沒寫、場地寫線上，或名稱寫線上課這類（又沒說有實體場） */
export function kktixOnline(s: Pick<PageSession, 'name' | 'venue' | 'address'>): boolean {
  const venue = s.venue ?? '';
  const address = s.address ?? '';
  if (!venue && !address) return true;
  if (PHYSICAL_RE.test(`${s.name} ${venue}`)) return false;
  return ONLINE_PLACE_RE.test(venue.trim()) || ONLINE_PLACE_RE.test(address.trim()) || ONLINE_NAME_RE.test(s.name);
}

/** 多場次的頁面列的每一場（場次清單的連結，不含自己）；單場的頁面沒有 */
export function kktixSessionLinks(html: string, id: string): string[] {
  const [org, slug] = split(id);
  const out: string[] = [];
  for (const m of html.matchAll(/class="event-info">\s*<a href="https?:\/\/([a-z0-9-]+)\.kktix\.cc\/events\/([A-Za-z0-9_-]+)"/gi)) {
    const child = `${m[1].toLowerCase()}_${m[2]}`;
    if (m[1].toLowerCase() === org && m[2] !== slug && !out.includes(child)) out.push(child);
  }
  return out;
}

/** 活動頁的 HTML → 活動資料（只看這一頁，不管場次清單）：介紹用 meta description；線上照 kktixOnline */
export function parseKktixPage(html: string, id: string): EventPage | null {
  const page = parseEventPage(html, id, false);
  if (!page) return null;
  const desc = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(html)?.[1] ?? /<meta\s+property="og:description"\s+content="([^"]*)"/i.exec(html)?.[1] ?? '';
  return {
    ...page,
    description: page.description || decodeEntities(desc).replace(/\s+/g, ' ').trim().slice(0, 1500),
    sessions: page.sessions.map((s) => ({ ...s, online: s.online || kktixOnline(s) })),
  };
}

/**
 * 多場次頁面的一場是一場演出：主辦常把結束時間的日期填錯（「台中 2/13 午」寫成 15:00 到 2/20 16:30），
 * 跨了一天以上的改成開始那天、照結束的時刻結束（不然會被當成連續好幾天的活動，每天各放一場）
 */
export function oneShow(s: PageSession): PageSession {
  if (!s.startDate || !s.endDate || pageTime(s.endDate) - pageTime(s.startDate) <= 86400) return s;
  const end = `${s.startDate.slice(0, 10)}${s.endDate.slice(10)}`;
  return pageTime(end) > pageTime(s.startDate) ? { ...s, endDate: end } : s;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type Got = { status: 'ok'; html: string } | { status: 'gone' } | { status: 'error'; message: string };
async function get(id: string): Promise<Got> {
  try {
    const res = await fetch(kktixPermalink(id), { headers: { 'user-agent': PAGE_UA, accept: 'text/html' }, redirect: 'follow' });
    if (res.status === 404 || res.status === 410) return { status: 'gone' };
    if (!res.ok) return { status: 'error', message: `HTTP ${res.status}` };
    return { status: 'ok', html: await res.text() };
  } catch (e) {
    return { status: 'error', message: String(e) };
  }
}

/**
 * 讀活動頁：404、410、頁面裡沒有活動資料是不見了。多場次的再一場一場讀（隔 KKTIX_DELAY_MS）：
 * 某一場不見了就少那一場，讀不到（不是不見）整個當讀不到（免得重讀時少了場次被當成改了內容）
 */
export async function fetchKktix(link: KktixLink, wait: (ms: number) => Promise<void> = sleep): Promise<PageFetch> {
  const top = await get(link.id);
  if (top.status !== 'ok') return top;
  const page = parseKktixPage(top.html, link.id);
  if (!page) return { status: 'gone' };
  const children = kktixSessionLinks(top.html, link.id).slice(0, KKTIX_MAX_SESSIONS);
  if (children.length === 0) return { status: 'ok', page };
  const sessions: PageSession[] = [];
  for (const child of children) {
    await wait(KKTIX_DELAY_MS);
    const r = await get(child);
    if (r.status === 'gone') continue;
    if (r.status === 'error') return r;
    const p = parseKktixPage(r.html, child);
    if (p) sessions.push(...p.sessions.map(oneShow));
  }
  if (sessions.length === 0) return { status: 'gone' };
  return { status: 'ok', page: { ...page, sessions } };
}
