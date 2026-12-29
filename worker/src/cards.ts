/**
 * 收集卡（尋找小法）：在汪星的 3D 國館點到小法就拿到 No.001（雷達上點到不算，前端決定）；
 * 回報、確認、放上雷達的活動累計滿 5 則拿到 No.002「古錐媽的肉乾」，每一則給一枚順幣（v1.827；順幣拿來許願 wishes.ts、瞬間移動）。
 * No.004「滅鼠行動」過關由伺服器給（rat.ts，2026-12-29 使用者說「過關可以在收藏那邊拿到一張卡片」）；No.005 在 3D 登上台北 101 頂端（使用者說的）。
 * No.006 帶小法出門 5 次（walkDog，2026-12-29 使用者說的），一起拿到可以一直用的牽繩。
 * 不用登入，用瀏覽器的裝置代碼（加鹽雜湊）認人；伺服器記哪張卡、什麼時候、在哪裡拿到，第幾位拿到照拿到的順序算（id 由小到大）
 */
import type { Env } from './env';
import { hashSalt, ReportError } from './reports';
import { sha1Hex } from './sources/text';

/** 有哪些卡，每張卡可以寫的地點（小法：前端照小法當時的位置判斷，伺服器只收這幾個，其他的寫最後一個；肉乾：回報拿到的） */
export const CARDS = { xiaofa: ['碑林', '翠湖', '映池', '國父紀念館', '櫻花步道', '中山公園'], jerky: ['回報'], mayor: ['洋流總部'], rat: ['民權東路三段60巷'], tower101: ['台北 101 頂端'], leash: ['汪星'] } as const;
export type CardId = keyof typeof CARDS;
/** 點到就拿得到的卡（/api/cards/claim）；其他的照規則由伺服器給（肉乾：回報累計） */
// 你的市長（No.003）：在瀏覽器裡看完洋流總部的動畫、點完五個政策按鈕才領（跟小法一樣是瀏覽器判斷的）
// 台北 101 頂端（No.005）：在 3D 爬到尖塔頂端就領，也是瀏覽器判斷的
const TAP_CARDS: readonly CardId[] = ['xiaofa', 'mayor', 'tower101'];
/** 道具（順幣：順著洋流的金幣，v1.542 起每滿 5 則可以選肉乾或順幣，v1.579 每滿 5 則一枚，v1.827 每一則一枚） */
// 牽繩（2026-12-29）：帶小法出門滿 WALKS_FOR_LEASH 次給一條，扣上、解開都是 3D 裡自己算的，不會用掉
export const ITEMS = { jerky: '古錐媽的肉乾', coin: '順幣', leash: '牽繩' } as const;
export type ItemId = keyof typeof ITEMS;
/** 還沒選的獎勵：item_grants 先記成 pick，選了改成那個道具（同一個原因只有一筆，所以不會選兩次） */
export const PICK = 'pick';
/** 滿 5 則的獎勵可以選哪些 */
export const PICKABLE: readonly ItemId[] = ['jerky', 'coin'];
/** 回報累計幾則拿到肉乾卡；一台一天（台灣時間）最多算幾則 */
export const REPORTS_PER_JERKY = 5;
export const CREDITS_PER_DAY = 20;
/**
 * 回報放上雷達給幾枚順幣：活動雷達的新活動、台派雷達的新店家一則 5 枚（2026-12-22 使用者說「新增活動或新的台派店家 改成5枚順幣」），
 * 其他雷達、台派雷達的補充貼文一則 1 枚
 */
export const NEW_COINS = 5;
export const coinsForNew = (module: string): number => (module === 'current' || module === 'taipai' ? NEW_COINS : 1);
/** 同一個 IP 一小時最多拿幾張（一直清掉瀏覽器資料重拿，「第幾位」會被灌） */
export const CLAIMS_PER_IP_HOUR = 20;

export interface CardClaim {
  card: CardId;
  place: string;
  /** 拿到的時間（秒） */
  at: number;
  /** 第幾位拿到這張卡 */
  serial: number;
}

