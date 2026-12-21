/**
 * 首頁「/」（2026-12-21 使用者說雷達首頁改成 current.taipeiopen.com，舊網址自動搬過去）：
 * 舊網址 current-radar.pages.dev 打開首頁（含 /?e=編號、/?open=3d 這些；/e/編號、/w 最後也轉到這裡）時，
 * 換成搬家頁 move.html：把這台的設定帶到新網址再轉過去（src/move-page.ts、src/site-move.ts）。
 * 只攔「/」：其他檔案（圖片、程式）不經過 Functions，_headers 照樣套得到。新網址、預覽網址照原本的首頁
 */
/** 搬家開關：新網址在 Cloudflare 設好、確認通了才打開（打開前舊網址照常用）；2026-12-21 current.taipeiopen.com 設好、確認過，打開 */
const MOVE_ON = true;
const OLD_HOST = 'current-radar.pages.dev';
const NEW_ORIGIN = 'https://current.taipeiopen.com';

type Ctx = { request: Request; next: () => Promise<Response>; env: { ASSETS: { fetch: (req: Request | URL | string) => Promise<Response> } } };

export async function onRequestGet(ctx: Ctx, on = MOVE_ON): Promise<Response> {
  const url = new URL(ctx.request.url);
  if (!on || url.hostname !== OLD_HOST) return ctx.next();
  // 不是瀏覽器打開網頁（讀預覽的機器人、很舊的瀏覽器）：直接轉到新網址同一個地方，不用帶資料
  if (ctx.request.headers.get('sec-fetch-dest') !== 'document') return Response.redirect(`${NEW_ORIGIN}/${url.search}`, 302);
  // Pages 把 /move.html 轉到 /move（漂亮網址）：轉了就跟過去拿
  let page = await ctx.env.ASSETS.fetch(new URL('/move.html', url));
  const loc = page.status >= 300 && page.status < 400 ? page.headers.get('location') : null;
  if (loc) page = await ctx.env.ASSETS.fetch(new URL(loc, url));
  if (!page.ok || !(page.headers.get('content-type') ?? '').startsWith('text/html')) return Response.redirect(`${NEW_ORIGIN}/${url.search}`, 302);
  return new Response(page.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
