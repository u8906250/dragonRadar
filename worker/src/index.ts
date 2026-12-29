import { getAccessToken, makeClient, saveAccessToken } from './client';
import type { Env } from './env';
import { purgeMoves, putMove, takeMove } from './siteMove';
import { fetchProfileMeta, fetchThreadsProfile } from './sources/profile';
import { DEFAULT_DURATION_SEC, ENDED_WORDS, MAX_FUTURE_SEC, MIN_CONFIDENCE, SPOT_MAX_DAYS, extendOpenSpots, getEvent, getPost, ingestAll, ingestKeyword, clearEventSnapshots, listEvents, locatePlaceForEvent, mergeIssues, mergeStores, moduleSpec, dropBacklogCopies, processBacklog, processPost, relocateApprox, relocateRouteStops, planPost, reprocessPost, OPEN_END_SEC, setEventTime, setManualTitle, setIssueClosed, setStoreHours, setStoreType, setTopic, storePost, takeDown, unmergeIssues, updateLifecycle, type EventRow, type PostRow } from './events';
import { cleanTopic, normalizeExtraction, runModel } from './extract';
import { geocode } from './geocode';
import { ingestNews, NEWS_FEEDS } from './sources/news';
import { listRoutes, syncVoyage, VOYAGE_PAGE } from './sources/voyage';
import { CURRENT_MAP_URL, type CurrentMapRoute } from './sources/currentmap';
import { mergeIntoOfficial } from './sources/merge';
import { apifyTrial } from './sources/apify';
import { fetchThreadsPost, resolveThreadsLink, shortcodeToUnix } from './sources/link';
import { fetchYoutubePost, parseYoutubePostUrl } from './sources/youtube';
import { accountInfo, deleteAccount, deletePasskey, deviceId, loginOptions, loginVerify, logout, purgeAccounts, registerOptions, registerVerify, sessionOf, setNickname } from './account';
import { claimCard, makeTransfer, myCards, pickReward, purgeCards, redeemTransfer, spendTaxi, spendTeleport, buyItem, creditReport, feedDog, walkDog } from './cards';
import { addIssueUpdate, adminDecideUpdate, adminListIssues, adminListUpdates, notifyPendingUpdate, purgeIssueUpdates } from './issueUpdates';
import { adminDecideSupport, adminListSupports, notifyPendingSupport, purgeTaipaiSupports } from './taipaiSupports';
import { adminListWishes, adminSetWish, markWishesSeen, myWishes, notifyWish, purgeWishes, submitTweak, submitWish, withdrawWish } from './wishes';
import { importNightShops, nightImportDeps, nightVenues, storedNightVenues, storeNightVenues, syncNightVenues } from './night';
import { importListStores, listImportDeps } from './storeList';
import { copyStore } from './copyStore';
import { classifyStoreSubs, fillStoreTags } from './storeSubs';
import { decideProposal, listProposals, rateProposal } from './civicProposals';
import { askAdvice, decideAdvice, listAdvice, rateAdvice, removeAdvice } from './civicAdvice';
import { addPhotos, askBuilder, builderState, checkText, purgeWoofJobs, startBuilder, stopBuilder } from './woofBuilder';
import { addBuild, buildVersions, inspectLand, listBuilds, ownBuildAct, removeBuild, restoreBuild, setBuildPublic, updateBuild } from './woofbuilds';
import { addParkMark, deleteParkMark, listParkMarks, listPublicParkMarks, parseParkMark, updateParkMark } from './parkmarks';
import { adminPending } from './adminPending';
import { adminLocate, applyFeedback, FEEDBACK_TOPICS, clearResolvedFeedback, deleteAdminSubscription, listFeedback, locateForFeedback, moveEventPlace, newTimes, notifyAdmins, purgeFeedback, saveAdminSubscription, setFeedbackStatus, setStoreHoursDirect, removeSightPhotoDirect, setStoreTagsDirect, setStoreTypeDirect, submitFeedback } from './feedback';
import { moduleOf } from './modules';
import { shareInfo } from './share';
import { ACCOUNT_RE, adminStats, publicStats, setHiddenAccount } from './stats';
import { PUSH_RADIUS_KM, PushError, b64urlEncode, deleteSubscription, encryptPayload, purgeSubscriptions, pushStarted, saveSubscription, sendPush, vapidKeys } from './push';
import { adminDecideReview, adminListReviews, assertEventReportsOpen, assertReportsOpen, adminView, confirmLink, editLink, ENDED_REPORTS_NEEDED, fillSupportTags, keepChosenTags, mergeTagsAt, locateForEdit, MAX_LINK_AGE_SEC, NOTES_CLOSED, ReportError, REPORTS_LOCKED, ipHash, judgeEstimate, myReports, notifyReview, purgeReports, recheckLinks, rejectLink, REPORT_POST_ID_RE, reportModules, requestReview, submitLink, supplementLink, supportStore, withdrawReport } from './reports';
import { D1Meter, isTransient, withResilientDb } from './db';
import { addressCacheKey, geocodeAddress, parseTwAddress } from './address';
import { adminBottleRejects, adminListBottles, adminSetBottle, deleteBottleRejects, moderate, moderatePhoto, purgeBottleReads, purgeBottleRejects, BOTTLE_MAX_WEIGHT, bottleInfo, bottlePhoto, bottlesEnabled, photosEnabled, readBottle, SEE_RADIUS_KM, deleteBottle, DRIFT_EVERY_SEC, driftBottles, dropBottle, listBottles, myBottles, PER_DEVICE_PER_DAY, PICK_RADIUS_M, pickBottle, proofFor, purgeBottles, reportBottle, SEA_AFTER_SEC, uncollectLetter, verifyProof, WOOF_STAY_SEC } from './bottles';
import { approveSpotRequest, autoReview, cancelSpotRequest, listSpotRequests, locatePlace, rejectSpotRequest, SPOT_MAX_AGE_SEC, spotRequestStatus, type ApproveBody, type SpotRequestRow } from './spots';
import { addUserKeyword, listActiveKeywords, listAllKeywords, MAX_ACTIVE_KEYWORDS, normalizeKeyword, parseKeywordList, toKeywordOut, touchKeywords } from './keywords';
import { listLearnedTags, setLearnedTag } from './learnedTags';
import { allTaipaiWords, cleanTaipaiWord, listTaipaiWords, setTaipaiWord } from './taipaiWords';
import { purgeGeoSearch, searchPlaces } from './geo-search';
import { giftsFromPost } from './giftPost';
import { mapLink } from './mapLink';
import { routeLegs } from './route-time';
import { finishRat, purgeRat, ratBoard, settleRat, startRat } from './rat';
import { addPlanPhoto, planPhoto, purgePlanPhotos } from './planPhotos';
import { askPlan } from './planAsk';
import { planFromText } from './planText';
import { createPlan, deletePlan, getPlan, myPlans, purgePlans, tickGift, tickTodo, updatePlan } from './plans';
import { listUnmapped, setCountryDismissed } from './countries';
import { STORE_TYPES } from './taipai';
import { BOOK_TYPES } from './books';
import { SIGHT_TYPES } from './sights';
import { ISSUE_TYPES } from './party';
import { PET_TYPES } from './pets';
import { purgeSightPhotos, sightPhoto } from './sightPhotos';
import { FOOD_SHOP_TYPES } from './food';
import { addFoodShop } from './shops';
import { HOURS_TEXT_MAX } from './hours';
import { storeTypeName } from './stores';
import { addCustomType, customTypes, deleteCustomType, loadCustomTypes, updateCustomType, type TypeScope } from './customTypes';
import { CALLBACK_PATH, DELETE_PATH, DELETION_STATUS_PATH, UNINSTALL_PATH, deletionStatus, handleCallback, handleDelete, handleUninstall, startAuth } from './oauth';
import { etagMatches, jsonResponse, nowSec, parseIsoToUnix } from './util';

const REFRESH_CRON = '0 3 * * 1';

function corsHeaders(env: Env, origin: string | null): Record<string, string> {
  const allowed = env.ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let allow = '';
  if (allowed.includes('*')) allow = '*';
  else if (origin && allowed.includes(origin)) allow = origin;
  else if (origin && /^https:\/\/[a-z0-9-]+\.current-radar\.pages\.dev$/.test(origin)) allow = origin;
  else allow = allowed[0] ?? '';
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-device,x-account',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

async function sha1Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 使用者回報會寫入的 API（管理者的不算） */
const REPORT_WRITE_RE = /^\/api\/(?:reports(?:\/(?:confirm|supplement|edit|locate|reject|review))?|events\/\d+\/(?:ended|feedback|locate|move|store-type|store-hours|store-tags|no-photo|updates)|spot-requests|food\/shops|sights\/spots)$/;

function isAdmin(req: Request, env: Env): boolean {
  if (!env.ADMIN_TOKEN) return false;
  const auth = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return !!m && m[1].trim() === env.ADMIN_TOKEN;
}

function num(v: string | null): number | undefined {
  if (v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'invalid JSON body');
  }
}

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * 要判讀很久的（回報、補充、修改）：手機放到背景、連線斷了也照樣做完、把結果存起來（v1.799；Cloudflare 斷線後最多再給 30 秒），
 * 網頁回到畫面再送一次就拿得到
 */
function finishEvenIfGone<T>(ctx: ExecutionContext, work: Promise<T>): Promise<T> {
  ctx.waitUntil(work.then(
    () => undefined,
    () => undefined,
  ));
  return work;
}