/** 檢查要拿哪張卡、在哪裡找到；不對回傳錯誤訊息 */
export function parseClaim(body: unknown): { card: CardId; place: string } | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.card !== 'string' || !Object.prototype.hasOwnProperty.call(CARDS, b.card)) return '沒有這張卡';
  const card = b.card as CardId;
  if (!TAP_CARDS.includes(card)) return '這張卡要照規則拿，不能直接拿';
  const places: readonly string[] = CARDS[card];
  return { card, place: typeof b.place === 'string' && places.includes(b.place) ? b.place : places[places.length - 1] };
}

const SELECT = 'SELECT c.card, c.place, c.created_at AS at, (SELECT COUNT(*) FROM card_claims c2 WHERE c2.card = c.card AND c2.id <= c.id) AS serial FROM card_claims c';

/** 道具有幾個（還沒用掉的） */
export interface ItemCount {
  item: ItemId;
  count: number;
}

/** 這個瀏覽器拿到的卡、道具、還有幾份獎勵沒選（picks） */
export async function myCards(env: Env, device: string | null): Promise<{ cards: CardClaim[]; items: ItemCount[]; picks: number }> {
  if (!device) return { cards: [], items: [], picks: 0 };
  const [c, i] = await env.DB.batch([
    env.DB.prepare(`${SELECT} WHERE c.device_id = ? ORDER BY c.id`).bind(device),
    // 雞肉乾算還有幾根（一包 JERKY_STICKS 根，扣掉吃掉的），其他道具一筆一個
    env.DB.prepare(`SELECT item, SUM(CASE WHEN item = 'jerky' THEN ${JERKY_STICKS} - eaten ELSE 1 END) AS count FROM item_grants WHERE device_id = ? AND used_at IS NULL GROUP BY item ORDER BY MIN(id)`).bind(device),
  ]);
  const all = (i.results ?? []) as Array<{ item: string; count: number }>;
  return {
    cards: (c.results ?? []) as CardClaim[],
    // 牽繩一條就夠：兩台都拿過、搬到一起的也只算一條
    items: all.filter((x): x is ItemCount => Object.prototype.hasOwnProperty.call(ITEMS, x.item)).map((x) => (x.item === 'leash' ? { ...x, count: 1 } : x)),
    picks: all.find((x) => x.item === PICK)?.count ?? 0,
  };
}

/** 回報累計拿到的東西：這次新拿到的卡、這次新拿到幾個道具、這次多了幾份可以選的獎勵（picks）；今天已經算滿（capped）的這則不算 */
export interface ReportReward {
  credits: number;
  card?: CardClaim;
  items: ItemCount[];
  picks?: number;
  capped?: boolean;
}

/** 台灣時間今天 0 點（秒） */
export const taipeiDayStart = (now: number): number => Math.floor((now + 8 * 3600) / 86400) * 86400 - 8 * 3600;
/**
 * 回報、確認、放上雷達了：記一則（同一則只記一次；這台今天已經記滿 CREDITS_PER_DAY 則就不記），
 * 累計滿 5 則拿到肉乾卡；每一則給 coins 枚順幣（coinsForNew；一枚一筆，第二枚起原因是 reports:n:2…）。
 * v1.827 使用者說「一個活動就拿到一枚順幣」起每一則都給，以前是每滿 5 則一枚，v1.542–v1.578 是一份獎勵讓他選肉乾或順幣（pickReward 留給舊網頁）。
 * 原因記累計到第幾則（reports:n），同一個數字只給一次：刪掉再貼回到同一個數字不會再給；改版前的 reports:5、reports:10… 照舊算，
 * 以前沒給的（每 5 則中間那幾則）不補（v1.541 以前直接給肉乾，原因一樣是 reports:n，所以照原因判斷、不管是哪個道具）。
 * 台派雷達的補充貼文算進台派分數也記一則（2026-12-17 使用者說「補充的貼文也可以拿到順幣」）：一則貼文一枚，補充到好幾家店、自己也放上雷達的還是一枚
 */
