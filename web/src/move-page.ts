/**
 * 搬家頁（move.html，2026-12-21 雷達首頁改成 current.taipeiopen.com）：
 * 舊網址（functions/_middleware.ts 把網頁換成這頁）→ 帶走設定、轉到新網址；新網址的 /move.html#m=… → 拿回設定、去原本要去的地方
 */
import { API_BASE } from './api';
import { moveIn, moveOut, OLD_HOST } from './site-move';

async function run(): Promise<void> {
  if (location.hostname === OLD_HOST) {
    location.replace(await moveOut({ ls: localStorage, api: API_BASE, path: location.pathname + location.search + location.hash }));
    return;
  }
  const { to } = await moveIn({ ls: localStorage, api: API_BASE, hash: location.hash });
  location.replace(to);
}

void run().catch(() => location.replace('/'));