async function handle(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  // 管理者新增的類型（判讀、回報檢查、網頁的類型都要用）
  await loadCustomTypes(env);
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const now = nowSec();

  if (req.method === 'GET' && (path === '/' || path === '/api/health')) {
    const client = await makeClient(env);
    const open = reportModules(env.REPORTS_ENABLED);
    // types：管理者新增的類型（網頁的圖示、顏色、類型按鈕要用）
    const types = customTypes().map(({ key, label, scope, icon, color }) => ({ key, label, scope, icon, color }));
    return jsonResponse({ ok: true, mode: client.mode, time: now, version: env.APP_VERSION ?? 'dev', reports: open.length > 0, reportModules: open, types });
  }

  // 回報功能全部鎖住（REPORTS_ENABLED = "false"）：貼連結回報、確認、補充、說判讀錯、回報已發完、意見回饋都不收。
  // 只開部分模組時，各個 API 自己看是哪個模組的
  if (reportModules(env.REPORTS_ENABLED).length === 0 && req.method === 'POST' && REPORT_WRITE_RE.test(path)) {
    throw new HttpError(503, REPORTS_LOCKED);
  }

  // Threads 授權（給管理員綁定搜尋用的帳號）與 Meta 要求的解除授權、刪除資料回呼
  if (req.method === 'GET' && path === '/auth/threads/start') return startAuth(req, env);
  if (req.method === 'GET' && path === CALLBACK_PATH) return handleCallback(req, env);
  if (req.method === 'POST' && path === UNINSTALL_PATH) return handleUninstall(req, env);
  if (req.method === 'POST' && path === DELETE_PATH) return handleDelete(req, env);
  if (req.method === 'GET' && path === DELETION_STATUS_PATH) return deletionStatus(req);

  if (req.method === 'GET' && path === '/api/events') {
    const lat = num(url.searchParams.get('lat'));
    const lng = num(url.searchParams.get('lng'));
    const radiusKm = num(url.searchParams.get('radius_km')) ?? Number(env.DEFAULT_RADIUS_KM) ?? 80;
    const horizonH = num(url.searchParams.get('horizon_h')) ?? 24;
    const keywords = parseKeywordList(url.searchParams.get('keywords'));
    const module = moduleOf(url.searchParams.get('module'));
    const events = await listEvents(env, {
      module,
      lat,
      lng,
      // 全球：半個地球（約 20,000 km）
      radiusKm: Math.min(20040, Math.max(1, radiusKm)),
      now,
      horizonSec: Math.min(MAX_FUTURE_SEC / 3600, Math.max(1, horizonH)) * 3600,
      keywords,
    });
    if (keywords.length > 0) ctx.waitUntil(touchKeywords(env, keywords, now).catch((e) => console.warn('touch failed', e)));
    // 資料沒變就回 304（不再傳幾百 KB）：ETag 照事件內容算，瀏覽器的快取會自動帶 If-None-Match、拿快取的內容
    const body = JSON.stringify(events);
    const etag = `W/"${await sha1Hex(body)}"`;
    const headers = { etag, 'cache-control': 'private, no-cache' };
    if (etagMatches(req.headers.get('if-none-match'), etag)) return new Response(null, { status: 304, headers });
    return new Response(`{"now":${now},"events":${body}}`, { headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
  }

  // 手機推播：公鑰、訂閱（含約略位置，換位置時再送一次）、取消
  if (req.method === 'GET' && path === '/api/push/key') {
    return jsonResponse({ key: (await vapidKeys(env)).publicKey, radiusKm: PUSH_RADIUS_KM });
  }
  if (req.method === 'POST' && path === '/api/push/subscribe') {
    const body = await readJson<{ subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } }>(req);
    const r = await saveSubscription(env, body, now);
    // 第一次訂閱送一則確認通知，順便確認收得到
    if (r.created && body.subscription?.endpoint && body.subscription.keys?.p256dh && body.subscription.keys.auth) {
      const sub = { endpoint: body.subscription.endpoint, p256dh: body.subscription.keys.p256dh, auth: body.subscription.keys.auth, lat: 0, lng: 0 };
      const msg = { title: '活動雷達通知已開啟', body: `附近 ${PUSH_RADIUS_KM} 公里內開始發放、活動開始時會通知你（深夜 23:00–8:00 不通知）`, tag: 'welcome', url: './' };
      ctx.waitUntil(sendPush(env, sub, msg, now).catch((e) => console.warn('welcome push failed', e)));
    }
    return jsonResponse(r);
  }
  if (req.method === 'POST' && path === '/api/push/unsubscribe') {
    return jsonResponse(await deleteSubscription(env, await readJson<{ endpoint?: string }>(req)));
  }

  // 全螢幕雷達的搜尋地址（只查台灣）：lat、lng 是畫面中心，只取 0.5 度的格子讓近的排前面
  if (req.method === 'GET' && path === '/api/geo-search') {
    return jsonResponse({ hits: await searchPlaces(env, url.searchParams.get('q') ?? '', num(url.searchParams.get('lat')), num(url.searchParams.get('lng')), await ipHash(env, req), now) });
  }

  // 找地點的框貼的 Google 地圖短連結（mapLink.ts）：{ url }（POST：連結不會留在網址的紀錄裡）
  if (req.method === 'POST' && path === '/api/map-link') {
    return jsonResponse({ spot: await mapLink(env, (await readJson<{ url?: unknown }>(req)).url, await ipHash(env, req), now) }, 200, { 'cache-control': 'no-store' });
  }

  // 3D 國館的標記（管理者標的路燈、長椅…）：大家都看得到，只有種類、位置、面向
  if (req.method === 'GET' && path === '/api/park-marks') {
    return jsonResponse({ marks: await listPublicParkMarks(env) });
  }

  // 汪星國館外面的作品（公開的）：3D 汪星畫出來
  if (req.method === 'GET' && path === '/api/woof-builds') {
    return jsonResponse({ builds: await listBuilds(env, false, await deviceId(env, req)) });
  }
  // 3D 汪星的建造小幫手：大家都可以請他蓋，一次 10 枚順幣（裝置代碼放在 x-device 標頭；管理者走 /api/admin/woof-builder，不用順幣）
  if (path === '/api/woof-builder' || path === '/api/woof-builder/photos') {
    if (!env.WOOF_BUILDER) throw new HttpError(503, '建造小幫手還沒裝好');
    const dev = (await deviceId(env, req)) ?? '';
    if (req.method === 'GET' && path === '/api/woof-builder') return jsonResponse(await builderState(env, now, dev));
    if (req.method === 'POST') {
      if (!dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
      const body = await readJson<unknown>(req);
      const r = path === '/api/woof-builder' ? await askBuilder(env, body, now, dev) : await addPhotos(env, body, now, dev);
      await startBuilder(env);
      return jsonResponse(r);
    }
  }
  // 地球 3D 的市政提案（civicProposals.ts，2026-12-22）：列出（issue 只要那一則）、評分（1～5 顆星，一台裝置一票）
  if (req.method === 'GET' && path === '/api/civic-proposals') {
    const issue = Number(url.searchParams.get('issue'));
    return jsonResponse({ proposals: await listProposals(env, (await deviceId(env, req)) ?? '', Number.isInteger(issue) && issue > 0 ? issue : undefined) });
  }
  const rate = req.method === 'POST' ? /^\/api\/civic-proposals\/(\d{1,9})\/rate$/.exec(path) : null;
  if (rate) {
    const dev = await deviceId(env, req);
    if (!dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
    return jsonResponse({ proposal: await rateProposal(env, Number(rate[1]), dev, await readJson<unknown>(req), now) });
  }
  // 市政小幫手的建議（civicAdvice.ts）：列出（issue 那一則的）、問（一次 1 枚順幣，等他回答完；網頁關掉也做完）、評分
  if (path === '/api/civic-advice') {
    if (req.method === 'GET') {
      const issue = Number(url.searchParams.get('issue'));
      return jsonResponse({ advice: await listAdvice(env, (await deviceId(env, req)) ?? '', Number.isInteger(issue) && issue > 0 ? issue : undefined, now) });
    }
    if (req.method === 'POST') {
      const dev = await deviceId(env, req);
      if (!dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
      const body = await readJson<unknown>(req);
      return jsonResponse({ advice: await finishEvenIfGone(ctx, askAdvice(env, body, now, dev)) });
    }
  }
  const rateAdv = req.method === 'POST' ? /^\/api\/civic-advice\/(\d{1,9})\/rate$/.exec(path) : null;
  if (rateAdv) {
    const dev = await deviceId(env, req);
    if (!dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
    return jsonResponse({ advice: await rateAdvice(env, Number(rateAdv[1]), dev, await readJson<unknown>(req), now) });
  }
  // 自己請他蓋的、還沒公開的：拆掉、還原上一版
  const ownBuild = /^\/api\/woof-builds\/(\d{1,9})(\/undo)?$/.exec(path);
  if (ownBuild && req.method === (ownBuild[2] ? 'POST' : 'DELETE')) {
    const dev = await deviceId(env, req);
    if (!dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
    const bad = await ownBuildAct(env, Number(ownBuild[1]), ownBuild[2] ? 'undo' : 'remove', dev, now);
    if (bad) throw new HttpError(400, bad);
    return jsonResponse({ ok: true });
  }

  // 今天的車掃路線（實際路徑、各站預計時間、各路段認領人數）
  // 分享活動的連結：網站（Pages Functions）拿來做預覽卡片、打開時選哪一則
  const shareMatch = req.method === 'GET' ? path.match(/^\/api\/share\/(\d{1,12})$/) : null;
  if (shareMatch) {
    const info = await shareInfo(env, Number(shareMatch[1]), now);
    if (!info) return jsonResponse({ error: 'not_found' }, 404);
    return new Response(JSON.stringify(info), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } });
  }

  // 雷達統計（numbers.html，大家都看得到）：一小時算一次
  if (req.method === 'GET' && path === '/api/stats') {
    return jsonResponse(await publicStats(env, now), 200, { 'cache-control': 'public, max-age=600' });
  }

  if (req.method === 'GET' && path === '/api/routes') {
    return jsonResponse({ now, routes: await listRoutes(env, now) });
  }

  if (req.method === 'GET' && path === '/api/keywords') {
    const active = await listActiveKeywords(env, now);
    return jsonResponse({
      max: MAX_ACTIVE_KEYWORDS,
      userAdd: env.ALLOW_USER_KEYWORDS === 'true',
      keywords: active.map(toKeywordOut),
      // 給前端「判讀規則」說明用，跟實際程式共用同一組數值
      rules: {
        intervalMin: 10,
        defaultDurationMin: DEFAULT_DURATION_SEC / 60,
        maxFutureDays: MAX_FUTURE_SEC / 86400,
        spotMaxDays: SPOT_MAX_DAYS,
        minConfidence: MIN_CONFIDENCE,
        endedWords: ENDED_WORDS,
        region: '全台灣',
        kinds: { giveaway: '發放', activity: '活動' },
        sources: {
          threads: env.THREADS_SEARCH_STATUS === 'approved' ? 'approved' : 'review',
          link: { maxAgeDays: MAX_LINK_AGE_SEC / 86400, recheckMin: 30, endedReportsNeeded: ENDED_REPORTS_NEEDED },
          spot: { maxAgeDays: SPOT_MAX_AGE_SEC / 86400, autoReview: env.SPOT_AUTO_REVIEW !== 'false' },
          bottles: { enabled: bottlesEnabled(env), maxWeight: BOTTLE_MAX_WEIGHT, maxChars: BOTTLE_MAX_WEIGHT / 2, pickRadiusM: PICK_RADIUS_M, seaHours: SEA_AFTER_SEC / 3600, woofDays: WOOF_STAY_SEC / 86400, perDay: PER_DEVICE_PER_DAY, driftHours: DRIFT_EVERY_SEC / 3600, photos: photosEnabled(env), seeKm: SEE_RADIUS_KM },
          official: { name: '台北大洋流「未來航線」', url: VOYAGE_PAGE, mapName: '大洋流車掃地圖', mapUrl: CURRENT_MAP_URL, intervalMin: 10 },
          news: { names: [...new Set(NEWS_FEEDS.map((f) => f.name))], intervalMin: 30 },
        },
        timezone: 'Asia/Taipei',
      },
    });
  }

  // 使用者新增關鍵字：所有人共用，有上限，7 天沒人追蹤會自動停止搜尋
  if (req.method === 'POST' && path === '/api/keywords') {
    if (env.ALLOW_USER_KEYWORDS !== 'true') throw new HttpError(403, '目前不開放新增關鍵字');
    const body = await readJson<{ term?: unknown }>(req);
    const term = normalizeKeyword(body.term);
    if (!term) throw new HttpError(400, '關鍵字需為 2 到 20 個字，不能含特殊符號');
    const r = await addUserKeyword(env, term, now);
    if (r.status === 'full') throw new HttpError(429, `目前已有 ${MAX_ACTIVE_KEYWORDS} 個關鍵字在搜尋，請先追蹤現有的關鍵字`);
    if (r.status !== 'exists') {
      // 新關鍵字馬上搜一次，不用等下一輪 cron
      const kw = r.keyword;
      ctx.waitUntil(
        (async () => {
          const client = await makeClient(env);
          const res = await ingestKeyword(env, client, kw, nowSec());
          console.log(JSON.stringify({ firstIngest: res }));
        })().catch((e) => console.error('first ingest failed', e)),
      );
    }
    const active = await listActiveKeywords(env, now);
    return jsonResponse({ status: r.status, keyword: toKeywordOut(r.keyword), max: MAX_ACTIVE_KEYWORDS, keywords: active.map(toKeywordOut) }, r.status === 'created' ? 201 : 200);
  }

  // 回報的人確認判讀沒錯就放上雷達：{ postId, token }；說判讀錯了：{ postId, token, note? }
  if (req.method === 'POST' && path === '/api/reports/confirm') {
    const body = await readJson<{ postId?: unknown; token?: unknown }>(req);
    const result = await confirmLink(env, body, now, await deviceId(env, req), isAdmin(req, env));
    // 台派雷達管理者以外的回報送去審核了（2026-12-11）：推到管理者的手機（再按一次的不再推）
    if (result.outcome === 'in_review' && !result.existed) ctx.waitUntil(notifyReview(env, String(body.postId), now).catch((e) => console.warn('notify review failed', e)));
    await mergeIntoOfficial(env, now).catch((e) => console.warn('merge failed', e));
    return jsonResponse(result);
  }
  // 貼文沒寫地點或時間：回報的人補充後再判讀一次 { postId, token, note }
  // 洋流的活動：回報的人直接改每一場的標題、時間、地點、地圖位置
  if (req.method === 'POST' && path === '/api/reports/edit') {
    const r = await finishEvenIfGone(ctx, editLink(env, await readJson<{ postId?: unknown; token?: unknown; items?: unknown; localTimes?: unknown }>(req), await ipHash(env, req), now, await deviceId(env, req)));
    return jsonResponse(isAdmin(req, env) ? adminView(r) : r);
  }
  // 修改表單先查填的地點，在小地圖上標出來：{ postId, token, place }
  if (req.method === 'POST' && path === '/api/reports/locate') {
    return jsonResponse(await locateForEdit(env, await readJson<{ postId?: unknown; token?: unknown; place?: unknown }>(req), now));
  }
  // 台派雷達的補充貼文（2026-12-13）：{ postId, token, eventId, tags? }，判成台派、雷達上已經有這家店的回報補充到那家店（台派分數 +1；tags 是留下的新標籤）；
  // 管理者的直接算，其他人的推給管理者審核
  if (req.method === 'POST' && path === '/api/reports/support') {
    const r = await supportStore(env, await readJson<{ postId?: unknown; token?: unknown; eventId?: unknown; tags?: unknown }>(req), await ipHash(env, req), now, await deviceId(env, req), isAdmin(req, env));
    if (r.status === 'pending') ctx.waitUntil(notifyPendingSupport(env, r.storeTitle, now).catch((e) => console.warn('support push failed', e)));
    return jsonResponse(r);
  }
  if (req.method === 'POST' && path === '/api/reports/supplement') {
    const r = await finishEvenIfGone(ctx, supplementLink(env, await readJson<{ postId?: unknown; token?: unknown; note?: unknown }>(req), await ipHash(env, req), now, await deviceId(env, req)));
    return jsonResponse(isAdmin(req, env) ? adminView(r) : r);
  }
  // 市民之夜的直播派對地點（2026-11-27 只限今晚，night.ts）
  if (req.method === 'GET' && path === '/api/night-venues') {
    return jsonResponse(await nightVenues(env, now));
  }
  // 判讀中的提示：現在用哪個模型、預估幾秒（v1.831）；Claude 額度用完、連不上的寫備用模型和原因
  if (req.method === 'GET' && path === '/api/reports/judge-info') {
    return jsonResponse(await judgeEstimate(env, moduleOf(url.searchParams.get('module')), now));
  }
  // 我的回報（裝置代碼放在 x-device 標頭）：列出、刪除自己回報的
  if (req.method === 'GET' && path === '/api/reports/mine') {
    const dev = await deviceId(env, req);
    return jsonResponse({ reports: dev ? await myReports(env, dev) : [] });
  }
  // 刪除我的回報（Peatix、Luma、YouTube 的以前漏了，v1.807 改用跟確認一樣的規則）
  const mineDel = /^\/api\/reports\/([^/]+)$/.exec(path);
  if (req.method === 'DELETE' && mineDel && REPORT_POST_ID_RE.test(mineDel[1])) {
    const dev = await deviceId(env, req);
    if (!dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
    return jsonResponse(await withdrawReport(env, mineDel[1], dev, now));
  }
  if (req.method === 'POST' && path === '/api/reports/reject') {
    return jsonResponse(await rejectLink(env, await readJson<{ postId?: unknown; token?: unknown; note?: unknown }>(req)));
  }
  // 台派雷達看不出是台派的店家：送給管理者判斷 { postId, token, note? }，推播給管理者（再送一次的不再推）；
  // 判成台派的，管理者以外的人按確認（/api/reports/confirm）也是送審核
  if (req.method === 'POST' && path === '/api/reports/review') {
    const body = await readJson<{ postId?: unknown; token?: unknown; note?: unknown }>(req);
    const result = await requestReview(env, body, now);
    if (!result.existed) ctx.waitUntil(notifyReview(env, String(body.postId), now).catch((e) => console.warn('notify review failed', e)));
    return jsonResponse(result);
  }

  // 沒有連結的回報（貼文字、截圖、自己填）已經拿掉了：還開著舊網頁的人送出時告訴他
  if (req.method === 'POST' && (path === '/api/reports/note' || path === '/api/reports/manual')) throw new HttpError(410, NOTES_CLOSED);

  // 使用者貼上 Threads 貼文連結：{ url }。判讀好先回傳預覽（outcome = 'preview'），確認了才上雷達
  if (req.method === 'POST' && path === '/api/reports') {
    const body = await readJson<{ url?: unknown; module?: unknown; planOf?: unknown }>(req);
    if (typeof body.url !== 'string' || body.url.length > 2000) throw new HttpError(400, '請貼上 Threads 貼文連結');
    // 景點規劃的後續貼文（2026-12-08）：加到哪個規劃（規劃其中一站的編號）
    const planOf = typeof body.planOf === 'number' && Number.isInteger(body.planOf) && body.planOf > 0 ? body.planOf : null;
    const work = (async () => {
      const result = await submitLink(env, body.url as string, await ipHash(env, req), now, await deviceId(env, req), moduleOf(body.module), isAdmin(req, env), planOf);
      // 回報的如果是官方車掃，馬上併進去，不用等排程
      await mergeIntoOfficial(env, now).catch((e) => console.warn('merge failed', e));
      // 管理者回報的台派店家看不出是台派：照一般預覽，直接放上雷達（2026-12-02 使用者說的）
      return isAdmin(req, env) ? adminView(result) : result;
    })();
    return jsonResponse(await finishEvenIfGone(ctx, work));
  }

  // 固定據點回報已經拿掉，統一用 /api/reports 判讀（AI 會自己判斷是不是固定據點）；
  // 舊版網頁還開著的人送出時告訴他改用哪裡。以前送出的進度查詢、取消照舊。
  if (req.method === 'POST' && path === '/api/spot-requests') {
    throw new HttpError(410, '固定據點回報已經合併到「回報 Threads 貼文」，直接貼連結就好，會自動判斷成固定據點。請重新整理頁面');
  }

  // ---- 收集卡（尋找小法，裝置代碼放在 x-device 標頭）----
  if (req.method === 'GET' && path === '/api/cards/mine') return jsonResponse(await myCards(env, await deviceId(env, req)));
  if (req.method === 'POST' && path === '/api/cards/claim') return jsonResponse(await claimCard(env, await deviceId(env, req), await ipHash(env, req), await readJson<unknown>(req), now));
  // 回報滿 5 則的獎勵：選一包肉乾或一枚順幣（v1.579 起不用選了，留給舊網頁）
  if (req.method === 'POST' && path === '/api/cards/pick') return jsonResponse(await pickReward(env, await deviceId(env, req), await readJson<unknown>(req)));
  // 用順幣買道具（2026-12-17）：{ item: 'jerky' }，一包雞肉乾 5 枚
  if (req.method === 'POST' && path === '/api/cards/buy') return jsonResponse(await buyItem(env, await deviceId(env, req), await readJson<unknown>(req), now));
  // 餵小法一包雞肉乾（2026-12-17）
  if (req.method === 'POST' && path === '/api/cards/feed') return jsonResponse(await feedDog(env, await deviceId(env, req), now));
  // 帶小法出門一次，滿 5 次拿到牽繩（2026-12-29）
  if (req.method === 'POST' && path === '/api/cards/walk') return jsonResponse(await walkDog(env, await deviceId(env, req), now));
  // 地球的 3D 叫車：一枚順幣（2026-12-22）
  if (req.method === 'POST' && path === '/api/cards/taxi') return jsonResponse(await spendTaxi(env, await deviceId(env, req), now));
  // 瞬間移動：{ to, cost }，花 TELEPORT_COST 枚順幣（換到哪一顆是瀏覽器記的）
  if (req.method === 'POST' && path === '/api/cards/teleport') return jsonResponse(await spendTeleport(env, await deviceId(env, req), await readJson<unknown>(req), now));
  // 小遊戲「滅鼠行動」（2026-12-28，rat.ts）：開始一場、送成績、排行榜
  if (path === '/api/rat/start' || path === '/api/rat/finish' || path === '/api/rat/board') {
    const s = await sessionOf(env, req);
    const p = { dev: s?.accountId ?? (await deviceId(env, req)), ip: await ipHash(env, req), admin: isAdmin(req, env), account: !!s };
    if (req.method === 'POST' && path === '/api/rat/start') return jsonResponse(await startRat(env, await readJson<unknown>(req), p, now));
    if (req.method === 'POST' && path === '/api/rat/finish') return jsonResponse(await finishRat(env, await readJson<unknown>(req), p, now));
    if (req.method === 'GET' && path === '/api/rat/board') return jsonResponse(await ratBoard(env, url.searchParams.get('stage'), p, now), 200, { 'cache-control': 'no-store' });
  }
  // 搬家（2026-12-21 雷達首頁改成 current.taipeiopen.com）：舊網址放進加密的設定、新網址拿一次（siteMove.ts）
  if (req.method === 'POST' && path === '/api/site-move') return jsonResponse(await putMove(env, await ipHash(env, req), await readJson<unknown>(req), now));
  if (req.method === 'POST' && path === '/api/site-move/take') return jsonResponse(await takeMove(env, await readJson<unknown>(req), now));
  // 引繼碼（換裝置，選單的「說明」裡）：舊裝置產生、新裝置輸入，卡片、道具搬過去
  if (req.method === 'POST' && path === '/api/cards/transfer') {
    // 登入帳號的不用引繼碼（產生了會把帳號裡的東西搬到別台）
    if (await sessionOf(env, req)) throw new HttpError(400, '已經登入帳號了：在新裝置登入同一個帳號就好，不用引繼碼');
    return jsonResponse(await makeTransfer(env, await deviceId(env, req), await ipHash(env, req), now));
  }
  if (req.method === 'POST' && path === '/api/cards/redeem') return jsonResponse(await redeemTransfer(env, await deviceId(env, req), await ipHash(env, req), await readJson<unknown>(req), now));

  // ---- 帳號（選用，passkey 登入；登入的 token 放在 x-account 標頭，account.ts）----
  if (req.method === 'GET' && path === '/api/account') return jsonResponse(await accountInfo(env, req));
  if (req.method === 'POST' && path === '/api/account/register/options') return jsonResponse(await registerOptions(env, req, now));
  if (req.method === 'POST' && path === '/api/account/register/verify') return jsonResponse(await registerVerify(env, req, await readJson<unknown>(req), now));
  if (req.method === 'POST' && path === '/api/account/login/options') return jsonResponse(await loginOptions(env, req, now));
  if (req.method === 'POST' && path === '/api/account/login/verify') return jsonResponse(await loginVerify(env, req, await readJson<unknown>(req), now));
  if (req.method === 'POST' && path === '/api/account/nickname') return jsonResponse(await setNickname(env, req, await readJson<unknown>(req), now));
  if (req.method === 'POST' && path === '/api/account/logout') return jsonResponse(await logout(env, req, await readJson<unknown>(req)));
  if (req.method === 'POST' && path === '/api/account/delete') return jsonResponse(await deleteAccount(env, req, await readJson<unknown>(req), now));
  const keyDel = /^\/api\/account\/passkeys\/([A-Za-z0-9_-]{16,400})$/.exec(path);
  if (req.method === 'DELETE' && keyDel) return jsonResponse(await deletePasskey(env, req, keyDel[1]));

  // ---- 許願（投順幣送想法，管理者審核，通過才做；裝置代碼放在 x-device 標頭）----
  if (req.method === 'GET' && path === '/api/wishes/mine') return jsonResponse(await myWishes(env, await deviceId(env, req)));
  if (req.method === 'POST' && path === '/api/wishes/seen') return jsonResponse(await markWishesSeen(env, await deviceId(env, req)));
  if (req.method === 'POST' && path === '/api/wishes') {
    const out = await submitWish(env, await deviceId(env, req), await ipHash(env, req), await readJson<unknown>(req), now);
    ctx.waitUntil(notifyWish(env, out.id, now).catch((e) => console.warn('notify wish failed', e)));
    return jsonResponse(out, 201);
  }
  const wishOne = /^\/api\/wishes\/(\d+)\/(tweak|withdraw)$/.exec(path);
  if (req.method === 'POST' && wishOne) {
    const id = Number(wishOne[1]);
    if (wishOne[2] === 'withdraw') return jsonResponse(await withdrawWish(env, await deviceId(env, req), id, now));
    const out = await submitTweak(env, await deviceId(env, req), await ipHash(env, req), id, await readJson<unknown>(req), now);
    ctx.waitUntil(notifyWish(env, out.id, now).catch((e) => console.warn('notify wish failed', e)));
    return jsonResponse(out, 201);
  }

  // 景點雷達的照片（回報貼文的第一張圖，2026-12-02）
  if (req.method === 'GET' && path.startsWith('/api/sight-photo/')) return sightPhoto(env, decodeURIComponent(path.slice('/api/sight-photo/'.length)), { later: (work) => ctx.waitUntil(work), ifNoneMatch: req.headers.get('if-none-match') });

  // ---- 漂流瓶（裝置代碼放在 x-device 標頭）----
  if (path === '/api/bottles' || path.startsWith('/api/bottles/')) {
    if (!bottlesEnabled(env)) throw new HttpError(403, '漂流瓶暫時關閉');
    const dev = await deviceId(env, req);
    if (req.method === 'GET' && path === '/api/bottles') {
      // 只看得到 1 km 內的瓶子（SEE_RADIUS_KM）：要多遠都只給 1 km
      const radiusKm = Math.min(SEE_RADIUS_KM, Math.max(0.1, num(url.searchParams.get('radius_km')) ?? SEE_RADIUS_KM));
      const world = url.searchParams.get('world') === 'woof' ? 'woof' : 'earth';
      return jsonResponse({ now, bottles: await listBottles(env, dev, { lat: num(url.searchParams.get('lat')), lng: num(url.searchParams.get('lng')), radiusKm, world }, now) });
    }
    if (req.method === 'GET' && path === '/api/bottles/mine') return jsonResponse(await myBottles(env, dev, now));
    if (req.method === 'POST' && path === '/api/bottles/verify') return jsonResponse(await verifyProof(env, await readJson<Record<string, unknown>>(req)));
    if (req.method === 'POST' && path === '/api/bottles') {
      return jsonResponse(await dropBottle(env, dev, await ipHash(env, req), await readJson<{ text?: unknown; lat?: unknown; lng?: unknown; land?: unknown; photo?: unknown; sign?: unknown }>(req), now), 201);
    }
    const one = /^\/api\/bottles\/(\d+)(?:\/(pick|read|report|uncollect|proof|photo))?$/.exec(path);
    if (one) {
      const id = Number(one[1]);
      if (req.method === 'GET' && !one[2]) return jsonResponse(await bottleInfo(env, dev, id, now));
      if (req.method === 'GET' && one[2] === 'proof') return jsonResponse(await proofFor(env, dev, id));
      if (req.method === 'GET' && one[2] === 'photo')
        return bottlePhoto(env, dev, await ipHash(env, req), id, { lat: num(url.searchParams.get('lat')), lng: num(url.searchParams.get('lng')), world: url.searchParams.get('world') ?? undefined }, now);
      if (req.method === 'POST' && one[2] === 'read') return jsonResponse(await readBottle(env, dev, await ipHash(env, req), id, await readJson<{ lat?: unknown; lng?: unknown; world?: unknown }>(req), now));
      if (req.method === 'POST' && one[2] === 'uncollect') return jsonResponse(await uncollectLetter(env, dev, id));
      if (req.method === 'POST' && one[2] === 'pick') return jsonResponse(await pickBottle(env, dev, id, await readJson<{ lat?: unknown; lng?: unknown; world?: unknown }>(req), now));
      if (req.method === 'POST' && one[2] === 'report') {
        const body = await readJson<{ reason?: unknown; lat?: unknown; lng?: unknown; world?: unknown }>(req);
        return jsonResponse(await reportBottle(env, dev, await ipHash(env, req), id, body, now));
      }
      // 收回：隨時都可以、不用帶位置（v1.669）
      if (req.method === 'DELETE' && !one[2]) return jsonResponse(await deleteBottle(env, dev, id));
    }
    throw new HttpError(404, 'not found');
  }

  // 回報的人取消自己的固定據點回報：{ key, cancelKey }
  if (req.method === 'POST' && path === '/api/spot-requests/cancel') {
    const body = await readJson<{ key?: unknown; cancelKey?: unknown }>(req);
    return jsonResponse(await cancelSpotRequest(env, body.key, body.cancelKey, now));
  }

  // 回報的人查審核進度：?keys=代碼,代碼
  if (req.method === 'GET' && path === '/api/spot-requests') {
    const keys = (url.searchParams.get('keys') ?? '').split(',').filter(Boolean);
    return jsonResponse({ requests: await spotRequestStatus(env, keys) });
  }

  // 「回報已發完／已結束」按鈕拿掉了（v1.570）：舊版網頁還開著的人按了告訴他重新整理
  if (req.method === 'POST' && /^\/api\/events\/\d+\/ended$/.test(path)) {
    throw new HttpError(410, '「回報已結束」已經拿掉了，提早結束的請按「回報問題」選時間錯誤或其他。請重新整理頁面');
  }

  // 回報問題（地點錯誤、時間錯誤…）：{ kind, note }，推到管理者手機
  const fbMatch = /^\/api\/events\/(\d+)\/feedback$/.exec(path);
  if (req.method === 'POST' && fbMatch) {
    await assertEventReportsOpen(env, Number(fbMatch[1]));
    const { result, created } = await submitFeedback(env, Number(fbMatch[1]), await readJson(req), await deviceId(env, req), await ipHash(env, req), now);
    if (created) ctx.waitUntil(notifyAdmins(env, created, now).catch((e) => console.warn('notify admins failed', e)));
    return jsonResponse(result);
  }

  // 地點錯誤直接移位置（v1.808）：{ lat, lng }，自己回報的那則或管理者才可以
  const mvMatch = /^\/api\/events\/(\d+)\/move$/.exec(path);
  if (req.method === 'POST' && mvMatch) {
    const admin = isAdmin(req, env);
    if (!admin) await assertEventReportsOpen(env, Number(mvMatch[1]));
    return jsonResponse(await moveEventPlace(env, Number(mvMatch[1]), await readJson(req), admin, await deviceId(env, req), await ipHash(env, req), now));
  }

  // 美食品味手動新增店家（2026-11-30）：{ type, name, place, hours, link }，任何人都可以、直接上雷達（shops.ts）
  if (req.method === 'POST' && path === '/api/food/shops') {
    assertReportsOpen(env, 'food');
    return jsonResponse(await addFoodShop(env, await readJson(req), await ipHash(env, req), await deviceId(env, req), isAdmin(req, env), now), 201);
  }

  // 景點雷達手動新增（2026-12-23）：一個景點，跟美食雷達的店家一樣直接上雷達（多收 lat、lng）
  if (req.method === 'POST' && path === '/api/sights/spots') {
    assertReportsOpen(env, 'sights');
    return jsonResponse(await addFoodShop(env, await readJson(req), await ipHash(env, req), await deviceId(env, req), isAdmin(req, env), now, 'sights'), 201);
  }
  // 規劃兩站之間搭車（by: 'walk' 是走路）多久、走哪條路：{ points: [[lat, lng], …], by }，只有位置（POST：位置不會留在網址的紀錄裡）
  if (path === '/api/route-legs' && req.method === 'POST') {
    return jsonResponse({ legs: await routeLegs(env, await readJson(req), await ipHash(env, req), now) }, 200, { 'cache-control': 'no-store' });
  }
  // 自己排的規劃（plans.ts）：不公開的只有拿到連結的人看得到，一律不要快取
  if (path === '/api/plans' && req.method === 'GET') {
    return jsonResponse({ plans: await myPlans(env, await deviceId(env, req)) }, 200, { 'cache-control': 'no-store' });
  }
  if (path === '/api/plans' && req.method === 'POST') {
    const body = await readJson<{ public?: unknown }>(req);
    if (body?.public === true) assertReportsOpen(env, 'sights');
    return jsonResponse(await createPlan(env, body, await ipHash(env, req), await deviceId(env, req), isAdmin(req, env), now), 201);
  }
  // 貼上的行程文字讀成每天每一站（planText.ts），不存：{ text }
  if (path === '/api/plan-text' && req.method === 'POST') {
    return jsonResponse(await planFromText(env, await readJson(req), await ipHash(env, req), now), 200, { 'cache-control': 'no-store' });
  }
  // 伴手禮貼上 Threads 貼文，AI 讀文字和照片抓重點（giftPost.ts）：不存
  if (path === '/api/gift-post' && req.method === 'POST') {
    return jsonResponse(await giftsFromPost(env, await readJson(req), await ipHash(env, req), now), 200, { 'cache-control': 'no-store' });
  }
  // 規劃「問 AI」（planAsk.ts）：{ plan, question, go, late, token }，回傳建議怎麼改；不存行程、不改行程。一次 1 枚順幣（管理者也要）
  if (path === '/api/plan-ask' && req.method === 'POST') {
    const dev = await deviceId(env, req);
    const admin = isAdmin(req, env);
    if (!admin && !dev) throw new HttpError(400, '缺少裝置代碼，請重新整理頁面');
    return jsonResponse(await finishEvenIfGone(ctx, askPlan(env, await readJson(req), { dev, admin }, now)), 200, { 'cache-control': 'no-store' });
  }
  // 規劃每一站的照片（planPhotos.ts）：上傳一張拿一個代碼，存規劃時放進那一站
  if (path === '/api/plan-photos' && req.method === 'POST') {
    return jsonResponse(await addPlanPhoto(env, await readJson(req), await ipHash(env, req), await deviceId(env, req), isAdmin(req, env), now), 201);
  }
  const photoMatch = /^\/api\/plan-photo\/([a-z0-9]{20,24})$/.exec(path);
  if (photoMatch && req.method === 'GET') return planPhoto(env, photoMatch[1]);
  const planMatch = /^\/api\/plans\/([A-Za-z0-9]{10,16})$/.exec(path);
  if (planMatch && req.method === 'GET') {
    return jsonResponse(await getPlan(env, planMatch[1], await deviceId(env, req), isAdmin(req, env)), 200, { 'cache-control': 'no-store' });
  }
  if (planMatch && req.method === 'POST') {
    const body = await readJson<{ public?: unknown }>(req);
    if (body?.public === true) assertReportsOpen(env, 'sights');
    return jsonResponse(await updatePlan(env, planMatch[1], body, await deviceId(env, req), isAdmin(req, env), now));
  }
  // 看規劃時打勾待辦：{ id, done }
  const todoMatch = /^\/api\/plans\/([A-Za-z0-9]{10,16})\/todo$/.exec(path);
  if (todoMatch && req.method === 'POST') return jsonResponse(await tickTodo(env, todoMatch[1], await readJson(req), await deviceId(env, req), isAdmin(req, env)));
  const giftMatch = /^\/api\/plans\/([A-Za-z0-9]{10,16})\/gift$/.exec(path);
  if (giftMatch && req.method === 'POST') return jsonResponse(await tickGift(env, giftMatch[1], await readJson(req), await deviceId(env, req), isAdmin(req, env)));
  if (planMatch && req.method === 'DELETE') return jsonResponse(await deletePlan(env, planMatch[1], await deviceId(env, req), isAdmin(req, env)));

  // 店家營業時間錯誤直接改：{ hours }，自己回報的那家或管理者才可以
  const shMatch = /^\/api\/events\/(\d+)\/store-hours$/.exec(path);
  if (req.method === 'POST' && shMatch) {
    const admin = isAdmin(req, env);
    if (!admin) await assertEventReportsOpen(env, Number(shMatch[1]));
    return jsonResponse(await setStoreHoursDirect(env, Number(shMatch[1]), await readJson(req), admin, await deviceId(env, req), await ipHash(env, req), now));
  }

  // 店家類型錯誤直接改：{ type }（店家類型 key），自己回報的那家或管理者才可以
  const stMatch = /^\/api\/events\/(\d+)\/store-type$/.exec(path);
  if (req.method === 'POST' && stMatch) {
    const admin = isAdmin(req, env);
    if (!admin) await assertEventReportsOpen(env, Number(stMatch[1]));
    return jsonResponse(await setStoreTypeDirect(env, Number(stMatch[1]), await readJson(req), admin, await deviceId(env, req), await ipHash(env, req), now));
  }

  // 店家的關鍵字直接改：{ tags }（改好的整組），自己回報的那家或管理者才可以
  const stagMatch = /^\/api\/events\/(\d+)\/store-tags$/.exec(path);
  if (req.method === 'POST' && stagMatch) {
    const admin = isAdmin(req, env);
    if (!admin) await assertEventReportsOpen(env, Number(stagMatch[1]));
    return jsonResponse(await setStoreTagsDirect(env, Number(stagMatch[1]), await readJson(req), admin, await deviceId(env, req), await ipHash(env, req), now));
  }

  // 市政問題的後續進度（2026-12-08）：{ url, title? }，任何人都可以；管理者的直接顯示，其他人的等管理頁審核（issueUpdates.ts）
  const iuMatch = /^\/api\/events\/(\d+)\/updates$/.exec(path);
  if (req.method === 'POST' && iuMatch) {
    const admin = isAdmin(req, env);
    if (!admin) await assertEventReportsOpen(env, Number(iuMatch[1]));
    const r = await addIssueUpdate(env, Number(iuMatch[1]), await readJson(req), admin, await deviceId(env, req), await ipHash(env, req), now);
    if (r.status === 'pending') {
      const issue = await env.DB.prepare('SELECT title FROM events WHERE id = ?').bind(Number(iuMatch[1])).first<{ title: string }>();
      ctx.waitUntil(notifyPendingUpdate(env, issue?.title ?? '', r.update.title, now).catch((e) => console.warn('update push failed', e)));
    }
    return jsonResponse(r, 201);
  }

  // 景點的照片不對直接拿掉（2026-12-02），自己回報的那個或管理者才可以
  const npMatch = /^\/api\/events\/(\d+)\/no-photo$/.exec(path);
  if (req.method === 'POST' && npMatch) {
    const admin = isAdmin(req, env);
    if (!admin) await assertEventReportsOpen(env, Number(npMatch[1]));
    return jsonResponse(await removeSightPhotoDirect(env, Number(npMatch[1]), admin, await deviceId(env, req), await ipHash(env, req), now));
  }

  // 回報地點錯誤的「查地點」：{ place }，查到的標在回報表單的小地圖上
  const fbLocate = /^\/api\/events\/(\d+)\/locate$/.exec(path);
  if (req.method === 'POST' && fbLocate) {
    await assertEventReportsOpen(env, Number(fbLocate[1]));
    return jsonResponse(await locateForFeedback(env, Number(fbLocate[1]), await readJson(req), await deviceId(env, req), await ipHash(env, req), now));
  }

  const evMatch = /^\/api\/events\/(\d+)$/.exec(path);
  if (req.method === 'GET' && evMatch) {
    const ev = await getEvent(env, Number(evMatch[1]), now);
    if (!ev) throw new HttpError(404, 'not found');
    return jsonResponse({ now, event: ev });
  }

  if (path.startsWith('/api/admin/')) {
    if (!isAdmin(req, env)) throw new HttpError(401, 'unauthorized');
    return handleAdmin(req, env, ctx, path, now);
  }

  throw new HttpError(404, 'not found');
}

async function handleAdmin(req: Request, env: Env, ctx: ExecutionContext, path: string, now: number): Promise<Response> {
  const allKeywords = async (): Promise<Response> => jsonResponse({ max: MAX_ACTIVE_KEYWORDS, keywords: await listAllKeywords(env) });
  const url = new URL(req.url);

  // 手動塞一則貼文進來跑完整流程（審核期間或測試用）
  if (req.method === 'POST' && path === '/api/admin/posts') {
    const body = await readJson<{ text?: string; username?: string; permalink?: string; posted_at?: string | number; keyword?: string }>(req);
    if (!body.text?.trim()) throw new HttpError(400, 'text is required');
    const postedAt = typeof body.posted_at === 'number' ? body.posted_at : parseIsoToUnix(body.posted_at) ?? now;
    const id = `manual-${crypto.randomUUID()}`;
    await storePost(env, { id, username: body.username ?? null, text: body.text, permalink: body.permalink ?? null, posted_at: postedAt, keyword: body.keyword ?? null, source: 'manual' }, now);
    const post = await getPost(env, id);
    if (!post) throw new HttpError(500, 'post not stored');
    const result = await processPost(env, post, now);
    const extraction = (await getPost(env, id))?.extraction ?? null;
    return jsonResponse({ post_id: id, reasons: result.reasons, events: result.events, extraction: safeParse(extraction) });
  }

  // 只判讀不存檔，用來比較模型：{ text, posted_at?, models?: string[] }
  if (req.method === 'POST' && path === '/api/admin/extract') {
    const body = await readJson<{ text?: string; posted_at?: string | number; models?: string[]; module?: string }>(req);
    if (!body.text?.trim()) throw new HttpError(400, 'text is required');
    // module：用哪個模組的判讀（dog、badminton），沒給是洋流
    const mod = moduleOf(body.module);
    const spec = moduleSpec(mod);
    const postedAt = typeof body.posted_at === 'number' ? body.posted_at : parseIsoToUnix(body.posted_at) ?? now;
    const models = (body.models?.length ? body.models : [env.AI_MODEL, env.AI_MODEL_FALLBACK]).filter((m): m is string => !!m).slice(0, 6);
    const results = [];
    for (const m of models) results.push(await runModel(env, m, body.text, postedAt, now, spec));
    return jsonResponse({ results });
  }

  // 試跑回報流程（判讀、定位、帳號簡介提示），不存檔：{ text, username?, posted_at?, supplement?, module? }
  if (req.method === 'POST' && path === '/api/admin/plan') {
    const body = await readJson<{ text?: string; username?: string; posted_at?: string | number; supplement?: string; module?: string }>(req);
    if (!body.text?.trim()) throw new HttpError(400, 'text is required');
    const postedAt = typeof body.posted_at === 'number' ? body.posted_at : parseIsoToUnix(body.posted_at) ?? now;
    const post: PostRow = { id: `dry-${crypto.randomUUID()}`, username: body.username ?? null, text: body.text, permalink: null, posted_at: postedAt, keyword: null, source: 'link', fetched_at: now, processed_at: null, extraction: null, supplement: body.supplement ?? null, module: moduleOf(body.module) };
    return jsonResponse(await planPost(env, post, now));
  }
  // 市民之夜的直播派對地點：伺服器讀不到時管理者從本機送上來 { venues }
  if (req.method === 'POST' && path === '/api/admin/night-venues') {
    return jsonResponse({ stored: await storeNightVenues(env, await readJson<unknown>(req), now) });
  }
  // 存著的直播派對地點（過了 10 點也讀得到）、店家觀看點放到台派雷達（{ types, skip, dry }，night.ts importNightShops）
  if (req.method === 'GET' && path === '/api/admin/night-venues') {
    return jsonResponse(await storedNightVenues(env));
  }
  if (req.method === 'POST' && path === '/api/admin/night-venues/import') {
    return jsonResponse(await importNightShops(env, await readJson<unknown>(req), now, nightImportDeps(env, now)));
  }
  // 台派店家名單放到台派雷達（2026-12-01，地址是網路查的；{ stores: [{ key, name, handle, address, type, hours, hoursFrom }], dry }，storeList.ts）
  if (req.method === 'POST' && path === '/api/admin/stores/import') {
    return jsonResponse(await importListStores(await readJson<unknown>(req), listImportDeps(env, now)));
  }
  // 管理者把沒有貼文連結的店家直接複製到其他雷達（2026-12-03 使用者說台派、活動雷達加「複製到其他雷達」）
  const copyMatch = /^\/api\/admin\/events\/(\d+)\/copy$/.exec(path);
  if (req.method === 'POST' && copyMatch) {
    return jsonResponse(await copyStore(env, Number(copyMatch[1]), await readJson<unknown>(req), now));
  }
  // 讀 Threads 帳號的公開名稱、簡介（確認伺服器抓得到）；raw: true 另外回帳號頁原本的標題（名稱讀不到時看格式）
  if (req.method === 'POST' && path === '/api/admin/profile') {
    const body = await readJson<{ username?: string; raw?: boolean }>(req);
    if (!body.username) return jsonResponse({ profile: null });
    return jsonResponse(body.raw ? { profile: await fetchThreadsProfile(body.username), raw: await fetchProfileMeta(body.username) } : { profile: await fetchThreadsProfile(body.username) });
  }

  // 問題回報：?status=open（預設）| resolved
  if (req.method === 'GET' && path === '/api/admin/feedback') {
    return jsonResponse({ feedback: await listFeedback(env, url.searchParams.get('status')) });
  }
  // 套用回報：{ action: 'supplement', note } 把說明當成補充、重新判讀；{ action: 'takedown', scope } 從雷達下架
  const fbApply = /^\/api\/admin\/feedback\/(\d+)\/apply$/.exec(path);
  if (req.method === 'POST' && fbApply) {
    return jsonResponse(await applyFeedback(env, Number(fbApply[1]), await readJson(req), now));
  }
  // 管理頁的小地圖查地點：{ place }
  if (req.method === 'POST' && path === '/api/admin/locate') {
    return jsonResponse(await adminLocate(env, await readJson(req)));
  }
  // 清空已處理：{ upTo }（管理頁看到的最後標成已處理的時間）
  if (req.method === 'POST' && path === '/api/admin/feedback/clear') {
    return jsonResponse(await clearResolvedFeedback(env, await readJson(req)));
  }
  const fbStatus = /^\/api\/admin\/feedback\/(\d+)$/.exec(path);
  if (req.method === 'POST' && fbStatus) {
    return jsonResponse(await setFeedbackStatus(env, Number(fbStatus[1]), await readJson(req), now));
  }
  // 管理者手機收回報通知：{ subscription }；取消：{ endpoint }
  if (req.method === 'POST' && path === '/api/admin/push/subscribe') {
    const r = await saveAdminSubscription(env, await readJson(req), now);
    if (r.created) {
      const msg = { title: '會收到回報通知了', body: '有人回報地點錯誤、時間錯誤等問題時會通知你，點通知打開管理頁', tag: 'feedback-welcome', url: './admin.html' };
      ctx.waitUntil(sendPush(env, r.sub, msg, now, 'admin_push_subscriptions').catch((e) => console.warn('admin welcome push failed', e)));
    }
    return jsonResponse({ ok: true, created: r.created });
  }
  if (req.method === 'POST' && path === '/api/admin/push/unsubscribe') {
    return jsonResponse(await deleteAdminSubscription(env, await readJson(req)));
  }

  // 推播加密在 Workers 上對不對（RFC 8291 的範例），和目前的訂閱數
  if (req.method === 'POST' && path === '/api/admin/push-selftest') {
    const out = await encryptPayload(
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      new TextEncoder().encode('When I grow up, I want to be a watermelon'),
      { asPrivateB64: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', asPublicB64: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', saltB64: 'DGv6ra1nlYgDCS1FRnbzlw' },
    );
    const expected = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
    const subs = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>();
    // 雜湊用的鹽有沒有存好（換 ADMIN_TOKEN 前要是 true）
    const salt = await env.DB.prepare("SELECT 1 AS ok FROM settings WHERE key = 'hash_salt'").first<{ ok: number }>();
    return jsonResponse({ rfc8291: b64urlEncode(out) === expected, vapid: !!(await vapidKeys(env)).publicKey, subscriptions: subs?.n ?? 0, hashSaltStored: !!salt });
  }

  // 試用 Apify 的 Threads 爬蟲：只回傳結果與 AI 判讀，不寫入資料庫
  if (req.method === 'POST' && path === '/api/admin/apify-trial') {
    const body = await readJson<{ query?: string; maxResults?: number; extract?: boolean }>(req);
    const query = (body.query ?? '洋流').trim();
    const maxResults = Math.min(100, Math.max(1, Number(body.maxResults) || 50));
    return jsonResponse(await apifyTrial(env, query, maxResults, body.extract !== false));
  }

  // 只讀取貼文連結的內容、不判讀也不存檔，用來確認讀得到：{ url }
  if (req.method === 'POST' && path === '/api/admin/link-fetch') {
    const body = await readJson<{ url?: string }>(req);
    // YouTube 社群貼文（v1.806）：確認 Cloudflare 讀得到（YouTube 有時要求登入確認不是機器人）
    const yt = parseYoutubePostUrl(body.url ?? '');
    if (yt) return jsonResponse({ link: yt, fetched: await fetchYoutubePost(yt.id) });
    const link = await resolveThreadsLink(body.url ?? '');
    if (!link) throw new HttpError(400, 'not a Threads or YouTube post URL');
    const postedAt = shortcodeToUnix(link.code, now);
    return jsonResponse({ link, postedAt, fetched: await fetchThreadsPost(link.code) });
  }

  // 汪星的作品（建造者的工具，woofbuilds.ts）：查一塊地、蓋、改、還原、公開、拆
  if (path === '/api/admin/woof-land' && req.method === 'GET') {
    const q = new URL(req.url).searchParams;
    const [lat, lng, r] = [Number(q.get('lat')), Number(q.get('lng')), Number(q.get('r') ?? 100)];
    if (!q.get('lat') || !q.get('lng') || ![lat, lng, r].every(Number.isFinite)) throw new HttpError(400, 'lat and lng are required');
    return jsonResponse(await inspectLand(env, lat, lng, r));
  }
  if (path === '/api/admin/woof-builds') {
    if (req.method === 'GET') return jsonResponse({ builds: await listBuilds(env, true) });
    if (req.method === 'POST') {
      const r = await addBuild(env, await readJson<unknown>(req), now);
      return jsonResponse(r, 'errors' in r ? 400 : 200);
    }
  }
  const wbMatch = /^\/api\/admin\/woof-builds\/(\d+)(?:\/(versions|restore|public))?$/.exec(path);
  if (wbMatch) {
    const id = Number(wbMatch[1]);
    const what = wbMatch[2];
    if (!what && req.method === 'DELETE') {
      if (!(await removeBuild(env, id, now))) throw new HttpError(404, 'not found');
      return jsonResponse({ ok: true });
    }
    if (what === 'versions' && req.method === 'GET') return jsonResponse({ versions: await buildVersions(env, id) });
    if (what !== 'versions' && req.method === 'POST') {
      const body = await readJson<Record<string, unknown>>(req);
      if (what === 'public') {
        if (typeof body?.public !== 'boolean') throw new HttpError(400, 'public must be true or false');
        if (!(await setBuildPublic(env, id, body.public, now))) throw new HttpError(404, 'not found');
        return jsonResponse({ ok: true });
      }
      const r = what === 'restore' ? await restoreBuild(env, id, Number(body?.version), now) : await updateBuild(env, id, body, now);
      if (!r) throw new HttpError(404, 'not found');
      return jsonResponse(r, 'errors' in r ? 400 : 200);
    }
  }
  // 3D 汪星的建造小幫手（woofBuilder.ts）：現在的狀態、請他蓋、給他看照片、叫他停
  if (path === '/api/admin/woof-builder' && req.method === 'GET') return jsonResponse(await builderState(env, now));
  if (path === '/api/admin/woof-builder' && req.method === 'POST') {
    if (!env.WOOF_BUILDER) throw new HttpError(503, '建造小幫手還沒裝好');
    const r = await askBuilder(env, await readJson<unknown>(req), now);
    await startBuilder(env);
    return jsonResponse(r);
  }
  if (path === '/api/admin/woof-builder/photos' && req.method === 'POST') {
    const r = await addPhotos(env, await readJson<unknown>(req), now);
    await startBuilder(env);
    return jsonResponse(r);
  }
  if (path === '/api/admin/woof-builder/stop' && req.method === 'POST') return jsonResponse(await stopBuilder(env, now));
  // 市政提案（管理員）：全部（連草稿、不採用的）、決定採用或不採用（拆掉用 DELETE /api/admin/woof-builds/:id）
  if (path === '/api/admin/civic-proposals' && req.method === 'GET') {
    const issue = Number(url.searchParams.get('issue'));
    return jsonResponse({ proposals: await listProposals(env, null, Number.isInteger(issue) && issue > 0 ? issue : undefined) });
  }
  const decide = req.method === 'POST' ? /^\/api\/admin\/civic-proposals\/(\d{1,9})\/decide$/.exec(path) : null;
  if (decide) {
    const r = await decideProposal(env, Number(decide[1]), await readJson<unknown>(req), now);
    if (!r) throw new HttpError(404, 'not found');
    return jsonResponse({ ok: true, ...r });
  }
  // 市政小幫手的建議（管理員）：全部、問（不用順幣）、決定採用或不採用（採用別人問的給 100 枚順幣）、刪掉
  if (path === '/api/admin/civic-advice') {
    if (req.method === 'GET') {
      const issue = Number(url.searchParams.get('issue'));
      return jsonResponse({ advice: await listAdvice(env, null, Number.isInteger(issue) && issue > 0 ? issue : undefined, now) });
    }
    if (req.method === 'POST') {
      const body = await readJson<unknown>(req);
      return jsonResponse({ advice: await finishEvenIfGone(ctx, askAdvice(env, body, now, null)) });
    }
  }
  const adv = /^\/api\/admin\/civic-advice\/(\d{1,9})(\/decide)?$/.exec(path);
  if (adv && req.method === (adv[2] ? 'POST' : 'DELETE')) {
    if (!adv[2]) {
      if (!(await removeAdvice(env, Number(adv[1]), now))) throw new HttpError(404, 'not found');
      return jsonResponse({ ok: true });
    }
    const r = await decideAdvice(env, Number(adv[1]), await readJson<unknown>(req), now);
    if (!r) throw new HttpError(404, 'not found');
    return jsonResponse({ ok: true, ...r });
  }
  // 中山公園的標記（路燈、長椅等，管理者在 3D 公園裡標的）：列出、新增、改（POST 到 /:id，整個換掉）、刪除
  if (path === '/api/admin/park-marks') {
    if (req.method === 'GET') return jsonResponse({ marks: await listParkMarks(env) });
    if (req.method === 'POST') {
      const m = parseParkMark(await readJson<unknown>(req));
      if (typeof m === 'string') throw new HttpError(400, m);
      const mark = await addParkMark(env, m, now);
      if (!mark) throw new HttpError(409, 'too many marks');
      return jsonResponse({ mark });
    }
  }
  const pmMatch = /^\/api\/admin\/park-marks\/(\d+)$/.exec(path);
  if (pmMatch && req.method === 'POST') {
    const m = parseParkMark(await readJson<unknown>(req));
    if (typeof m === 'string') throw new HttpError(400, m);
    const mark = await updateParkMark(env, Number(pmMatch[1]), m, now);
    if (!mark) throw new HttpError(404, 'not found');
    return jsonResponse({ mark });
  }
  if (pmMatch && req.method === 'DELETE') {
    if (!(await deleteParkMark(env, Number(pmMatch[1])))) throw new HttpError(404, 'not found');
    return jsonResponse({ ok: true });
  }

  // 只同步某一天的官方車掃（不抓新聞、不合併）：{ date: 'YYYY-MM-DD', map? }。
  // 車掃地圖擋 Cloudflare 的機器（Worker 抓會 403）：管理者可以自己抓好（fetchCurrentMap 的結果）放在 map 帶進來
  if (req.method === 'POST' && path === '/api/admin/voyage') {
    const body = await readJson<{ date?: string; map?: CurrentMapRoute; force?: boolean }>(req);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date ?? '')) throw new HttpError(400, 'date is required (YYYY-MM-DD)');
    const m = body.map;
    if (m && !(m.date === body.date && typeof m.slug === 'string' && typeof m.name === 'string' && Array.isArray(m.segments) && m.segments.every((s) => Array.isArray(s.path) && s.path.length >= 2))) {
      throw new HttpError(400, 'map must be a current-map route of that date');
    }
    return jsonResponse(await syncVoyage(env, now, { date: body.date!, map: m ?? null, force: body.force === true }));
  }

  // 管理者改車掃路線的標題（使用者說士林北投車掃改成「台北大洋流航向士林 × 北投！」）：{ title }。
  // 標題本來是車掃地圖頁面的名稱，管理者重送車掃地圖（POST /api/admin/voyage）會換回去，重送時把 map.name 也改掉
  const routeTitleMatch = /^\/api\/admin\/routes\/([^/]+)\/title$/.exec(path);
  if (req.method === 'POST' && routeTitleMatch) {
    const title = ((await readJson<{ title?: string }>(req)).title ?? '').replace(/\s+/g, ' ').trim();
    if (!title || [...title].length > 30) throw new HttpError(400, 'title must be 1-30 chars');
    const r = await env.DB.prepare('UPDATE routes SET title = ?, updated_at = ? WHERE id = ?').bind(title, now, decodeURIComponent(routeTitleMatch[1])).run();
    return jsonResponse({ changed: r.meta.changes ?? 0 });
  }

  // 立刻同步官方航線與新聞
  if (req.method === 'POST' && path === '/api/admin/sources') {
    const voyage = await syncVoyage(env, now);
    const news = await ingestNews(env, now);
    const merge = await mergeIntoOfficial(env, now);
    return jsonResponse({ voyage, news, merge });
  }

  if (req.method === 'POST' && path === '/api/admin/ingest') {
    const client = await makeClient(env);
    const ingest = await ingestAll(env, client, now);
    const backlog = await processBacklog(env, now);
    const lifecycle = await updateLifecycle(env, client, now);
    const extended = await extendOpenSpots(env, now);
    const relocated = await relocateApprox(env, now);
    return jsonResponse({ mode: client.mode, ingest, backlog, lifecycle, extended, relocated });
  }

  if (req.method === 'GET' && path === '/api/admin/events') {
    const status = url.searchParams.get('status');
    const sql = status
      ? 'SELECT e.*, p.username, p.permalink, p.text FROM events e JOIN posts p ON p.id = e.post_id WHERE e.status = ? ORDER BY e.start_at DESC LIMIT 200'
      : 'SELECT e.*, p.username, p.permalink, p.text FROM events e JOIN posts p ON p.id = e.post_id ORDER BY e.start_at DESC LIMIT 200';
    const stmt = status ? env.DB.prepare(sql).bind(status) : env.DB.prepare(sql);
    const r = await stmt.all<EventRow>();
    return jsonResponse({ events: r.results });
  }

  // 用目前的判讀與定位規則重跑一則貼文：還沒結束的舊事件先刪掉
  const reMatch = /^\/api\/admin\/posts\/([^/]+)\/reprocess$/.exec(path);
  if (req.method === 'POST' && reMatch) {
    const id = decodeURIComponent(reMatch[1]);
    if (!(await getPost(env, id))) throw new HttpError(404, 'post not found');
    const result = await reprocessPost(env, id, now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    });
    return jsonResponse({ post_id: id, reasons: result.reasons, events: result.events });
  }

  // 手動修正事件位置：{ lat, lng } 或 { query }（拿去查地圖）；approx_area 有值就標成約略位置，沒給就當作精確位置
  // 管理者直接改標題（同一個地點的每天時段一起改，重新判讀後照用）：{ title }
  const titleMatch = /^\/api\/admin\/events\/(\d+)\/title$/.exec(path);
  if (req.method === 'POST' && titleMatch) {
    const body = await readJson<{ title?: string }>(req);
    const title = (body.title ?? '').replace(/\s+/g, ' ').trim();
    if (!title || [...title].length > 40) throw new HttpError(400, '標題要 1 到 40 個字');
    return jsonResponse({ changed: await setManualTitle(env, Number(titleMatch[1]), title, now) });
  }

  // 管理者在回報問題直接改時間（2026-11-30 使用者說回報問題管理者可以改地點、時間、店名、類型等）：
  // { start, end? }（unix 秒，沒有 end 是沒寫結束）；車掃的站（時間表要重排）、店家（營業時間）不走這裡
  const timeMatch = /^\/api\/admin\/events\/(\d+)\/time$/.exec(path);
  if (req.method === 'POST' && timeMatch) {
    const id = Number(timeMatch[1]);
    const ev = await env.DB.prepare('SELECT e.kind, (SELECT 1 FROM routes r WHERE r.post_id = e.post_id LIMIT 1) AS route FROM events e WHERE e.id = ?').bind(id).first<{ kind: string; route: number | null }>();
    if (!ev) throw new HttpError(404, '找不到這一則');
    if (ev.route) throw new HttpError(400, '車掃的站請到管理頁改時間');
    if (ev.kind === 'store') throw new HttpError(400, '店家請改營業時間');
    const body = await readJson<{ start?: unknown; end?: unknown }>(req);
    const t = newTimes(body.start, body.end, now, OPEN_END_SEC);
    return jsonResponse({ changed: await setEventTime(env, id, t.start, t.end, now) });
  }
  // 管理者在回報問題直接下架（不是活動、重複）：{ scope?: 'event' | 'post' }，回傳下架幾筆
  const downMatch = /^\/api\/admin\/events\/(\d+)\/takedown$/.exec(path);
  if (req.method === 'POST' && downMatch) {
    const body = await readJson<{ scope?: unknown }>(req);
    return jsonResponse({ removed: await takeDown(env, Number(downMatch[1]), body.scope === 'post' ? 'post' : 'event', 'feedback', now) });
  }

  // 管理頁「合併市政問題」的清單（2026-12-14）：雷達上還在的市政問題
  if (req.method === 'GET' && path === '/api/admin/issues') return jsonResponse({ issues: await adminListIssues(env) });
  // 公民雷達同一件事的幾個點合成一點（2026-12-13）：{ ids: [其他點的編號], title? }，留網址上的那一點（events.ts mergeIssues）
  const mergeMatch = /^\/api\/admin\/events\/(\d+)\/merge$/.exec(path);
  if (req.method === 'POST' && mergeMatch) {
    const body = await readJson<{ ids?: unknown; title?: unknown }>(req);
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0).slice(0, 20) : [];
    const title = typeof body.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() : '';
    if (ids.length === 0) throw new HttpError(400, 'ids 要是要合併進來的點的編號');
    if (title && [...title].length > 40) throw new HttpError(400, '標題要 1 到 40 個字');
    return jsonResponse(await mergeIssues(env, Number(mergeMatch[1]), ids, title || null, now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    }));
  }

  // 台派雷達重複的店家合成一家（2026-12-25）：{ ids: [要併進來、下架的店家編號], dry? }，留網址上的那一家（events.ts mergeStores）
  const mergeStoreMatch = /^\/api\/admin\/events\/(\d+)\/merge-stores$/.exec(path);
  if (req.method === 'POST' && mergeStoreMatch) {
    const body = await readJson<{ ids?: unknown; dry?: unknown }>(req);
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0).slice(0, 10) : [];
    if (ids.length === 0) throw new HttpError(400, 'ids 要是要合併進來的店家編號');
    return jsonResponse(await mergeStores(env, Number(mergeStoreMatch[1]), ids, body.dry === true, now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    }));
  }

  // 還原合併（2026-12-15）：{ ids: [併進來的點的編號], updates?: { 點的編號: [要還給它的後續進度編號] } }（events.ts unmergeIssues）
  const unmergeMatch = /^\/api\/admin\/events\/(\d+)\/unmerge$/.exec(path);
  if (req.method === 'POST' && unmergeMatch) {
    const body = await readJson<{ ids?: unknown; updates?: unknown }>(req);
    const nums = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0).slice(0, 50) : []);
    const ids = nums(body.ids);
    if (ids.length === 0) throw new HttpError(400, 'ids 要是要還原的點的編號');
    const updates = Object.fromEntries(Object.entries((body.updates ?? {}) as Record<string, unknown>).map(([k, v]) => [Number(k), nums(v)]));
    return jsonResponse(await unmergeIssues(env, Number(unmergeMatch[1]), ids, updates, now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    }));
  }

  // 管理者改活動的主題（「講座」「市集」，雷達、地圖的小圖示照這個；同一則貼文、同一個地點還沒結束的一起改）：{ topic }
  const topicMatch = /^\/api\/admin\/events\/(\d+)\/topic$/.exec(path);
  if (req.method === 'POST' && topicMatch) {
    const topic = cleanTopic((await readJson<{ topic?: unknown }>(req)).topic);
    if (!topic) throw new HttpError(400, 'topic must be 1-6 chars');
    return jsonResponse({ changed: await setTopic(env, Number(topicMatch[1]), topic, now) });
  }

  // 管理者改店家類型（台派雷達、書店雷達的 key，例如 cafe、game；同一則貼文、同一個地點的一起改）：{ type, sub? }
  // sub 是細類（2026-12-03 使用者說餐廳、美容分細類，例如 c_italian）：null 或空字串是拿掉、沒給照舊，不是那個雷達新類型的細類不收
  const storeTypeMatch = /^\/api\/admin\/events\/(\d+)\/store-type$/.exec(path);
  if (req.method === 'POST' && storeTypeMatch) {
    const { type, sub } = await readJson<{ type?: unknown; sub?: unknown }>(req);
    if (typeof type !== 'string' || storeTypeName(type) === undefined) throw new HttpError(400, 'type 要是店家類型的 key');
    if (sub !== undefined && sub !== null && typeof sub !== 'string') throw new HttpError(400, 'sub 要是細類的 key');
    return jsonResponse({ changed: await setStoreType(env, Number(storeTypeMatch[1]), type, now, sub === '' ? null : (sub as string | null | undefined)) });
  }

  // 管理者把政黨雷達的市政問題結案、重新開啟（2026-12-10）：{ closed: true | false }；結案的照樣在雷達上（灰階），卡片收在「市政問題結案」
  const closeMatch = /^\/api\/admin\/events\/(\d+)\/close$/.exec(path);
  if (req.method === 'POST' && closeMatch) {
    const { closed } = await readJson<{ closed?: unknown }>(req);
    if (typeof closed !== 'boolean') throw new HttpError(400, 'closed 要是 true 或 false');
    const changed = await setIssueClosed(env, Number(closeMatch[1]), closed, now);
    if (changed === 0) throw new HttpError(404, '找不到這個市政問題（只有公民雷達的市政問題可以結案）');
    return jsonResponse({ changed, closed });
  }

  // 管理者補店家的營業時間（同一則貼文、同一個地點的一起改）：{ hours, from }（from 是資料來源，卡片上寫，例如 OpenStreetMap）
  // 新增類型（2026-11-30 使用者說在類型錯誤回報那邊管理員可以新增類型）：{ scope: activity | taipai | books | food | sights | dog | party, label, icon }（dog 是寵物友善店家，2026-12-03；party 是政黨雷達的市政問題，2026-12-06）
  const builtinTypes = (scope: TypeScope): string[] =>
    scope === 'activity' ? [...FEEDBACK_TOPICS] : Object.values(scope === 'books' ? BOOK_TYPES : scope === 'sights' ? SIGHT_TYPES : scope === 'party' ? ISSUE_TYPES : scope === 'food' ? FOOD_SHOP_TYPES : scope === 'dog' ? PET_TYPES : STORE_TYPES);
  if (req.method === 'POST' && path === '/api/admin/types') {
    const body = await readJson<{ scope?: unknown }>(req);
    const type = await addCustomType(env, body, builtinTypes(body.scope as TypeScope), now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    });
    return jsonResponse({ type });
  }
  // 改新增的類型的名稱、圖示（2026-12-01）：POST { label?, icon? }；刪掉新增的類型：店家改回「其他」
  const typeMatch = /^\/api\/admin\/types\/(u_[0-9a-z]+)$/.exec(path);
  if (req.method === 'POST' && typeMatch) {
    const body = await readJson<{ label?: unknown; icon?: unknown }>(req);
    const scope = (await loadCustomTypes(env, true)).find((t) => t.key === typeMatch[1])?.scope;
    if (!scope) throw new HttpError(404, '沒有這個類型');
    const type = await updateCustomType(env, typeMatch[1], body, builtinTypes(scope), now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    });
    return jsonResponse({ type });
  }
  if (req.method === 'DELETE' && typeMatch) return jsonResponse(await deleteCustomType(env, typeMatch[1], now));

  const storeHoursMatch = /^\/api\/admin\/events\/(\d+)\/store-hours$/.exec(path);
  if (req.method === 'POST' && storeHoursMatch) {
    const body = await readJson<{ hours?: unknown; from?: unknown }>(req);
    const hours = typeof body.hours === 'string' ? body.hours.replace(/\s+/g, ' ').trim() : '';
    if (!hours || [...hours].length > HOURS_TEXT_MAX) throw new HttpError(400, `hours 要是 1～${HOURS_TEXT_MAX} 字`);
    const from = typeof body.from === 'string' && body.from.trim() ? [...body.from.trim()].slice(0, 40).join('') : null;
    const r = await setStoreHours(env, Number(storeHoursMatch[1]), hours, from, now).catch((e: Error) => {
      throw new HttpError(400, e.message);
    });
    return jsonResponse(r);
  }

  // 管理者改地點文字（同一則貼文、同一個地點還沒結束的一起改）：{ place_text }
  const placeMatch = /^\/api\/admin\/events\/(\d+)\/place$/.exec(path);
  if (req.method === 'POST' && placeMatch) {
    const body = await readJson<{ place_text?: string }>(req);
    const placeText = (body.place_text ?? '').replace(/\s+/g, ' ').trim();
    if (!placeText || [...placeText].length > 80) throw new HttpError(400, 'place_text must be 1-80 chars');
    const ev = await env.DB.prepare('SELECT post_id, place_text FROM events WHERE id = ?').bind(Number(placeMatch[1])).first<{ post_id: string; place_text: string }>();
    if (!ev) throw new HttpError(404, 'event not found');
    const r = await env.DB.prepare(
      "UPDATE events SET place_text = ?, updated_at = ? WHERE post_id = ? AND place_text = ? AND status IN ('upcoming', 'active', 'unlocated')",
    )
      .bind(placeText, now, ev.post_id, ev.place_text)
      .run();
    return jsonResponse({ changed: r.meta.changes ?? 0 });
  }

  const locMatch = /^\/api\/admin\/events\/(\d+)\/locate$/.exec(path);
  if (req.method === 'POST' && locMatch) {
    const body = await readJson<{ lat?: number; lng?: number; query?: string; approx_area?: string | null }>(req);
    let point: { lat: number; lng: number } | null = null;
    if (Number.isFinite(body.lat) && Number.isFinite(body.lng)) point = { lat: Number(body.lat), lng: Number(body.lng) };
    else if (body.query?.trim()) point = await geocode(env, body.query.trim());
    if (!point) throw new HttpError(400, '查不到這個地點，請直接給 lat、lng');
    const id = Number(locMatch[1]);
    await env.DB.prepare(
      "UPDATE events SET lat = ?, lng = ?, place_query = COALESCE(?, place_query), approx_area = ?, status = CASE WHEN status = 'unlocated' THEN (CASE WHEN start_at <= ? THEN 'active' ELSE 'upcoming' END) ELSE status END, updated_at = ? WHERE id = ?",
    )
      .bind(point.lat, point.lng, body.query?.trim() || null, body.approx_area?.trim() || null, now, now, id)
      .run();
    const ev = await getEvent(env, id, now);
    if (!ev) throw new HttpError(404, 'event not found');
    return jsonResponse({ event: ev });
  }

  // 固定據點只在每週幾開（例如貼文沒寫、查到週一公休）：{ weekdays: [2, 3, 4, 5, 6, 7] }，
  // 其他天還沒結束的時段下架（ended_reason = 'closed_day'），留下的時段標上每週幾
  const wdMatch = /^\/api\/admin\/posts\/([^/]+)\/weekdays$/.exec(path);
  if (req.method === 'POST' && wdMatch) {
    const id = decodeURIComponent(wdMatch[1]);
    const body = await readJson<{ weekdays?: unknown }>(req);
    const days = Array.isArray(body.weekdays) ? [...new Set(body.weekdays.map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort() : [];
    if (days.length === 0 || days.length === 7) throw new HttpError(400, 'weekdays 要是 1–7（週一到週日）裡的幾天，不能全選');
    const r = await env.DB.prepare("SELECT id, start_at FROM events WHERE post_id = ? AND spot = 1 AND status IN ('upcoming', 'active')").bind(id).all<{ id: number; start_at: number }>();
    // 台北時間的星期幾：1 = 週一 … 7 = 週日
    const weekday = (t: number): number => ((Math.floor((t + 8 * 3600) / 86400) + 3) % 7) + 1;
    const closed = r.results.filter((e) => !days.includes(weekday(e.start_at))).map((e) => e.id);
    const kept = r.results.filter((e) => days.includes(weekday(e.start_at))).map((e) => e.id);
    const stmts = [
      ...closed.map((eid) => env.DB.prepare("UPDATE events SET status = 'ended', ended_reason = 'closed_day', updated_at = ? WHERE id = ?").bind(now, eid)),
      ...kept.map((eid) => env.DB.prepare('UPDATE events SET weekdays = ?, updated_at = ? WHERE id = ?').bind(days.join(','), now, eid)),
    ];
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ post_id: id, weekdays: days, closed, kept: kept.length });
  }

  // 拿掉回報的人補充的資料（重複或寫錯）：只改詳細資料上的顯示，雷達上的事件不動。
  // POST { note }：管理者替貼文補充（例如查到店名地址），之後用 .../reprocess 重新判讀
  const supDel = /^\/api\/admin\/posts\/([^/]+)\/supplement$/.exec(path);
  if (req.method === 'POST' && supDel) {
    const id = decodeURIComponent(supDel[1]);
    const body = await readJson<{ note?: string }>(req);
    const note = (body.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (note.length < 2) throw new HttpError(400, 'note is required');
    const r = await env.DB.prepare('UPDATE posts SET supplement = ? WHERE id = ?').bind(note, id).run();
    return jsonResponse({ post_id: id, updated: r.meta.changes ?? 0, supplement: note });
  }
  if (req.method === 'DELETE' && supDel) {
    const id = decodeURIComponent(supDel[1]);
    const r = await env.DB.prepare('UPDATE posts SET supplement = NULL WHERE id = ?').bind(id).run();
    return jsonResponse({ post_id: id, updated: r.meta.changes ?? 0 });
  }

  // 刪除一則貼文與它產生的事件（作者要求移除、或測試貼文）
  const postDel = /^\/api\/admin\/posts\/([^/]+)$/.exec(path);
  if (req.method === 'DELETE' && postDel) {
    const id = decodeURIComponent(postDel[1]);
    const r = await env.DB.batch([
      env.DB.prepare('DELETE FROM events WHERE post_id = ?').bind(id),
      env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(id),
      env.DB.prepare('DELETE FROM manual_fixes WHERE post_id = ?').bind(id),
      env.DB.prepare('DELETE FROM issue_updates WHERE post_id = ?').bind(id),
      env.DB.prepare('DELETE FROM taipai_supports WHERE post_id = ?').bind(id),
    ]);
    return jsonResponse({ deleted_events: r[0].meta.changes ?? 0, deleted_posts: r[1].meta.changes ?? 0 });
  }

  // 漂流瓶的試審核：不丟瓶子，看文字會不會通過、每個模型說了什麼（調審核說明用）
  if (req.method === 'POST' && path === '/api/admin/moderate') {
    const body = await readJson<{ text?: unknown; image?: unknown; at?: unknown; kind?: unknown }>(req);
    // 試審核請建造小幫手蓋東西的話：{ kind: 'build', text }
    if (body.kind === 'build') return jsonResponse({ blocked: await checkText(env, typeof body.text === 'string' ? body.text.slice(0, 500) : '') });
    // at：照那個時間審（unix 秒；試投票日前民調禁止期的審核說明用），沒給是現在
    const at = typeof body.at === 'number' && Number.isSafeInteger(body.at) ? body.at : undefined;
    // 試審核照片：{ image: 'data:image/jpeg;base64,…' }
    if (typeof body.image === 'string') return jsonResponse(await moderatePhoto(env, body.image, at));
    return jsonResponse(await moderate(env, typeof body.text === 'string' ? body.text.slice(0, 600) : '', at));
  }
  // 漂流瓶沒通過審核的（最近 7 天）
  if (req.method === 'GET' && path === '/api/admin/bottle-rejects') return jsonResponse({ rejects: await adminBottleRejects(env, now) });
  // 有活動、還沒畫地圖的國家（v1.793）：列出來；{ country, dismissed } 收起來（知道了）或放回來
  if (req.method === 'GET' && path === '/api/admin/countries') return jsonResponse({ countries: await listUnmapped(env) });
  if (req.method === 'POST' && path === '/api/admin/countries') return jsonResponse({ countries: await setCountryDismissed(env, await readJson(req)) });
  // 處理完的刪掉：/api/admin/bottle-rejects/123 刪一筆；/api/admin/bottle-rejects?upTo=123 刪 123 以前的全部
  const rejectDel = /^\/api\/admin\/bottle-rejects(?:\/(\d+))?$/.exec(path);
  if (req.method === 'DELETE' && rejectDel) {
    const id = rejectDel[1] ? Number(rejectDel[1]) : undefined;
    const upTo = Number(url.searchParams.get('upTo')) || undefined;
    if (!id && !upTo) throw new HttpError(400, 'id or upTo required');
    await deleteBottleRejects(env, { id, upTo });
    return jsonResponse({ rejects: await adminBottleRejects(env, now) });
  }
  // 漂流瓶：?status=active|hidden|deleted|removed
  if (req.method === 'GET' && path === '/api/admin/bottles') {
    return jsonResponse({ bottles: await adminListBottles(env, url.searchParams.get('status')) });
  }
  const bottleAdmin = /^\/api\/admin\/bottles\/(\d+)\/(remove|restore)$/.exec(path);
  if (req.method === 'POST' && bottleAdmin) {
    return jsonResponse(await adminSetBottle(env, Number(bottleAdmin[1]), bottleAdmin[2] === 'remove' ? 'removed' : 'active'));
  }

  // 固定據點審核佇列：?status=pending|approved|rejected
  if (req.method === 'GET' && path === '/api/admin/spot-requests') {
    return jsonResponse({ requests: await listSpotRequests(env, url.searchParams.get('status')) });
  }

  // 通過（再按一次就是修改）：{ title, item?, kind?, place_text?, place_query? 或 lat、lng, from?, until?, open?, close? }
  const spotOk = /^\/api\/admin\/spot-requests\/(\d+)\/approve$/.exec(path);
  if (req.method === 'POST' && spotOk) {
    return jsonResponse(await approveSpotRequest(env, Number(spotOk[1]), await readJson<ApproveBody>(req), now));
  }

  // 一次性：還在雷達上的事件，依當初的 AI 判讀標出「沒寫結束時間」「沒寫最後一天」（0015 之前建的）
  if (req.method === 'POST' && path === '/api/admin/backfill-open-end') {
    const { results } = await env.DB.prepare(
      `SELECT e.id, e.title, e.spot, e.all_day, p.extraction FROM events e JOIN posts p ON p.id = e.post_id
        WHERE e.status IN ('upcoming', 'active') AND p.source NOT IN ('official', 'spot') AND p.extraction IS NOT NULL`,
    ).all<{ id: number; title: string; spot: number; all_day: number; extraction: string }>();
    const day = (iso: string | null): string => (iso ?? '').slice(0, 10);
    const updates = [];
    for (const r of results) {
      const ex = normalizeExtraction((safeParse(r.extraction) as { response?: unknown } | null)?.response ?? null)?.events.find((x) => x.title === r.title);
      if (!ex) continue;
      const endOpen = r.all_day === 0 && ex.end_at === null;
      const untilOpen = r.spot === 1 && ex.until === null && !(ex.end_at && day(ex.end_at) > day(ex.start_at));
      updates.push(env.DB.prepare('UPDATE events SET end_open = ?, until_open = ? WHERE id = ?').bind(endOpen ? 1 : 0, untilOpen ? 1 : 0, r.id));
    }
    if (updates.length > 0) await env.DB.batch(updates);
    return jsonResponse({ checked: results.length, updated: updates.length });
  }

  // 查地點（給審核用）：{ q }，回傳門牌解析、門牌定位與最後用的座標
  // 馬上重查車掃路線上寫了門牌、沒有確切位置的站（排程每 10 分鐘也會查）
  if (req.method === 'POST' && path === '/api/admin/relocate-routes') {
    return jsonResponse(await relocateRouteStops(env, now));
  }

  // 馬上分一輪店家的細類（排程每 10 分鐘也會分，storeSubs.ts）：{ limit? }，最多 50 家
  if (req.method === 'POST' && path === '/api/admin/store-subs') {
    const limit = Number(((await req.json().catch(() => ({}))) as { limit?: unknown }).limit);
    return jsonResponse(await classifyStoreSubs(env, now, Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 50) : undefined));
  }

  if (req.method === 'POST' && path === '/api/admin/geocode') {
    const body = await readJson<{ q?: string; refresh?: boolean }>(req);
    const q = (body.q ?? '').trim();
    if (!q) throw new HttpError(400, 'q is required');
    const debug: { error?: string } = {};
    const address = parseTwAddress(q);
    // refresh：清掉這個門牌的快取重查（規則改了、之前查錯）
    if (body.refresh && address) await env.DB.prepare('DELETE FROM geocode_cache WHERE query = ?').bind(addressCacheKey(address)).run();
    const byAddress = await geocodeAddress(env, q, debug);
    // forEvent：判讀事件時實際的定位（門牌查不到退到那條路、再退到鄉鎮區）
    return jsonResponse({ address, byAddress, error: debug.error ?? null, located: await locatePlace(env, q), forEvent: await locatePlaceForEvent(env, q, q, Date.now() + 8000) });
  }

  // 用目前的規則重跑一次自動審核（例如自動審核暫時失敗的）
  const spotAuto = /^\/api\/admin\/spot-requests\/(\d+)\/auto$/.exec(path);
  if (req.method === 'POST' && spotAuto) {
    const row = await env.DB.prepare('SELECT * FROM spot_requests WHERE id = ?').bind(Number(spotAuto[1])).first<SpotRequestRow>();
    if (!row) throw new HttpError(404, 'request not found');
    return jsonResponse(await autoReview(env, row, now));
  }

  // 不通過：{ reason }；已通過的會從雷達撤下
  const spotNo = /^\/api\/admin\/spot-requests\/(\d+)\/reject$/.exec(path);
  if (req.method === 'POST' && spotNo) {
    const body = await readJson<{ reason?: string }>(req);
    return jsonResponse(await rejectSpotRequest(env, Number(spotNo[1]), body.reason ?? null, now));
  }

  // ?confirm=rejected 看回報的人說判讀錯的、pending 還沒確認的
  // D1 讀了幾列：?day=YYYY-MM-DD（UTC，預設今天），加上最近一次排程讀最多的查詢
  // 統計頁（stats.html）：最近幾天（最多 30 天，資料只留 30 天）回報的帳號、主題、關鍵字…，只有數字
  if (req.method === 'GET' && path === '/api/admin/stats') {
    const days = Math.min(30, Math.max(1, Math.round(Number(url.searchParams.get('days')) || 30)));
    return jsonResponse(await adminStats(env, now, days));
  }
  // 公開的雷達統計不列哪些帳號（作者要求）：{ username, hide }
  if (req.method === 'POST' && path === '/api/admin/stats/hide') {
    const body = (await req.json().catch(() => ({}))) as { username?: unknown; hide?: unknown };
    if (typeof body.username !== 'string' || !ACCOUNT_RE.test(body.username.trim().replace(/^@/, '').toLowerCase())) throw new HttpError(400, '帳號名稱不對');
    return jsonResponse({ hidden: await setHiddenAccount(env, body.username, body.hide !== false, now) });
  }

  if (req.method === 'GET' && path === '/api/admin/usage') {
    const day = url.searchParams.get('day') ?? new Date(now * 1000).toISOString().slice(0, 10);
    const r = await env.DB.prepare('SELECT label, calls, rows_read FROM d1_usage WHERE day = ? ORDER BY rows_read DESC').bind(day).all();
    const top = await env.DB.prepare("SELECT value, updated_at FROM settings WHERE key = 'usage:cron:top'").first<{ value: string; updated_at: number }>();
    return jsonResponse({ day, usage: r.results, cronTop: top ? { at: top.updated_at, queries: safeParse(top.value) } : null });
  }

  if (req.method === 'GET' && path === '/api/admin/posts') {
    const confirm = url.searchParams.get('confirm');
    const r = confirm
      ? await env.DB.prepare('SELECT * FROM posts WHERE confirm_state = ? ORDER BY fetched_at DESC LIMIT 100').bind(confirm).all()
      : await env.DB.prepare('SELECT * FROM posts ORDER BY fetched_at DESC LIMIT 100').all();
    return jsonResponse({ posts: r.results.map((p) => ({ ...p, extraction: safeParse(p.extraction as string | null) })) });
  }

  // 還沒處理的有哪些（只有編號）：管理者打開雷達、回報管理時算有幾則新的（2026-12-24）
  if (req.method === 'GET' && path === '/api/admin/pending') return jsonResponse(await adminPending(env));

  // 許願：列表（scope=open 待處理、done 結案的）、改進度和回覆（{ status?, reply? }，不通過、做不出來會退順幣）
  // 台派雷達：等判斷的店家、判斷 { action: 'approve' | 'refuse', reason? }
  if (req.method === 'GET' && path === '/api/admin/reviews') return jsonResponse({ reviews: await adminListReviews(env, now) });
  // 貼文（link-）和 Threads 個人頁（prof-，v1.889 起）的回報都會送來判斷；v1.889 只認 link- 的，個人頁按放上雷達回 not found
  const adminReview = /^\/api\/admin\/reviews\/([^/]+)$/.exec(path);
  if (req.method === 'POST' && adminReview && REPORT_POST_ID_RE.test(adminReview[1])) return jsonResponse(await adminDecideReview(env, adminReview[1], await readJson<unknown>(req), now));
  // 市政問題的後續進度：列表（scope=pending 等審核、done 處理過的）、處理 { action: approve | reject | title | delete, title? }
  if (req.method === 'GET' && path === '/api/admin/issue-updates') return jsonResponse({ updates: await adminListUpdates(env, url.searchParams.get('scope')) });
  const adminUpdate = /^\/api\/admin\/issue-updates\/(\d+)$/.exec(path);
  if (req.method === 'POST' && adminUpdate) return jsonResponse(await adminDecideUpdate(env, Number(adminUpdate[1]), await readJson<unknown>(req), now));
  // 台派雷達的補充貼文（2026-12-13）：列表（scope=pending 等審核、done 處理過的）、處理 { action: approve | reject | delete }
  if (req.method === 'GET' && path === '/api/admin/taipai-supports') return jsonResponse({ supports: await adminListSupports(env, url.searchParams.get('scope')) });
  // 補充貼文記標籤（2026-12-14）之前就補充的：從存的判讀結果補記標籤、已經通過的補到店家上（跑一次）
  if (req.method === 'POST' && path === '/api/admin/taipai-supports/fill-tags') return jsonResponse({ filled: await fillSupportTags(env, now) });
  const adminSupport = /^\/api\/admin\/taipai-supports\/(\d+)$/.exec(path);
  if (req.method === 'POST' && adminSupport) return jsonResponse(await adminDecideSupport(env, Number(adminSupport[1]), await readJson<unknown>(req), now, mergeTagsAt(env, now), keepChosenTags, (device, postId) => creditReport(env, device, postId, now)));
  if (req.method === 'GET' && path === '/api/admin/wishes') return jsonResponse({ wishes: await adminListWishes(env, url.searchParams.get('scope')) });
  const adminWish = /^\/api\/admin\/wishes\/(\d+)$/.exec(path);
  if (req.method === 'POST' && adminWish) return jsonResponse({ wish: await adminSetWish(env, Number(adminWish[1]), await readJson<unknown>(req), now) });

  // 手動加的關鍵字：回報的人直接修改時加的候選，管理者採用了之後的判讀才用（learnedTags.ts）
  if (path === '/api/admin/learned-tags') {
    if (req.method === 'POST') {
      const body = await readJson<{ module?: unknown; tag?: unknown; status?: unknown }>(req);
      const status = body.status === 'adopted' || body.status === 'rejected' || body.status === 'pending' ? body.status : null;
      if (typeof body.module !== 'string' || typeof body.tag !== 'string' || !status) throw new HttpError(400, 'module, tag, status (adopted / rejected / pending) are required');
      if (!(await setLearnedTag(env, body.module, body.tag, status, now))) throw new HttpError(404, 'no such tag');
    } else if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    return jsonResponse({ tags: await listLearnedTags(env) });
  }

  // 台派用詞：判成台派的依據，候選（採用、不算台派）、採用的、不算的（taipaiWords.ts）
  if (path === '/api/admin/taipai-words') {
    if (req.method === 'POST') {
      const body = await readJson<{ word?: unknown; status?: unknown }>(req);
      const status = body.status === 'adopted' || body.status === 'rejected' || body.status === 'pending' ? body.status : null;
      const word = cleanTaipaiWord(body.word);
      if (!word || !status) throw new HttpError(400, 'word, status (adopted / rejected / pending) are required');
      await setTaipaiWord(env, word, status, now);
    } else if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    return jsonResponse({ words: await listTaipaiWords(env) });
  }

  if (req.method === 'GET' && path === '/api/admin/keywords') {
    return allKeywords();
  }

  if (req.method === 'POST' && path === '/api/admin/keywords') {
    // 管理員新增的關鍵字是固定搜尋（pinned），不受 7 天規則影響
    const body = await readJson<{ term?: unknown }>(req);
    const term = normalizeKeyword(body.term);
    if (!term) throw new HttpError(400, 'term must be 2-20 chars');
    await env.DB.prepare(
      "INSERT INTO keywords (term, enabled, pinned, source, created_at) VALUES (?, 1, 1, 'admin', ?) ON CONFLICT(term) DO UPDATE SET enabled = 1, pinned = 1",
    )
      .bind(term, now)
      .run();
    return allKeywords();
  }

  const kwMatch = /^\/api\/admin\/keywords\/(\d+)$/.exec(path);
  if (req.method === 'DELETE' && kwMatch) {
    await env.DB.prepare('UPDATE keywords SET enabled = 0, pinned = 0 WHERE id = ?').bind(Number(kwMatch[1])).run();
    return allKeywords();
  }

  if (req.method === 'POST' && path === '/api/admin/token') {
    const body = await readJson<{ access_token?: string; expires_in?: number }>(req);
    if (!body.access_token) throw new HttpError(400, 'access_token is required');
    await saveAccessToken(env, body.access_token, body.expires_in);
    return jsonResponse({ ok: true });
  }

  if (req.method === 'GET' && path === '/api/admin/token') {
    const token = await getAccessToken(env);
    const exp = await env.DB.prepare("SELECT value FROM settings WHERE key = 'threads_token_expires_at'").first<{ value: string }>();
    return jsonResponse({ has_token: !!token, token_suffix: token ? token.slice(-6) : null, expires_at: exp ? Number(exp.value) : null });
  }

  throw new HttpError(404, 'not found');
}