export async function creditReport(env: Env, device: string | null, postId: string, now: number, coins = 1): Promise<ReportReward | null> {
  if (!device) return null;
  const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM report_credits WHERE device_id = ? AND created_at >= ?').bind(device, taipeiDayStart(now)).first<{ n: number }>();
  const total = async (): Promise<number> => (await env.DB.prepare('SELECT COUNT(*) AS n FROM report_credits WHERE device_id = ?').bind(device).first<{ n: number }>())?.n ?? 0;
  if ((today?.n ?? 0) >= CREDITS_PER_DAY) return { credits: await total(), items: [], capped: true };
  const added = await env.DB.prepare('INSERT OR IGNORE INTO report_credits (post_id, device_id, created_at) VALUES (?, ?, ?)').bind(postId, device, now).run();
  const credits = await total();
  const reward: ReportReward = { credits, items: [] };
  // 這則已經算過了（同一則補充到另一家店、補充過又放上雷達）：不再給
  if (credits < 1 || !added.meta.changes) return reward;
  const [item, card] = await env.DB.batch([
    // 獎勵不用選，直接給順幣（v1.579 使用者說「雞肉乾在拿到卡後，獎勵就不用再出現選擇」；以前還沒選的 pick 在 migration 0051 改成順幣）
    env.DB.prepare(
      `WITH RECURSIVE n(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < ?1), g(reason) AS (SELECT ?2 || CASE WHEN k = 1 THEN '' ELSE ':' || k END FROM n)
       INSERT OR IGNORE INTO item_grants (device_id, item, reason, created_at) SELECT ?3, 'coin', g.reason, ?4 FROM g WHERE NOT EXISTS (SELECT 1 FROM item_grants i WHERE i.device_id = ?3 AND i.reason = g.reason)`,
    ).bind(coins, `reports:${credits}`, device, now),
    ...(credits >= REPORTS_PER_JERKY ? [env.DB.prepare("INSERT OR IGNORE INTO card_claims (card, device_id, place, created_at) VALUES ('jerky', ?, '回報', ?)").bind(device, now)] : []),
  ]);
  if (card?.meta.changes) reward.card = (await env.DB.prepare(`${SELECT} WHERE c.device_id = ? AND c.card = 'jerky'`).bind(device).first<CardClaim>()) ?? undefined;
  if (item.meta.changes) reward.items = [{ item: 'coin', count: item.meta.changes }];
  return reward;
}

/** 選獎勵要選哪個道具；不對回傳錯誤訊息 */
export function parsePick(body: unknown): ItemId | string {
  const item = (body as { item?: unknown } | null)?.item;
  return typeof item === 'string' && (PICKABLE as readonly string[]).includes(item) ? (item as ItemId) : '只能選古錐媽的肉乾或順幣';
}

/** 選一份獎勵（最早的那份）：改成選的道具，回傳這台現在的道具、還有幾份沒選 */
export async function pickReward(env: Env, device: string | null, body: unknown): Promise<{ item: ItemId; items: ItemCount[]; picks: number }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const item = parsePick(body);
  if (!(PICKABLE as readonly string[]).includes(item)) throw new ReportError(400, item);
  const r = await env.DB.prepare(`UPDATE item_grants SET item = ? WHERE id = (SELECT id FROM item_grants WHERE device_id = ? AND item = '${PICK}' AND used_at IS NULL ORDER BY id LIMIT 1) AND item = '${PICK}'`)
    .bind(item, device)
    .run();
  if (!r.meta.changes) throw new ReportError(400, '沒有可以選的獎勵了');
  const mine = await myCards(env, device);
  return { item: item as ItemId, items: mine.items, picks: mine.picks };
}

/**
 * 瞬間移動（v1.816 使用者說點順幣可以選許願或瞬間移動）：花 TELEPORT_COST 枚順幣，地球、汪星、Kepler-22b（v1.817）之間都可以去（之後可以再加）。
 * 伺服器只扣順幣（記 used_for = teleport:地方），換到哪一顆是瀏覽器自己記的。2026-12-23 使用者說「瞬間移動改成5枚順幣」（原本 1 枚）
 */
