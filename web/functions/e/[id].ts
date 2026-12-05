/**
 * 分享活動的連結 current-radar.pages.dev/e/編號（Cloudflare Pages Functions；v1.688 使用者說的，網址不要出現後端的 workers.dev）：
 * 給 LINE、Threads 這些讀預覽的看活動標題、時間、地點（og:title、og:description），人打開就直接轉到雷達、選到那一則（/?event=編號）。
 * 活動資料在這裡跟後端拿（/api/share/編號），分享出去的網址、預覽都看不到後端的位址
 */
interface ShareInfo {
  id: number;
  module: string;
  ended: boolean;
  title?: string;
  kind?: string;
  topic?: string | null;
  startAt?: number;
  endAt?: number;
  allDay?: boolean;
  spot?: boolean;
  tz?: string | null;
  placeText?: string;
  /** 台派雷達的店家：營業時間 */
  hours?: string | null;
}

const PROD_API = 'https://dragon-radar.happybadminton.workers.dev';
const MODULE_NAMES: Record<string, string> = { current: '活動雷達', dog: '寵物友善', badminton: '羽球臨打', food: '美食雷達', work: '工作雷達', taipai: '台派雷達', books: '書店雷達', sights: '景點雷達', party: '政黨雷達' };

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** 「11/13（週五）19:00」；整天的只寫日期。國外的照當地時間 */
function when(info: ShareInfo): string {
  if (!info.startAt) return '';
  const tz = info.tz || 'Asia/Taipei';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('zh-TW', { timeZone: tz, month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(info.startAt * 1000))
      .map((p) => [p.type, p.value]),
  );
  const day = `${parts.month}/${parts.day}（${parts.weekday}）`;
  return info.allDay ? day : `${day}${parts.hour}:${parts.minute} 開始`;
}

export async function onRequestGet(ctx: { params: Record<string, string | string[]>; request: Request; env: Record<string, unknown> }): Promise<Response> {
  const origin = new URL(ctx.request.url).origin;
  const id = /^\d{1,12}$/.test(String(ctx.params.id)) ? String(ctx.params.id) : null;
  if (!id) return Response.redirect(`${origin}/`, 302);
  const api = typeof ctx.env.API_BASE === 'string' && ctx.env.API_BASE ? ctx.env.API_BASE.replace(/\/$/, '') : PROD_API;
  let info: ShareInfo | null = null;
  try {
    const r = await fetch(`${api}/api/share/${id}`);
    if (r.ok) info = (await r.json()) as ShareInfo;
  } catch {
    // 後端連不上：照樣轉到雷達，雷達自己找
  }
  const module = info?.module && MODULE_NAMES[info.module] ? info.module : 'current';
  const target = `/?event=${info?.id ?? id}${module !== 'current' ? `&module=${module}` : ''}`;
  const site = MODULE_NAMES[module];
  const live = info && !info.ended && info.title ? info : null;
  const store = info?.kind === 'store' || module === 'taipai' || module === 'books' || module === 'sights';
  // 政黨雷達的市政問題（2026-12-06）
  const issue = module === 'party';
  const title = live ? live.title! : info ? (issue ? '這個市政問題已經不在雷達上了' : store ? '這家店已經不在雷達上了' : '這個活動已經結束了') : issue ? '找不到這個市政問題' : store ? '找不到這家店' : '找不到這個活動';
  const desc = live
    ? // 店家沒有開始時間，寫營業時間
      (live.kind === 'store' ? [live.topic, live.hours ? `${module === 'sights' ? '開放時間' : '營業時間'} ${live.hours}` : null, live.placeText] : [live.topic, live.spot ? '固定據點' : null, when(live), live.placeText]).filter(Boolean).join('・')
    : '打開活動雷達，看看附近還有什麼活動';
  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}｜${esc(site)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(`${origin}/e/${id}`)}">
<meta property="og:image" content="${esc(`${origin}/icon-1024.png`)}">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="${esc(`${origin}/e/${id}`)}">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p><a href="${esc(target)}">打開${esc(site)}看「${esc(title)}」</a></p>
</body>
</html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' } });
}
