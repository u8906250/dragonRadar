/**
 * Threads 帳號的公開名稱和簡介：貼文找不到地點時，從發文的店家帳號、或貼文標記的店家帳號（「由 @luguocafe 代為發放」）
 * 找店名、地址，當成提示再判讀一次。台派雷達另外用店家自己帳號的簡介補台派、營業時間（v1.768）。
 * 簡介本身只拿來判讀，不存下來、不顯示；從簡介讀出來的地址、營業時間跟貼文讀的一樣存成那一筆的資料。
 */
import { decodeEntities } from './text';

export interface ThreadsProfile {
  username: string;
  /** 顯示名稱；跟帳號一樣時是 null */
  name: string | null;
  bio: string | null;
}

const meta = (html: string, prop: string): string | null => {
  const m = new RegExp(`<meta[^>]+property="${prop}"[^>]+content="([^"]*)"`).exec(html) ?? new RegExp(`<meta[^>]+content="([^"]*)"[^>]+property="${prop}"`).exec(html);
  return m ? decodeEntities(m[1]) : null;
};

/** 解析帳號頁的 og:title（「名稱 (@帳號) • Threads, Say more」，中文是「名稱（@帳號） • Threads，暢所欲言」）和 og:description（「追蹤數 • 貼文數 • 簡介 See the latest…」） */
export function parseProfileHtml(html: string, username: string): ThreadsProfile | null {
  const title = meta(html, 'og:title');
  const desc = meta(html, 'og:description');
  if (!title && !desc) return null;
  // 中文的帳號頁用全形括號：「小茶圈 yoricha 金華總店（@yoricha_official） • Threads，暢所欲言」（2026-12-01 起讀不到名稱）
  const rawName = title ? /^(.*?)\s*[(（]\s*[@＠][A-Za-z0-9_.]+\s*[)）]/.exec(title)?.[1]?.trim() : null;
  const name = rawName && rawName.toLowerCase() !== username.toLowerCase() ? rawName : null;
  const bio =
    desc
      ?.replace(/^\s*[\d.,]+\s*[KMkm萬]?\s*(?:Followers?|位粉絲|粉絲)\s*•\s*(?:[\d.,]+\s*[KMkm萬]?\s*(?:Threads?|則串文|串文)\s*[•.。]?\s*)?/, '')
      .replace(/\s*See the latest conversations with @[A-Za-z0-9_.]+\.?(?:\.\.|…)?\s*$/, '')
      .replace(/\s*[。.]?\s*查看 @[A-Za-z0-9_.]+ .*?最新對話。?\s*$/, '')
      // 簡介太長時 Threads 截掉後面：「…。查看 @帳號...」
      .replace(/\s*[。.]?\s*查看 @[A-Za-z0-9_.]+\s*(?:\.\.\.|…)\s*$/, '')
      .trim() || null;
  // 沒有簡介、名稱又跟帳號一樣：沒有線索
  if (!name && (!bio || /^[\d.,]+\s*[KMkm萬]?\s*(?:Followers?|粉絲)/.test(bio))) return { username, name: null, bio: null };
  return { username, name, bio: bio && bio.length > 300 ? `${bio.slice(0, 300)}…` : bio };
}

/**
 * 貼上的 Threads 個人頁連結（threads.com/@帳號，後面沒有 /post/ 這些）：帳號（小寫）；不是個人頁是 null。
 * 2026-11-30 使用者問直接貼個人頁能不能判斷台派店家：台派雷達、書店雷達、美食品味收（reports.ts submitProfile）
 */