export const TELEPORT_COST = 5;
export const TELEPORT_TO = ['woof', 'earth', 'kepler22b'] as const;
export type TeleportTo = (typeof TELEPORT_TO)[number];
export function parseTeleport(body: unknown): TeleportTo | string {
  const to = (body as { to?: unknown } | null)?.to;
  return typeof to === 'string' && (TELEPORT_TO as readonly string[]).includes(to) ? (to as TeleportTo) : '不能瞬間移動到那裡';
}
export async function spendTeleport(env: Env, device: string | null, body: unknown, now: number): Promise<{ to: TeleportTo; items: ItemCount[] }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const to = parseTeleport(body);
  if (!(TELEPORT_TO as readonly string[]).includes(to)) throw new ReportError(400, to);
  // 網頁送來畫面上寫的價錢；不一樣（改價錢之前就開著的舊網頁寫 1 枚）先不扣，請他重新整理
  if ((body as { cost?: unknown }).cost !== TELEPORT_COST) throw new ReportError(400, `瞬間移動現在要 ${TELEPORT_COST} 枚順幣，請重新整理頁面再試一次`);
  // 夠 TELEPORT_COST 枚才扣，不夠一枚都不扣（一個 UPDATE，兩邊同時送不會扣到同一枚）
  const coins = "FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL";
  const r = await env.DB.prepare(`UPDATE item_grants SET used_at = ?, used_for = ? WHERE id IN (SELECT id ${coins} ORDER BY id LIMIT ?) AND used_at IS NULL AND (SELECT COUNT(*) ${coins}) >= ?`)
    .bind(now, `teleport:${to}`, device, TELEPORT_COST, device, TELEPORT_COST)
    .run();
  if (!r.meta.changes) throw new ReportError(400, `順幣不夠：瞬間移動要 ${TELEPORT_COST} 枚`);
  return { to: to as TeleportTo, items: (await myCards(env, device)).items };
}

/**
 * 地球的 3D 在馬路邊叫車（2026-12-22 使用者說「在馬路邊可以叫車1順幣 叫完後一台外型像robotaxi(金色那台) 遠處開過來 進去後可以開這台車直到下車為止」）：
 * 扣一枚順幣（used_for = taxi:earth）；車子怎麼開來、開到哪裡都是 3D 裡自己算的（web taxi-road.ts），下車就開走
 */
export const TAXI_COST = 1;
export async function spendTaxi(env: Env, device: string | null, now: number): Promise<{ items: ItemCount[] }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const r = await env.DB.prepare("UPDATE item_grants SET used_at = ?, used_for = 'taxi:earth' WHERE id = (SELECT id FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL ORDER BY id LIMIT 1) AND used_at IS NULL")
    .bind(now, device)
    .run();
  if (!r.meta.changes) throw new ReportError(400, `順幣不夠：叫一台車要 ${TAXI_COST} 枚`);
  return { items: (await myCards(env, device)).items };
}

/** 一包雞肉乾有幾根 */
export const JERKY_STICKS = 5;
/**
 * 餵小法一根雞肉乾（2026-12-17 使用者說「雞肉乾可以拿去餵小法 餵食後 小法會跟你走」；2026-12-18 改成一次一根，原本一次一包）：
 * 伺服器從最早那一包扣一根（eaten + 1），吃完第五根那一包才記用掉（used_for = feed:xiaofa）；
 * 小法跟著你走是 3D 裡自己算的（web dog-pal.ts），離開 3D 就回國館
 */
export async function feedDog(env: Env, device: string | null, now: number): Promise<{ items: ItemCount[] }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const done = `eaten + 1 >= ${JERKY_STICKS}`;
  const r = await env.DB.prepare(
    `UPDATE item_grants SET eaten = eaten + 1, used_at = CASE WHEN ${done} THEN ? END, used_for = CASE WHEN ${done} THEN 'feed:xiaofa' END
      WHERE id = (SELECT id FROM item_grants WHERE device_id = ? AND item = 'jerky' AND used_at IS NULL ORDER BY id LIMIT 1) AND used_at IS NULL`,
  )
    .bind(now, device)
    .run();
  if (!r.meta.changes) throw new ReportError(400, '沒有雞肉乾了，點順幣可以買');
  return { items: (await myCards(env, device)).items };
}

