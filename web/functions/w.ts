/**
 * 直接進 3D 的連結 current-radar.pages.dev/w（Cloudflare Pages Functions；2026-12-21 使用者問能不能從別的網站直接連到汪星的 3D，
 * 同一天改成進地球的 3D 國館）：給 LINE、Threads 這些讀預覽的看標題、說明、一張 3D 的圖（og-3d.jpg，地球的翠湖），
 * 人打開就轉到 /?open=3d（main.ts 直接打開地球的 3D 國館）。
 * 從合作網站連過來的（連結帶 ?from=代號，或從那個網站點過來）帶上 &from=代號：整個分頁待在 3D（不顯示離開、不能瞬間移動到別的星球、不能搭火箭，
 * 使用者說從 taipeiopen.com 連進去的不要顯示離開）。轉過去是用 location.replace，瀏覽器不會再帶「從哪裡來」，所以在這裡先看好
 */
const STAY_SITES: Record<string, RegExp> = { taipeiopen: /(^|\.)taipeiopen\.com$/i };

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** 從哪個合作網站來的（代號），不是就空字串 */
function siteOf(from: string | null, referer: string | null): string {
  if (from && Object.keys(STAY_SITES).includes(from)) return from;
  let host = '';
  try {
    host = referer ? new URL(referer).hostname : '';
  } catch {
    host = '';
  }
  return Object.keys(STAY_SITES).find((k) => STAY_SITES[k].test(host)) ?? '';
}

export function onRequestGet(ctx: { request: Request }): Response {
  const url = new URL(ctx.request.url);
  const origin = url.origin;
  const site = siteOf(url.searchParams.get('from'), ctx.request.headers.get('referer'));
  const target = `/?open=3d${site ? `&from=${site}` : ''}`;
  const title = '3D 國館';
  const desc = '走進 3D 的國父紀念館（中山公園）走走看';
  // 伺服器沒收到「從哪裡來」的話，網頁自己再看一次（document.referrer）
  const sites = JSON.stringify(Object.fromEntries(Object.entries(STAY_SITES).map(([k, r]) => [k, r.source])));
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
<script>(function () {
  var t = ${JSON.stringify(target)};
  if (t.indexOf('&from=') < 0) {
    try {
      var h = document.referrer ? new URL(document.referrer).hostname : '', s = ${sites};
      for (var k in s) if (new RegExp(s[k], 'i').test(h)) { t += '&from=' + k; break; }
    } catch (e) {}
  }
  location.replace(t);
})();</script>
</head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p><a href="${esc(target)}">走進 3D 國館</a></p>
</body>
</html>`;
  // 每個人「從哪裡來」不一樣：不要快取
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