export function parseThreadsProfileUrl(input: string): string | null {
  const m = /https?:\/\/(?:www\.)?threads\.(?:com|net)\/@([A-Za-z0-9_.]{1,30})\/?(?:\?[^\s#]*)?(?:#\S*)?(?=\s|$)/i.exec(input.trim());
  return m ? m[1].toLowerCase() : null;
}

export type ProfileFetch = { status: 'ok'; profile: ThreadsProfile } | { status: 'gone' } | { status: 'error' };

/** 讀帳號頁：找不到帳號（404）是 gone，讀不到、看不懂是 error（不當成帳號不見了） */
export async function fetchProfilePage(username: string, timeoutMs = 8000): Promise<ProfileFetch> {
  if (!/^[A-Za-z0-9_.]{1,30}$/.test(username)) return { status: 'gone' };
  try {
    const res = await fetch(`https://www.threads.com/@${username}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)', 'accept-language': 'zh-TW,zh;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 404) return { status: 'gone' };
    if (!res.ok) return { status: 'error' };
    const profile = parseProfileHtml(await res.text(), username);
    return profile ? { status: 'ok', profile } : { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

/** 管理者檢查用：帳號頁原本的 og:title、<title>、og:description（名稱讀不到時看格式） */
export async function fetchProfileMeta(username: string, timeoutMs = 8000): Promise<{ status: number; ogTitle: string | null; title: string | null; ogDescription: string | null } | null> {
  if (!/^[A-Za-z0-9_.]{1,30}$/.test(username)) return null;
  try {
    const res = await fetch(`https://www.threads.com/@${username}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)', 'accept-language': 'zh-TW,zh;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const html = await res.text();
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? null;
    return { status: res.status, ogTitle: meta(html, 'og:title'), title: title ? decodeEntities(title) : null, ogDescription: meta(html, 'og:description') };
  } catch {
    return null;
  }
}

export async function fetchThreadsProfile(username: string, timeoutMs = 8000): Promise<ThreadsProfile | null> {
  const r = await fetchProfilePage(username, timeoutMs);
  return r.status === 'ok' ? r.profile : null;
}

/** 貼文是店家自己發的（「本店」「歡迎來店」「我們有就可以領」「直接跟我們說要哪一款」）：發文帳號就是店家 */
const OWN_SHOP_RE = /本店|店內|店裡|小店|本攤|我們店|來店|到店|門市|本館|店休|公休|櫃檯|櫃台|店員|營業時間|跟我們(?:說|拿|領)|找我們|我們有就/;
/** 發文的人自己在發（「今天發放」「開放索取」「歡迎來拿」「限擇一」）：沒寫地點時，地點多半就是發文帳號的店、服務處 */
const SELF_GIVE_RE = /(?:今[天日]|現在|即日起)\s*(?:開始)?\s*(?:發放|開放)|發放中|開放(?:大家)?(?:索取|領取)|歡迎(?:大家)?(?:索取|領取|來拿|來領)|擇一/;
/** 標記的帳號前後有這些字，才當成店家（「由挺台店家 @luguocafe 代為發放」「在 @xxx 領取」） */
const SHOP_BEFORE_RE = /店|館|坊|咖啡|餐|攤|市集|代為|代發|在|到|地點|地址/;
const SHOP_AFTER_RE = /代為|代發|領取|索取|店|館|坊|咖啡|餐|攤/;

/**
 * 要查哪些帳號：店家自己發的、發文的人自己在發的查發文帳號；標記的帳號旁邊寫了店家、發放、領取的也查。最多 max 個。
 * loose（台派雷達）：發文帳號、標記的帳號都查（推薦文常只寫「推 @店家」）；是不是店家自己的帳號由判讀決定
 */
export function profileCandidates(text: string, author: string | null, max = 2, loose = false): string[] {
  const out: string[] = [];
  if (author && (loose || OWN_SHOP_RE.test(text) || SELF_GIVE_RE.test(text))) out.push(author);
  for (const m of text.matchAll(/@([A-Za-z0-9_.]{2,30})/g)) {
    const u = m[1].replace(/\.+$/, '');
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 6), at);
    const after = text.slice(at + m[0].length, at + m[0].length + 10);
    if ((loose || SHOP_BEFORE_RE.test(before) || SHOP_AFTER_RE.test(after)) && !out.includes(u)) out.push(u);
  }
  return out.slice(0, max);
}

/** 名稱看起來是店名的字（帳號是店名時才換成名稱；名稱只是人名、口號的不換） */
const STORE_NAME_RE = /店|館|坊|屋|社|室|舍|所|廳|堂|行|號|咖啡|珈琲|茶|酒|餐|食|飯|麵|包|烘焙|甜點|蛋糕|冰|書|花|居|小舖|小鋪|工作|cafe|coffee|bakery|bar|bistro|kitchen|studio|shop|store|house|books?|brew|tea|deli|food|eat/i;
/** 顯示名稱整理成店名：去掉表情符號、「｜」後面的介紹，最多 40 字 */
export function storeNameOf(name: string): string | null {
  const s = name
    .split(/\s*[｜|]\s*/)[0]
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s ? [...s].slice(0, 40).join('') : null;
}
const foldHandle = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/**
 * 店名是帳號（@ 後面的英文，例如「chillman.coffee」）、那個帳號有取名稱、名稱看起來是店名（有店、咖啡這些字，或跟帳號的英文一樣）時，
 * 回傳要改用的名稱；不用改是 null（2026-12-01 使用者說帳號的標題可以用就不要用帳號名稱）
 */
export function nameInsteadOfHandle(title: string, profiles: ThreadsProfile[]): string | null {
  // 店名整個就是帳號（只有英文、數字、「.」「_」）才換
  const raw = title.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9._]+$/.test(raw)) return null;
  const t = foldHandle(raw);
  const p = profiles.find((x) => foldHandle(x.username) === t);
  const name = p?.name ? storeNameOf(p.name) : null;
  if (!name || name === raw) return null;
  const n = foldHandle(name);
  const sameLetters = n.length >= 4 && (t.includes(n) || n.includes(t));
  return STORE_NAME_RE.test(name) || sameLetters ? name : null;
}
/**
 * 判讀把店名填成帳號的顯示名稱，可是顯示名稱只是一個英文名字或暱稱（看不出是店）、簡介第一行看起來是店名時，改用簡介第一行
 * （2026-12-09 @namoh_haomi 名稱「Namo」、簡介第一行是店名、第二行是地址；判讀說明也寫了，模型還是用名稱）
 */