/** 帶小法出門幾次拿到牽繩 */
export const WALKS_FOR_LEASH = 5;
/**
 * 帶小法出門一次（2026-12-29 使用者說「帶他出去5次 新增牽繩道具 可重複使用 並增加收藏卡片」）：3D 裡跟著你的小法跟你一起走出國館時送來，
 * 記一次（最多記到餵過幾根雞肉乾：每次都要先餵，牠才會跟你出門），滿 WALKS_FOR_LEASH 次給牽繩和 No.006 卡（reward）。
 * 已經有牽繩的不再記。這個功能上線以前帶出去的沒有紀錄，從 0 開始算
 */
export async function walkDog(env: Env, device: string | null, now: number): Promise<{ walks: number; need: number; reward: { card?: CardClaim; items: ItemCount[] } }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const count = async (): Promise<number> => (await env.DB.prepare('SELECT COUNT(*) AS n FROM dog_walks WHERE device_id = ?').bind(device).first<{ n: number }>())?.n ?? 0;
  const reward: { card?: CardClaim; items: ItemCount[] } = { items: [] };
  if (await env.DB.prepare("SELECT 1 AS x FROM item_grants WHERE device_id = ? AND item = 'leash'").bind(device).first()) return { walks: await count(), need: WALKS_FOR_LEASH, reward };
  // 以前一次餵一整包的（eaten 是 0、used_for 是 feed:xiaofa）算餵過一次
  await env.DB.prepare(
    `INSERT INTO dog_walks (device_id, created_at) SELECT ?1, ?2
      WHERE (SELECT COUNT(*) FROM dog_walks WHERE device_id = ?1) < (SELECT COALESCE(SUM(MAX(eaten, CASE WHEN used_for = 'feed:xiaofa' THEN 1 ELSE 0 END)), 0) FROM item_grants WHERE device_id = ?1 AND item = 'jerky')`,
  )
    .bind(device, now)
    .run();
  const walks = await count();
  if (walks < WALKS_FOR_LEASH) return { walks, need: WALKS_FOR_LEASH, reward };
  const r = await env.DB.prepare("INSERT OR IGNORE INTO item_grants (device_id, item, reason, created_at) VALUES (?, 'leash', 'walks', ?)").bind(device, now).run();
  if (r.meta.changes) reward.items = [{ item: 'leash', count: 1 }];
  reward.card = await giveCard(env, device, 'leash', '汪星', now);
  return { walks, need: WALKS_FOR_LEASH, reward };
}

/**
 * 用順幣買道具（2026-12-17 使用者說「順幣加入買雞肉乾的功能 一包5枚」）：目前只有雞肉乾，一次買一包。
 * 同一個 batch（一起成功或一起取消）：順幣夠才給一包，有給才扣順幣（used_for = buy:…，跟那一包的 reason 一樣）
 */