function safeParse(s: string | null): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

/** 隱私權政策承諾的保存期限：貼文與事件最多留 30 天 */
const RETENTION_SEC = 30 * 86400;
async function purgeOldData(env: Env, now: number): Promise<number> {
  const cutoff = now - RETENTION_SEC;
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM events WHERE end_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM posts WHERE fetched_at < ? AND id NOT IN (SELECT post_id FROM events)').bind(cutoff),
    // 手動改的地點、時間跟著貼文
    env.DB.prepare('DELETE FROM manual_fixes WHERE post_id NOT IN (SELECT id FROM posts)'),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0) + (await purgeReports(env, cutoff)) + (await purgeBottles(env, cutoff)) + (await purgeBottleRejects(env, now)) + (await purgeBottleReads(env, now)) + (await purgeCards(env, cutoff)) + (await purgeRat(env, now, cutoff)) + (await purgeAccounts(env, now, cutoff)) + (await purgePlans(env, now, cutoff)) + (await purgePlanPhotos(env, now, cutoff).catch((e) => (console.warn('plan photo purge failed', e), 0))) + (await purgeWishes(env, cutoff)) + (await purgeWoofJobs(env, cutoff)) + (await purgeSubscriptions(env, cutoff)) + (await purgeFeedback(env, cutoff)) + (await purgeIssueUpdates(env, cutoff)) + (await purgeTaipaiSupports(env, cutoff)) + (await purgeGeoSearch(env, now)) + (await purgeSightPhotos(env).catch((e) => (console.warn('sight photo purge failed', e), 0)));
}