export function bioNameInsteadOfPlainName(title: string, profiles: ThreadsProfile[]): string | null {
  const t = title.trim();
  // 店名本身看起來就是店（有店、咖啡、食這些字）：不換
  if (!t || STORE_NAME_RE.test(t)) return null;
  // 只有一個英文名字（可以有空格、點），或兩三個字的中文暱稱
  if (!/^[A-Za-z][A-Za-z.' -]{0,15}$/.test(t) && !/^\p{Script=Han}{1,3}$/u.test(t)) return null;
  const p = profiles.find((x) => x.name && x.bio && storeNameOf(x.name) === t);
  const line = p?.bio?.split(/\n/)[0]?.trim() ?? '';
  // 第一行是一串介紹（｜、、隔開的）、地址、營業時間（有數字）、自我介紹的句子（我、喜歡、分享…）不算
  if (/[｜|、,，・/]|\d/.test(line) || /我|喜歡|熱愛|分享|生活|日常|和|是/.test(line)) return null;
  const name = storeNameOf(line);
  return name && [...name].length >= 4 && [...name].length <= 20 && STORE_NAME_RE.test(name) ? name : null;
}
/** 個人頁回報的內容（reports.ts profilePostText）讀回帳號的名稱 */
export function profileOfPostText(username: string, text: string): ThreadsProfile {
  const name = /^名稱：(.+)$/m.exec(text)?.[1]?.trim() ?? null;
  return { username, name: name && name.toLowerCase() !== username.toLowerCase() ? name : null, bio: null };
}

/** 給判讀用的提示文字 */
export function profileHintText(profiles: ThreadsProfile[]): string | null {
  const lines = profiles.filter((p) => p.name || p.bio).map((p) => `@${p.username}：${p.name ? `名稱「${p.name}」` : ''}${p.name && p.bio ? '；' : ''}${p.bio ? `簡介「${p.bio.replace(/\s+/g, ' ')}」` : ''}`);
  return lines.length > 0 ? lines.join('\n') : null;
}