export const SHOP = { jerky: 5 } as const;
export type ShopItem = keyof typeof SHOP;
export const parseBuy = (body: unknown): ShopItem | null => {
  const item = (body as { item?: unknown } | null)?.item;
  return typeof item === 'string' && Object.prototype.hasOwnProperty.call(SHOP, item) ? (item as ShopItem) : null;
};
export async function buyItem(env: Env, device: string | null, body: unknown, now: number): Promise<{ item: ShopItem; items: ItemCount[] }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const item = parseBuy(body);
  if (!item) throw new ReportError(400, '沒有賣這個道具');
  const cost = SHOP[item];
  const reason = `buy:${item}:${crypto.randomUUID()}`;
  const coins = "FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL";
  const [got] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO item_grants (device_id, item, reason, created_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) ${coins}) >= ?`).bind(device, item, reason, now, device, cost),
    env.DB.prepare(`UPDATE item_grants SET used_at = ?, used_for = ? WHERE id IN (SELECT id ${coins} ORDER BY id LIMIT ?) AND EXISTS (SELECT 1 FROM item_grants WHERE device_id = ? AND reason = ?)`).bind(now, reason, device, cost, device, reason),
  ]);
  if (!got.meta.changes) throw new ReportError(400, `順幣不夠：一包雞肉乾要 ${cost} 枚`);
  return { item, items: (await myCards(env, device)).items };
}

/** 回報的人自己刪掉：這則不算了（已經給的卡、道具不收回） */
export async function uncreditReport(env: Env, postId: string): Promise<void> {
  await env.DB.prepare('DELETE FROM report_credits WHERE post_id = ?').bind(postId).run();
}

/** 照規則給一張卡（滅鼠行動過關、帶小法出門 5 次）：這次才拿到的回傳那張，早就有的回傳 undefined */
export async function giveCard(env: Env, device: string, card: CardId, place: string, now: number): Promise<CardClaim | undefined> {
  const r = await env.DB.prepare('INSERT OR IGNORE INTO card_claims (card, device_id, place, created_at) VALUES (?, ?, ?, ?)').bind(card, device, place, now).run();
  if (!r.meta.changes) return undefined;
  return (await env.DB.prepare(`${SELECT} WHERE c.device_id = ? AND c.card = ?`).bind(device, card).first<CardClaim>()) ?? undefined;
}

/** 拿一張卡：拿過的回傳原本那張（fresh = false） */
export async function claimCard(env: Env, device: string | null, ip: string, body: unknown, now: number): Promise<{ claim: CardClaim; fresh: boolean }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  const p = parseClaim(body);
  if (typeof p === 'string') throw new ReportError(400, p);
  const mine = (): Promise<CardClaim | null> => env.DB.prepare(`${SELECT} WHERE c.device_id = ? AND c.card = ?`).bind(device, p.card).first<CardClaim>();
  const had = await mine();
  if (had) return { claim: had, fresh: false };
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM card_claims WHERE ip_hash = ? AND created_at > ?').bind(ip, now - 3600).first<{ n: number }>();
  if ((n?.n ?? 0) >= CLAIMS_PER_IP_HOUR) throw new ReportError(429, '這個網路拿太多卡了，請過一陣子再試');
  await env.DB.prepare('INSERT OR IGNORE INTO card_claims (card, device_id, ip_hash, place, created_at) VALUES (?, ?, ?, ?, ?)').bind(p.card, device, ip, p.place, now).run();
  const got = await mine();
  if (!got) throw new ReportError(503, '暫時拿不到卡，請再試一次');
  return { claim: got, fresh: true };
}

/** IP 的雜湊只用來限制頻率、引繼碼過期了：超過保存期限的清掉（卡留著） */
export async function purgeCards(env: Env, cutoff: number): Promise<number> {
  const r = await env.DB.batch([
    env.DB.prepare('UPDATE card_claims SET ip_hash = NULL WHERE created_at < ? AND ip_hash IS NOT NULL').bind(cutoff),
    env.DB.prepare('DELETE FROM card_transfers WHERE expires_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM card_transfer_tries WHERE created_at < ?').bind(cutoff),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}

// ---- 引繼碼（換裝置）：舊裝置產生、新裝置輸入，卡片、道具、回報的累計、許願從舊的裝置搬到新的裝置（回報本身、漂流瓶不動） ----

/** 引繼碼用的字：大寫英文和數字，拿掉容易看錯的 0、O、1、I（32 個字，8 個字約一兆多種） */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 8;
/** 引繼碼多久內有效（秒） */
export const TRANSFER_TTL_SEC = 24 * 3600;
/** 同一個 IP 一小時最多產生、兌換幾次（防亂猜） */
export const TRANSFER_TRIES_PER_HOUR = 10;

/** 產生一組引繼碼：「KX7P-4M2Q」 */
export function makeCode(randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const b = randomBytes(CODE_LEN);
  const c = [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/** 輸入的引繼碼：拿掉空白、連字號，轉大寫；不是 8 個引繼碼用的字就是 null */
export function cleanCode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const c = v.toUpperCase().replace(/[\s\-－‐_]/g, '');
  return c.length === CODE_LEN && [...c].every((ch) => CODE_CHARS.includes(ch)) ? c : null;
}

const codeHash = async (env: Env, code: string): Promise<string> => sha1Hex(`transfer|${code.replace('-', '')}|${await hashSalt(env)}`, 24);

/** 這個 IP 這一小時產生、兌換太多次就擋下來；沒有就記一次 */
async function countTry(env: Env, ip: string, kind: 'make' | 'redeem', now: number): Promise<void> {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM card_transfer_tries WHERE ip_hash = ? AND kind = ? AND created_at > ?').bind(ip, kind, now - 3600).first<{ n: number }>();
  if ((n?.n ?? 0) >= TRANSFER_TRIES_PER_HOUR) throw new ReportError(429, kind === 'make' ? '產生太多次了，請過一陣子再試' : '輸入太多次了，請過一陣子再試');
  await env.DB.prepare('INSERT INTO card_transfer_tries (ip_hash, kind, created_at) VALUES (?, ?, ?)').bind(ip, kind, now).run();
}

/** 舊裝置：產生引繼碼（同一台之前產生、還沒用的作廢） */
export async function makeTransfer(env: Env, device: string | null, ip: string, now: number): Promise<{ code: string; expiresAt: number }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  // 只收藏了漂流瓶的也可以搬（v1.634）
  const has = await env.DB.prepare(
    'SELECT (SELECT COUNT(*) FROM card_claims WHERE device_id = ?) + (SELECT COUNT(*) FROM item_grants WHERE device_id = ?) + (SELECT COUNT(*) FROM wishes WHERE device_id = ?) + (SELECT COUNT(*) FROM bottle_picks WHERE device_id = ? AND collected_at IS NOT NULL) AS n',
  )
    .bind(device, device, device, device)
    .first<{ n: number }>();
  if (!has?.n) throw new ReportError(400, '這台還沒有收集到卡、道具或收藏漂流瓶，沒有可以搬的');
  await countTry(env, ip, 'make', now);
  const code = makeCode();
  const expiresAt = now + TRANSFER_TTL_SEC;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM card_transfers WHERE device_id = ? AND used_at IS NULL').bind(device),
    env.DB.prepare('INSERT INTO card_transfers (code_hash, device_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await codeHash(env, code), device, now, expiresAt),
  ]);
  return { code, expiresAt };
}

/**
 * 把 from 的卡、道具、回報的累計、許願、漂流瓶收藏搬到 to（引繼碼、登入帳號共用）。兩邊都有同一張卡的，留比較早拿到的那張（第幾位比較前面）；
 * 道具、還沒選的獎勵兩邊的都留著（同一個原因兩邊都拿過的，from 那個的原因後面加 :moved:id；不管是哪個道具，之後選獎勵才不會撞到）。
 * 第 3 句（index 2）的 changes 是搬過去幾張卡
 */
export function moveOwned(env: Env, from: string, to: string): D1PreparedStatement[] {
  // 不要的那張不刪掉、改成不屬於任何裝置（merged:id）：還是算在「第幾位」裡，其他人的第幾位不會變
  return [
    // to 已經有、但 from 的比較早拿到：to 的那張不要
    env.DB.prepare("UPDATE card_claims SET device_id = 'merged:' || id WHERE device_id = ? AND EXISTS (SELECT 1 FROM card_claims o WHERE o.device_id = ? AND o.card = card_claims.card AND o.id < card_claims.id)").bind(to, from),
    // to 已經有（比較早拿到）的：from 的那張不要
    env.DB.prepare("UPDATE card_claims SET device_id = 'merged:' || id WHERE device_id = ? AND card IN (SELECT card FROM card_claims WHERE device_id = ?)").bind(from, to),
    env.DB.prepare('UPDATE card_claims SET device_id = ? WHERE device_id = ?').bind(to, from),
    env.DB.prepare("UPDATE item_grants SET reason = reason || ':moved:' || id WHERE device_id = ? AND EXISTS (SELECT 1 FROM item_grants o WHERE o.device_id = ? AND o.reason = item_grants.reason)").bind(from, to),
    env.DB.prepare('UPDATE item_grants SET device_id = ? WHERE device_id = ?').bind(to, from),
    env.DB.prepare('UPDATE report_credits SET device_id = ? WHERE device_id = ?').bind(to, from),
    // 許願（v1.569）：願望、調整一起搬（暫扣的順幣在 item_grants 跟著搬了）
    env.DB.prepare('UPDATE wishes SET device_id = ? WHERE device_id = ?').bind(to, from),
    // 漂流瓶收藏（v1.634 使用者說換裝置也搬收藏的漂流瓶）：同一個瓶子兩邊都有紀錄的留 to 的，from 剩下的清掉。自己丟的瓶子不搬（登入帳號另外搬，account.ts）
    env.DB.prepare('UPDATE OR IGNORE bottle_picks SET device_id = ? WHERE device_id = ?').bind(to, from),
    env.DB.prepare('DELETE FROM bottle_picks WHERE device_id = ?').bind(from),
    // 請建造小幫手蓋的作品（還沒公開的只有自己看得到）、正在蓋的那一次（暫扣的順幣在 item_grants 跟著搬了）
    env.DB.prepare('UPDATE woof_builds SET device_id = ? WHERE device_id = ?').bind(to, from),
    env.DB.prepare('UPDATE woof_jobs SET device_id = ? WHERE device_id = ?').bind(to, from),
    // 台派雷達還在等審核的補充貼文：通過時順幣給搬過去的這一台（2026-12-17）
    env.DB.prepare('UPDATE taipai_supports SET device = ? WHERE device = ?').bind(to, from),
    // 景點雷達自己排的規劃（2026-12-23）：換裝置、登入帳號一起搬，還是只有自己能改
    env.DB.prepare('UPDATE sight_plans SET device_id = ? WHERE device_id = ?').bind(to, from),
    env.DB.prepare('UPDATE plan_photos SET device_id = ? WHERE device_id = ?').bind(to, from),
    // 滅鼠行動的成績（2026-12-28）
    env.DB.prepare('UPDATE rat_runs SET device_id = ? WHERE device_id = ?').bind(to, from),
    // 帶小法出門幾次（2026-12-29）
    env.DB.prepare('UPDATE dog_walks SET device_id = ? WHERE device_id = ?').bind(to, from),
  ];
}

/**
 * 新裝置：輸入引繼碼，舊裝置的卡、道具、回報的累計、許願、漂流瓶收藏搬過來（舊裝置就沒有了）。兩台都有同一張卡的，留比較早拿到的那張（第幾位比較前面）；
 * 道具、還沒選的獎勵兩台的都留著（同一個原因兩台都拿過的，舊裝置那個的原因後面加 :moved:id；不管是哪個道具，之後選獎勵才不會撞到）
 */
export async function redeemTransfer(env: Env, device: string | null, ip: string, body: unknown, now: number): Promise<{ cards: CardClaim[]; items: ItemCount[]; picks: number; moved: number; letters: number }> {
  if (!device) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  await countTry(env, ip, 'redeem', now);
  const code = cleanCode((body as { code?: unknown } | null)?.code);
  if (!code) throw new ReportError(400, '引繼碼是 8 個英文字母和數字，例如 KX7P-4M2Q');
  const hash = await codeHash(env, code);
  const row = await env.DB.prepare('SELECT device_id FROM card_transfers WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?').bind(hash, now).first<{ device_id: string }>();
  if (!row) throw new ReportError(400, '引繼碼不對、已經用過或過期了，請在舊裝置重新產生');
  if (row.device_id === device) throw new ReportError(400, '這是這台自己產生的引繼碼，請在新裝置輸入');
  // 先標成用過（兩台同時輸入同一組，只有一台搬得到）
  const used = await env.DB.prepare('UPDATE card_transfers SET used_at = ? WHERE code_hash = ? AND used_at IS NULL').bind(now, hash).run();
  if (!used.meta.changes) throw new ReportError(400, '引繼碼已經用過了，請在舊裝置重新產生');
  const old = row.device_id;
  const r = await env.DB.batch(moveOwned(env, old, device));
  const mine = await myCards(env, device);
  const letters = await env.DB.prepare('SELECT COUNT(*) AS n FROM bottle_picks WHERE device_id = ? AND collected_at IS NOT NULL').bind(device).first<{ n: number }>();
  return { cards: mine.cards, items: mine.items, picks: mine.picks, moved: r[2].meta.changes ?? 0, letters: letters?.n ?? 0 };
}