async function refreshTokenJob(env: Env): Promise<void> {
  const client = await makeClient(env);
  if (client.mode !== 'live') return;
  const r = await client.refreshToken();
  if (!r) {
    console.warn('token refresh returned nothing');
    return;
  }
  await saveAccessToken(env, r.access_token, r.expires_in);
  console.log(`threads token refreshed, expires in ${r.expires_in}s`);
}

/** 店家自動分細類（storeSubs.ts）上一輪還有在分：這個 isolate 每 10 分鐘跑；分完了改成每小時看一次（少讀一點資料庫） */
let storeSubsBusy = true;

async function runScheduled(env: Env, cron: string, meter: D1Meter): Promise<void> {
  await loadCustomTypes(env);
  if (cron === REFRESH_CRON) {
    await refreshTokenJob(env);
    return;
  }
  const now = nowSec();
  // 每一項工作讀了幾列分開算（meter.label）
  const step = <T>(label: string, fn: () => Promise<T>): Promise<T> => {
    meter.label = `cron:${label}`;
    return fn();
  };
  const client = await makeClient(env);
  // AUTO_SOURCES = "false"：不自動抓資料（Threads 關鍵字搜尋、新聞、官方航線），資料只從使用者回報來
  const auto = env.AUTO_SOURCES !== 'false';
  const ingest = auto ? await step('ingest', () => ingestAll(env, client, now)) : null;
  const backlog = await step('backlog', () => processBacklog(env, now));
  // 活動頁的回報以前被補判讀多存的那幾筆（只做一次）
  const copies = await step('copies', () => dropBacklogCopies(env, now)).catch((e) => ({ error: String(e) }));
  // 官方航線與車掃地圖每次都讀（路段認領人數會一直變），新聞每 30 分鐘（cron 每 10 分鐘跑一次）
  const minute = new Date(now * 1000).getUTCMinutes();
  const voyage = auto ? await step('voyage', () => syncVoyage(env, now)).catch((e) => ({ error: String(e) })) : null;
  const news = auto && minute % 30 < 10 ? await step('news', () => ingestNews(env, now)).catch((e) => ({ error: String(e) })) : null;
  const lifecycle = await step('lifecycle', () => updateLifecycle(env, client, now));
  // 剛開始的發放、活動推給 1 公里內有開通知的人
  const pushed = await step('push', () => pushStarted(env, now)).catch((e) => ({ error: String(e) }));
  // 沒寫最後一天的固定據點每天往後補時段（發完為止，不預設最後一天）
  // 下面幾項每次都要掃很多列（D1 免費方案每天讀 500 萬列），不用每 10 分鐘：每小時一次（整點後 10 分鐘內那次）
  const hourly = minute < 10;
  const extended = hourly ? await step('extend', () => extendOpenSpots(env, now)).catch((e) => ({ error: String(e) })) : null;
  // 有門牌卻只定位到路或鄉鎮區的，定時重查門牌（Overpass 恢復、OSM 補了門牌就改成精確位置）
  const relocated = hourly ? await step('relocate', () => relocateApprox(env, now)).catch((e) => ({ error: String(e) })) : null;
  // 車掃路線上寫了門牌、當時沒查到確切位置的站：每 10 分鐘重查幾站（車掃多半當天就開始，等不了一小時）
  const routeStops = await step('route-stops', () => relocateRouteStops(env, now)).catch((e) => ({ error: String(e) }));
  const links = hourly ? await step('links', () => recheckLinks(env, now)).catch((e) => ({ error: String(e) })) : null;
  // 新聞、貼文講的是官方車掃就併進去（不管誰先到，每 30 分鐘重新比對；回報確認時另外會比對）
  const merge = auto && minute % 30 < 10 ? await step('merge', () => mergeIntoOfficial(env, now)).catch((e) => ({ error: String(e) })) : null;
  // 市民之夜的直播派對地點：到晚上 10 點前每 30 分鐘讀一次（night.ts）
  const night = await step('night', () => syncNightVenues(env, now)).catch((e) => ({ error: String(e) }));
  const drift = bottlesEnabled(env) ? await step('drift', () => driftBottles(env, now)).catch((e) => ({ error: String(e) })) : null;
  // 店家的細類（2026-12-03 使用者說餐廳、美容分細類，舊的店家用 AI 分）：一輪最多 20 家，只問細類、其他不動
  const storeSubs =
    hourly || storeSubsBusy
      ? await step('store-subs', async () => {
          const subs = await classifyStoreSubs(env, now);
          // 沒有關鍵字的店家補 hashtag（2026-12-03 使用者說的）：台派用詞不當關鍵字
          const tags = await fillStoreTags(env, now, undefined, undefined, await allTaipaiWords(env).catch(() => []));
          return { ...subs, tags };
        }).then(
          (r) => ((storeSubsBusy = r.checked > 0 || !!r.failed || r.tags.checked > 0 || !!r.tags.failed), r),
          (e) => ({ error: String(e) }),
        )
      : null;
  // 搬家暫存的（2026-12-21）：沒被拿走的 10 分鐘後清掉內容（每 10 分鐘）
  await step('site-moves', () => purgeMoves(env, now)).catch((e) => console.warn('site-moves purge failed', e));
  // 滅鼠行動上一週的前三名發順幣（星期一 0 點換週）
  if (hourly) await step('rat', () => settleRat(env, now)).catch((e) => console.warn('rat settle failed', e));
  const purged = hourly ? await step('purge', () => purgeOldData(env, now)) : null;
  meter.label = '';
  console.log(JSON.stringify({ cron, mode: client.mode, ingest, backlog, copies, voyage, news, lifecycle, pushed, extended, relocated, routeStops, links, merge, night, drift, storeSubs, purged, rowsRead: meter.rowsRead }));
}

