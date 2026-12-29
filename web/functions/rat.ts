/**
 * 直接進小遊戲「滅鼠行動」的連結 current.taipeiopen.com/rat（Cloudflare Pages Functions；2026-12-29 使用者說「幫我產生一個連結到滅鼠行動」）：
 * 給 LINE、Threads 這些讀預覽的看標題、說明、一張遊戲的圖（og-rat.jpg），人打開就轉到 /?open=rat（main.ts openInRat 直接打開遊戲）。
 * 跟 /w 同一套
 */
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function onRequestGet(ctx: { request: Request }): Response {
  const url = new URL(ctx.request.url);
  const origin = url.origin;
  const target = '/?open=rat';
  const title = '滅鼠行動';
  const desc = '在民權東路三段60巷噴水、撒網抓老鼠，把鼠洞全部封好才過關';
  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="活動雷達">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(`${origin}/rat`)}">
<meta property="og:image" content="${esc(`${origin}/og-rat.jpg`)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(`${origin}/rat`)}">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p><a href="${esc(target)}">玩滅鼠行動</a></p>
</body>
</html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
