/**
 * /assets/*（vite 產生的程式、樣式，檔名帶內容的雜湊，快取一年）：Cloudflare Pages 找不到檔案時當成單頁網站回首頁（200、text/html），
 * _headers 的 /assets/* 又把它設成快取一年——剛部署完、那個地方還拿不到新檔案的時候打開，手機就把首頁當成主程式存一年，之後一直白畫面
 * （v1.919，2026-12-01 使用者的 Android Chrome 開不起來、無痕可以）。找不到（或拿到的是網頁）就回 404、不快取，下次打開再抓一次；
 * 拿得到的照樣快取一年（經過這裡的回應 _headers 不一定套得到，自己設）
 */
export async function onRequest(ctx: { request: Request; next: () => Promise<Response> }): Promise<Response> {
  const res = await ctx.next();
  const type = res.headers.get('content-type') ?? '';
  if (res.status === 200 && !type.startsWith('text/html')) {
    const out = new Response(res.body, res);
    out.headers.set('cache-control', 'public, max-age=31536000, immutable');
    return out;
  }
  // 304（瀏覽器問有沒有變）照原樣
  if (res.status === 304) return res;
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}
