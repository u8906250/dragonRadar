/**
 * 景點規劃的連結 current.taipeiopen.com/p/代碼（2026-12-23 自己排的規劃，不公開的只有拿到連結的人看得到）：
 * 給 LINE、Threads 這些讀預覽的看規劃名稱、幾天幾站，人打開就轉到景點雷達、打開那個規劃（/?plan=代碼）。
 * 不給搜尋引擎收錄、不快取（刪掉、改名稱馬上算數）；出發日期不寫在預覽裡
 */
interface PlanInfo {
  title: string;
  days: number;
  stops: Array<{ name: string }>;
}
const PROD_API = 'https://dragon-radar.happybadminton.workers.dev';
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export async function onRequestGet(ctx: { params: Record<string, string | string[]>; request: Request; env: Record<string, unknown> }): Promise<Response> {
  const origin = new URL(ctx.request.url).origin;
  const id = String(ctx.params.id);
  if (!/^[A-Za-z0-9]{16}$/.test(id)) return Response.redirect(`${origin}/?module=sights`, 302);
  const api = typeof ctx.env.API_BASE === 'string' && ctx.env.API_BASE ? ctx.env.API_BASE.replace(/\/$/, '') : PROD_API;
  let info: PlanInfo | null = null;
  let gone = false;
  try {
    const r = await fetch(`${api}/api/plans/${id}`);
    if (r.ok) info = (await r.json()) as PlanInfo;
    else gone = r.status === 404;
  } catch {
    // 後端連不上：照樣轉到雷達，雷達自己再抓一次
  }
  const target = `/?module=sights&plan=${id}`;
  const title = info ? info.title : gone ? '找不到這個規劃' : '景點規劃';
  const names = info ? info.stops.slice(0, 4).map((s) => s.name).join('、') : '';
  const desc = info ? `${info.days} 天・${info.stops.length} 站：${names}${info.stops.length > 4 ? '…' : ''}` : '打開景點雷達看看';
  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="same-origin">
<title>${esc(title)}｜景點雷達</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="景點雷達">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(`${origin}/p/${id}`)}">
<meta property="og:image" content="${esc(`${origin}/icon-1024.png`)}">
<meta name="twitter:card" content="summary">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p><a href="${esc(target)}">${esc(title)}</a></p>
</body>
</html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