/** 這個 isolate 累積、還沒寫進 d1_usage 的 API 讀取量；最多每 2 分鐘寫一次 */
const pendingUsage = new Map<string, { calls: number; rows: number }>();
let usageFlushedAt = 0;
const USAGE_FLUSH_MS = 120_000;

function noteUsage(label: string, rows: number): void {
  const cur = pendingUsage.get(label) ?? { calls: 0, rows: 0 };
  cur.calls++;
  cur.rows += rows;
  pendingUsage.set(label, cur);
}

async function flushUsage(db: D1Database, force = false): Promise<void> {
  if (pendingUsage.size === 0 || (!force && Date.now() - usageFlushedAt < USAGE_FLUSH_MS)) return;
  usageFlushedAt = Date.now();
  const day = new Date().toISOString().slice(0, 10);
  const rows = [...pendingUsage];
  pendingUsage.clear();
  await db
    .batch(
      rows.map(([label, v]) =>
        db
          .prepare('INSERT INTO d1_usage (day, label, calls, rows_read) VALUES (?, ?, ?, ?) ON CONFLICT(day, label) DO UPDATE SET calls = calls + excluded.calls, rows_read = rows_read + excluded.rows_read')
          .bind(day, label, v.calls, v.rows),
      ),
    )
    .catch((e) => console.warn('usage flush failed', e));
}

