/**
 * 手機分享的 Google 地圖短連結（maps.app.goo.gl）→ 地點的名稱和位置（2026-12-24 使用者說四個功能都做）：只問短連結轉到哪裡，不打開 Google 地圖的頁面。
 * 連結不存、不記是誰查的；次數跟搜尋地址一起算
 */
import { findMapLink, isMapUrl, isShortLink, readMapUrl, type MapSpot } from '../../web/src/map-link';
import type { Env } from './env';
import { countSearch } from './geo-search';
import { ReportError } from './reports';

const HOPS = 3;
const NOT_PLACE = '這個連結讀不到地點：在 Google 地圖點開那家店或那個地方，再按「分享」複製連結';

/** 轉過去的網址；轉到歐洲的同意頁時，真的連結在 continue */
function follow(to: string, from: URL): URL {
  try {
    const u = new URL(to, from);
    const next = u.hostname === 'consent.google.com' ? u.searchParams.get('continue') : null;
    return next ? new URL(next) : u;
  } catch {
    throw new ReportError(422, NOT_PLACE);
  }
}

export async function mapLink(env: Env, raw: unknown, ip: string, now: number, load: typeof fetch = fetch): Promise<MapSpot> {
  const link = typeof raw === 'string' && raw.length <= 2000 ? findMapLink(raw) : null;
  if (!link) throw new ReportError(400, '請貼 Google 地圖的連結');
  let url = link.url;
  if (isShortLink(url)) {
    await countSearch(env, ip, now);
    for (let i = 0; i < HOPS && isShortLink(url); i++) {
      let to: string | null;
      try {
        const r = await load(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'user-agent': env.NOMINATIM_USER_AGENT } });
        to = r.headers.get('location');
        await r.body?.cancel();
      } catch (e) {
        console.warn('map link', e instanceof Error ? e.message : String(e));
        throw new ReportError(503, '暫時打不開這個連結，請稍後再試');
      }
      if (!to) throw new ReportError(422, NOT_PLACE);
      url = follow(to, url);
      // 只跟著 Google 地圖走
      if (!isShortLink(url) && !isMapUrl(url)) throw new ReportError(422, NOT_PLACE);
    }
  }
  const spot = readMapUrl(url);
  if (!spot) throw new ReportError(422, NOT_PLACE);
  return { ...spot, name: spot.name || link.name };
}
