import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { askModelJson } from '../src/extract';
import { GIFT_POST_DAY, GIFT_POST_HOUR, giftsFromPost, POST_GIFTS_MAX, readPostGifts } from '../src/giftPost';
import { ReportError } from '../src/reports';

/** 伴手禮貼上 Threads 貼文，AI 讀文字和照片抓重點（2026-12-29） */
const NOW = Date.UTC(2026, 11, 29, 4) / 1000;
const env = (counts: Record<string, number> = {}): Env =>
  ({ DB: { prepare: () => ({ bind: (k: string) => ({ k }) }), batch: async (l: Array<{ k: string }>) => l.map((x) => ({ results: [{ n: counts[x.k.split(':')[0]] ?? 1 }] })) } }) as unknown as Env;
const code = (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));
/** 800×600 的 PNG 檔頭 */
const png = new Uint8Array(900);
png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
new DataView(png.buffer).setUint32(16, 800);
new DataView(png.buffer).setUint32(20, 600);
const page = (text: string, pics: number): string =>
  `<div class="OuterContainerFull"><div class="HeaderContainer"><a class="HeaderLink"><span>foodie</span></a></div>${text ? `<div class="BodyTextContainer">${text}<div></div></div>` : ''}${Array.from({ length: pics }, (_, i) => `<img src="https://scontent.cdninstagram.com/v/t51.82787-15/${i}.png">`).join('')}</div>`;
const web = (html: string, photo = true) =>
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    if (u.includes('/share/')) return new Response(null, { status: 302, headers: { location: 'https://www.threads.com/@foodie/post/DhfCMhHDvn6' } });
    if (u.includes('/embed')) return new Response(html);
    return photo ? new Response(png, { headers: { 'content-type': 'image/png' } }) : new Response('no', { status: 403 });
  }));
const LINK = { url: '看這個 https://www.threads.com/share/IJkKuKZug' };
type Ask = typeof askModelJson;
const reply = (items: unknown, model = 'claude-haiku-4-5') => vi.fn(async () => ({ value: { items }, model })) as unknown as Ask & ReturnType<typeof vi.fn>;
afterEach(() => vi.unstubAllGlobals());

describe('讀貼文', () => {
  it('文字和前三張照片一起給 AI；回重點和完整的連結', async () => {
    web(page('聽說很好吃', 5));
    const ask = reply([{ name: '芭樂梅粉糖（Tai Thai）', place: '', points: '一盒 6 包' }]);
    expect(await giftsFromPost(env(), LINK, 'ip', NOW, ask)).toEqual({ link: 'https://www.threads.com/@foodie/post/DhfCMhHDvn6', items: [{ text: '芭樂梅粉糖（Tai Thai）', place: null, note: '一盒 6 包' }] });
    const [, , user, , , , images] = ask.mock.calls[0] as unknown as [Env, string, string, object, number, number, Array<{ type: string; data: string }>];
    expect(user).toContain('聽說很好吃');
    expect([images.length, images[0].type, atob(images[0].data).length]).toEqual([3, 'image/png', 900]);
  });
  it('只有照片的也讀；照片抓不到、備用模型不看圖都說只讀了文字；什麼都沒有說清楚', async () => {
    web(page('', 1));
    expect((await giftsFromPost(env(), LINK, 'ip', NOW, reply([{ name: '芒果乾' }]))).items).toEqual([{ text: '芒果乾', place: null, note: null }]);
    web(page('買了芒果乾', 1));
    expect((await giftsFromPost(env(), LINK, 'ip', NOW, reply([], '@cf/openai/gpt-oss-120b'))).textOnly).toBe(true);
    web(page('買了芒果乾', 1), false);
    expect((await giftsFromPost(env(), LINK, 'ip', NOW, reply([]))).textOnly).toBe(true);
    web(page('買了芒果乾', 0));
    expect(await giftsFromPost(env(), LINK, 'ip', NOW, reply([]))).not.toHaveProperty('textOnly');
    web(page('', 0));
    expect(await code(giftsFromPost(env(), LINK, 'ip', NOW, reply([])))).toBe(422);
  });
  it('自己寫了要買什麼：告訴 AI、只回一樣；影片說清楚，網站的小圖示不當照片', async () => {
    web(page('去泰國一定要買', 1));
    const ask = reply([{ name: 'Bruno', points: '布朗尼脆片' }, { name: '別的' }]);
    expect((await giftsFromPost(env(), { ...LINK, text: ' Bruno ' }, 'ip', NOW, ask)).items).toEqual([{ text: 'Bruno', place: null, note: '布朗尼脆片' }]);
    expect((ask.mock.calls[0] as unknown as string[])[2]).toContain('「Bruno」');
    const film = '<video></video><img src="https://static.cdninstagram.com/rsrc.php/yD/r/9s.webp">';
    web(page('存！買！', 0).replace(/<\/div>$/, `${film}</div>`));
    const r = await giftsFromPost(env(), LINK, 'ip', NOW, reply([]));
    expect([r.video, r.textOnly]).toEqual([true, undefined]);
    web(page('', 0).replace(/<\/div>$/, `${film}</div>`));
    await expect(giftsFromPost(env(), LINK, 'ip', NOW, reply([]))).rejects.toThrow('影片');
  });
  it('不是 Threads、讀不到、AI 壞掉、次數滿了', async () => {
    web('OuterErrorContainer');
    expect(await code(giftsFromPost(env(), { url: 'https://www.instagram.com/p/x' }, 'ip', NOW, reply([])))).toBe(400);
    expect(await code(giftsFromPost(env(), null, 'ip', NOW, reply([])))).toBe(400);
    expect(await code(giftsFromPost(env(), LINK, 'ip', NOW, reply([])))).toBe(422);
    web(page('買了芒果乾', 0));
    expect(await code(giftsFromPost(env(), LINK, 'ip', NOW, (async () => { throw new Error('down'); }) as unknown as Ask))).toBe(503);
    expect(await code(giftsFromPost(env({ gift: GIFT_POST_HOUR + 1 }), LINK, 'ip', NOW, reply([])))).toBe(429);
    expect(await code(giftsFromPost(env({ giftall: GIFT_POST_DAY + 1 }), LINK, 'ip', NOW, reply([])))).toBe(429);
  });
  it('整理 AI 回的：沒名稱、重複的拿掉，太長的切掉，最多十樣', () => {
    expect(readPostGifts({ items: [{ name: ' 芒果乾 ', place: 'null' }, { name: '芒果乾' }, { name: '' }, null, { name: '字'.repeat(99), points: '點'.repeat(300) }] }).map((x) => [[...x.text].length, x.place, [...(x.note ?? '')].length])).toEqual([[3, null, 0], [60, null, 120]]);
    expect(readPostGifts({ items: Array.from({ length: 20 }, (_, i) => ({ name: `第 ${i} 樣` })) })).toHaveLength(POST_GIFTS_MAX);
    expect(readPostGifts({ items: [{ name: '布朗尼', local: 'บราวนี่กรอบ', points: '60 克' }, { name: '糖', local: '飴' }] }).map((x) => x.note)).toEqual(['บราวนี่กรอบ，60 克', '飴']);
    expect(readPostGifts({})).toEqual([]);
  });
});
