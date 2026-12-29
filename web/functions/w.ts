/**
 * 直接進 3D 的連結 current-radar.pages.dev/w（Cloudflare Pages Functions；2026-12-21 使用者問能不能從別的網站直接連到汪星的 3D，
 * 同一天改成進地球的 3D 國館）：給 LINE、Threads 這些讀預覽的看標題、說明、一張 3D 的圖（og-3d.jpg，地球的翠湖），
 * 人打開就轉到 /?open=3d（main.ts 直接打開地球的 3D 國館）。
 * 從 taipeiopen.com 連過來整個分頁待在 3D 的模式 2026-12-29 使用者說先拿掉（連結帶的 ?from= 不看了）
 */
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function onRequestGet(ctx: { request: Request }): Response {
  const url = new URL(ctx.request.url);
  const origin = url.origin;
  const target = '/?open=3d';
  const title = '3D 國館';
  const desc = '走進 3D 的國父紀念館（中山公園）走走看';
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
<meta property="og:url" content="${esc(`${origin}/w`)}">
<meta property="og:image" content="${esc(`${origin}/og-3d.jpg`)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(`${origin}/w`)}">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p><a href="${esc(target)}">走進 3D 國館</a></p>
</body>
</html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