/** API 的標籤：路徑裡的編號換成 :id */
const usageLabel = (method: string, path: string): string => `${method} ${path.replace(/\/(?:link-[\w.-]+|prof-[\w.-]+|shop-[\w-]+|spot-[\w-]+|\d+)(?=\/|$)/g, '/:id')}`;

export default {
  async fetch(req, rawEnv, ctx) {
    const meter = new D1Meter();
    const env = withResilientDb(rawEnv, meter);
    const reqPath = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    // 讀了幾列：回應標頭附上（方便量），也累積起來寫進 d1_usage
    const done = (res: Response): Response => {
      res.headers.set('x-d1-rows-read', String(meter.rowsRead));
      // 管理者：附上讀最多的查詢
      if (isAdmin(req, rawEnv)) res.headers.set('x-d1-top', encodeURIComponent(JSON.stringify(meter.top(10))));
      if (reqPath.startsWith('/api/')) {
        noteUsage(usageLabel(req.method, reqPath), meter.rowsRead);
        ctx.waitUntil(flushUsage(rawEnv.DB));
      }
      return res;
    };
    const cors = corsHeaders(env, req.headers.get('origin'));
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      // Response.redirect() 等回應的標頭是唯讀的，先複製一份再補 CORS 標頭
      const original = await handle(req, env, ctx);
      // 有寫入的請求（回報、確認、管理者修改）：這個 isolate 暫存的事件清掉，下一次重讀
      if (req.method !== 'GET') clearEventSnapshots();
      const out = new Response(original.body, original);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return done(out);
    } catch (e) {
      if (e instanceof HttpError || e instanceof ReportError || e instanceof PushError) return done(jsonResponse({ error: e.message }, e.status, cors));
      // 非預期的錯誤（重試後還是失敗的資料庫錯誤等）：使用者只看到「暫時失敗」，細節留在紀錄；管理 API 照樣回傳細節方便除錯
      console.error(e);
      const detail = e instanceof Error ? e.message : String(e);
      const admin = new URL(req.url).pathname.startsWith('/api/admin/');
      return jsonResponse({ error: admin ? detail : '暫時失敗，請再試一次' }, isTransient(e) ? 503 : 500, cors);
    }
  },

  async scheduled(event, env, ctx) {
    const meter = new D1Meter();
    ctx.waitUntil(
      runScheduled(withResilientDb(env, meter), event.cron, meter).finally(async () => {
        for (const [label, rows] of meter.byLabel) noteUsage(label, rows);
        await flushUsage(env.DB, true);
        // 最近一次排程讀最多的查詢（找出哪裡讀太多）
        await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
          .bind('usage:cron:top', JSON.stringify(meter.top(25)), nowSec())
          .run()
          .catch(() => undefined);
      }),
    );
  },
} satisfies ExportedHandler<Env>;

// Durable Object 的類別要從主程式匯出
export { WoofBuilder } from './woofBuilder';
