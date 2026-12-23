/**
 * 漂流瓶：在自己附近的牛皮紙上寫一段話（字數比照 X：中文 140 字、英文 280 字），捲起來裝進瓶子丟出去，別人走到 1 km 內才看得到內容、收藏得到。
 * v1.593 改版（使用者的想法：只在丟的地方附近漂、24 小時後漂到汪星的海上、每天最多三個、獨一無二的編號、做好直接開放）：
 *
 * - 不用登入：前端第一次用時產生隨機的裝置代碼，放在 x-device 標頭；伺服器只存加鹽雜湊。
 * - 隱私：丟的位置先打散到約 100 m 內再存，不存真正的位置（不會因為在家丟瓶子就洩漏住址）。
 * - 內容：先用規則擋掉連結、電話、帳號，再交給 AI 擋攻擊性內容、仇恨、個資（不要求一定正向；v1.631 起商家廣告也可以）；AI 失敗就不收。
 * - 一個瓶子只能被一個人收藏（v1.601 使用者說「撿起來」改成「收藏」、瓶子不用消失）：收藏後瓶子照樣留在雷達上（大家看得到已經被收藏了，
 *   使用者又說「被收藏，其他人還是看得到內容」：走到 1 km 內就能打開看（readBottle，收藏前後都一樣），收藏只是收進自己的「漂流瓶收藏」）；
 *   看得到內容的人都可以檢舉，檢舉就藏起來等管理者確認。
 * - 漂流：丟下的 24 小時內，每 2 小時在丟的地方附近（200 m 內）晃一下；沒人撿就漂到汪星的海上（world = 'woof'，
 *   lat、lng 換成汪星的經緯度，woofsea.ts），跟丟的地方同一個方向的海邊；在汪星的海上留 30 天，沒人撿就沉下去。
 * - 被收藏的（v1.645 使用者說的）：不會漂到汪星。收藏後在原地留 24 小時（雷達上標成已收藏），之後就只在收藏的人的漂流瓶收藏裡，雷達上看不到。
 *   汪星上的「你的位置」是雷達正中間（搭火箭過去，拖曳就是走路），一樣要 1 km 內才收藏得到。
 * - 編號：瓶子的流水號就是編號（前端寫成 No.000123）；瓶子證明（bottleProof）＝編號、丟的時間、內容的 SHA-256，伺服器簽章，之後可以驗證。
 * - 每天最多丟 3 個（以前回收撿到的瓶子多一個，拿掉了）。
 * - 照片（v1.594）：可以附一張。瀏覽器先縮小、重新存成 JPEG，伺服器再拿掉 JPEG 裡的 EXIF（GPS 等）、交給 AI 看圖審核，
 *   存在 R2（BOTTLE_PHOTOS），只有丟的人和撿到的人拿得到；瓶子刪掉時一起刪。
 * - BOTTLES_ENABLED = "false" 可以整個關掉。
 */
import type { Env } from './env';
import { isClaude, responseContent } from './extract';
import { hashSalt, ReportError } from './reports';
import { TAIPEI_CENTER, WOOF_KM, WOOF_SEA } from './woofsea';

/** 字數比照 X（Twitter）：上限 280，拉丁字母、數字、一般標點算 1，其他（中文、全形、表情）算 2 */
export const BOTTLE_MAX_WEIGHT = 280;

const lightChar = (cp: number): boolean =>
  cp <= 0x10ff || (cp >= 0x2000 && cp <= 0x200d) || (cp >= 0x2010 && cp <= 0x201f) || (cp >= 0x2032 && cp <= 0x2037);

/** X 的字數算法（跟 web/src/xcount.ts 同一套）：一整個表情組合算一個字 */
export function xLength(text: string): number {
  const segs = Array.from(new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' }).segment(text.normalize('NFC')), (s) => s.segment);
  let n = 0;
  for (const g of segs) {
    const cps = Array.from(g);
    n += cps.length === 1 && lightChar(cps[0].codePointAt(0) ?? 0) ? 1 : 2;
  }
  return n;
}
/** 在丟的地方附近漂多久，之後漂到汪星的海上 */
export const SEA_AFTER_SEC = 86400;
/** 收藏頁「我丟的瓶子」列多久內丟的（v1.661）；收回不限時間（v1.669） */
const MY_DROPPED_SEC = 86400;
/** 每小時最多打開來看、看照片幾次（只算別人的瓶子；同一台裝置、同一個網路） */
const READS_PER_DEVICE_HOUR = 60;
const READS_PER_IP_HOUR = 200;
/** 在汪星的海上留多久，沒人撿就沉下去 */
export const WOOF_STAY_SEC = 30 * 86400;
/** 瓶子整個的壽命：地球 1 天＋汪星 30 天 */
export const BOTTLE_TTL_SEC = SEA_AFTER_SEC + WOOF_STAY_SEC;
/** 收藏後在原地（雷達上，標成已收藏）留多久，之後只在收藏的人那裡 */
export const KEEP_TAKEN_SEC = 86400;
/** 雷達上看得到的瓶子：漂流中的、收藏不到 KEEP_TAKEN_SEC 的（綁一個參數：now - KEEP_TAKEN_SEC） */
const SHOWN = "(status = 'active' OR (status = 'picked' AND EXISTS (SELECT 1 FROM bottle_picks p WHERE p.bottle_id = bottles.id AND p.collected_at > ?)))";
/** 收藏的時間（SELECT 裡多拿這一欄，toOut 用） */
const TAKEN_AT = '(SELECT MIN(p.collected_at) FROM bottle_picks p WHERE p.bottle_id = bottles.id AND p.collected_at IS NOT NULL) AS taken_at';
/** 走到這個距離內才撿得起來 */
/** 只看得到這麼遠內的瓶子（v1.622 使用者說 5 km；v1.655 說定位後超過 1 km 的還看得到，改成 1 km，跟打開、收藏的距離一樣；地球上照你的位置，伺服器也只回這個範圍內的） */
export const SEE_RADIUS_KM = 1;
/** 走到這麼近才能打開來看、收藏、收回（v1.627 使用者說改成 1 km；v1.599 是 500 m，以前 60 m） */
export const PICK_RADIUS_M = 1000;
/** 每天最多丟幾個（過去 24 小時）；總量另外由同 IP 每天、全站每小時的上限擋 */
export const PER_DEVICE_PER_DAY = 3;
const PER_IP_PER_DAY = 20;
const GLOBAL_PER_HOUR = 120;
const LIST_LIMIT = 200;
/** 汪星海上的瓶子一次全部給 */
const WOOF_LIST_LIMIT = 500;
/** 一個裝置最多收藏幾封信 */
const MAX_LETTERS = 500;

/**
 * 在丟的地方附近漂：多久晃一次、一次最多晃多遠、離丟的地方最多多遠。
 * v1.668 使用者說改在 1 km 裡面漂、不要分 100 m、200 m：一丟出去就落在丟的地方 DRIFT_RANGE_M 內的隨機位置（不會在丟的人站的地方），
 * 之後也在這 1 km 內漂（以前是打散 100 m、再在 200 m 內漂）
 */
export const DRIFT_EVERY_SEC = 2 * 3600;
const DRIFT_STEP_M = 60;
const DRIFT_RANGE_M = 1000;
/** 漂到汪星的海上：在海邊那一點附近散開多遠（woofsea.ts 的點周圍 350 m 都是海） */
const SEA_SCATTER_M = 250;

/** active 漂流中、picked 被撿走了、hidden 被檢舉藏起來、deleted 丟的人收回或沉下去、removed 管理者移除 */
export type BottleStatus = 'active' | 'picked' | 'hidden' | 'deleted' | 'removed';
/** earth 在地球（丟的地方附近）、woof 漂到汪星的海上（lat、lng 是汪星的經緯度） */
export type BottleWorld = 'earth' | 'woof';

interface BottleRow {
  id: number;
  device_id: string;
  text: string;
  lat: number;
  lng: number;
  status: BottleStatus;
  picks: number;
  reports: number;
  ip_hash: string | null;
  created_at: number;
  expires_at: number;
  origin_lat: number | null;
  origin_lng: number | null;
  drifted_at: number | null;
  world: BottleWorld;
  sea_at: number | null;
  photo_key: string | null;
  /** 署名：丟的時候帳號的暱稱（v1.766，之後改暱稱不會變；沒署名是 null） */
  signed: string | null;
}

/** 雷達上的瓶子：沒撿起來前看不到內容 */
export interface BottleOut {
  /** 也是瓶子的編號（No.000123） */
  id: number;
  world: BottleWorld;
  lat: number;
  lng: number;
  createdAt: number;
  expiresAt: number;
  /** 自己丟的 */
  mine: boolean;
  /** 自己撿過了 */
  picked: boolean;
  /** 被撿起來的次數 */
  picks: number;
  /** 已經被收藏了（誰收藏的都算；收藏後瓶子在原地留 24 小時） */
  taken: boolean;
  /** 什麼時候被收藏的（還沒被收藏是 null） */
  takenAt: number | null;
}

// ---- 照片 ----
/** 照片最大幾個位元組（瀏覽器縮到長邊 1280、JPEG 品質 0.8 約 150–400 KB） */
export const PHOTO_MAX_BYTES = 700_000;
const PHOTO_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const photosEnabled = (env: Env): boolean => !!env.BOTTLE_PHOTOS;

/** 送上來的照片：data:image/jpeg;base64,…；沒放是 null，格式不對、太大丟錯誤 */
export function parsePhoto(v: unknown): { bytes: Uint8Array; dataUrl: string } | null {
  if (v === undefined || v === null || v === '') return null;
  const m = typeof v === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(v) : null;
  if (!m) throw new ReportError(400, '照片格式不對，請重新選一張');
  const bin = atob(m[1]);
  if (bin.length > PHOTO_MAX_BYTES) throw new ReportError(413, '照片太大了，請換一張');
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new ReportError(400, '照片格式不對，請重新選一張');
  return { bytes, dataUrl: v as string };
}

/**
 * 拿掉 JPEG 裡的中繼資料：APP1～APP15（EXIF 的 GPS、相機、拍攝時間，XMP…）和註解（COM），影像本身不動。
 * 瀏覽器重新存檔時就沒有了，這裡再擋一次（不是從網頁送來的也一樣）。看不懂的格式丟錯誤
 */
export function stripJpegMeta(b: Uint8Array): Uint8Array {
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new ReportError(400, '照片格式不對，請重新選一張');
    const marker = b[i + 1];
    // 填充用的 0xFF
    if (marker === 0xff) {
      i++;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) throw new ReportError(400, '照片格式不對，請重新選一張');
    // 開始掃描（SOS）：後面都是影像資料，整段照抄
    if (marker === 0xda) {
      for (let k = i; k < b.length; k++) out.push(b[k]);
      return Uint8Array.from(out);
    }
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) for (let k = i; k < i + 2 + len; k++) out.push(b[k]);
    i += 2 + len;
  }
  throw new ReportError(400, '照片格式不對，請重新選一張');
}

// ---- 投票日前的民調禁止期（v1.747 使用者說照建議做）----
/** 2026 地方選舉的投票日（11/28 星期六 8:00～16:00，中選會 2026-08-20 公告） */
const VOTE_DAY = '2026-11-28';
/**
 * 選罷法第 53 條：投票日前 10 日起至投票時間截止前，任何人不得以任何方式發布、報導、散布、評論或引述有關候選人或選舉的民調（非正式民調也算）。
 * 從投票日前 10 天的 00:00（台北）到投票結束 16:00，漂流瓶的文字、照片都多審一類 poll；過了就跟平常一樣
 */
export const POLL_BAN = {
  from: Date.parse(`${VOTE_DAY}T00:00:00+08:00`) / 1000 - 10 * 86400,
  to: Date.parse(`${VOTE_DAY}T16:00:00+08:00`) / 1000,
};
export const inPollBan = (now: number): boolean => now >= POLL_BAN.from && now < POLL_BAN.to;
const POLL_LABEL = '投票日前 10 天起到投票結束，不能發布、引述選舉民調（選罷法第 53 條）';
/** 民調禁止期規則先擋：提到民調、支持度，又寫了百分比、幾趴、幾成（「別管民調」這種沒有數字的交給 AI 看） */
const POLL_WORD_RE = /民調|民意調查|支持度|支持率|聲量調查|網路投票/;
const POLL_NUMBER_RE = /\d+(?:\.\d+)?\s*(?:%|％|趴|成|個百分點)|[一二三四五六七八九十]+\s*(?:趴|成|個百分點)/;

/** 照片的審核說明；poll 是投票日前的民調禁止期（多擋民調的圖） */
function photoPrompt(poll: boolean): string {
  const cats = ['none', ...photoCategories(poll).filter((c) => c !== 'none')].map((c) => `"${c}"`).join(' 或 ');
  return `你是「洋流雷達」漂流瓶照片的審核員。漂流瓶是使用者留給路過陌生人的一段話，可以附一張照片（台北大洋流競選活動的網站上）。

大部分照片都應該允許，category 填 none：風景、街景、食物、寵物、自拍、合照、活動現場，
包括競選活動、造勢晚會、掃街、遊行、市集、演唱會、廟會的現場照片（舞台、人群、旗子、布條、看板、背板、候選人，候選人或政黨的海報、宣傳品都可以），
收到的賀卡、紀念品、明信片（看不清楚收件人姓名、地址的），
商店、商品、菜單、價目表、優惠傳單、廣告看板，
拍下城市裡的問題（破掉的人行道、壞掉的路燈、積水、違停）、陳情或抗議的標語，配上批評的文字也可以。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- sexual：色情、裸露、性暗示
- violence：暴力、血腥、自殘、令人不舒服的畫面
- privacy：證件、文件、信封或螢幕上看得清楚的姓名、地址、電話、帳號；看得清楚的車牌、門牌號碼；照片主要拍的是一個 QR code
- attack：醜化、惡搞、嘲諷人的圖（例如把人修成動物的梗圖），辱罵、抹黑任何人或團體（包括候選人、政黨），或沒有出處的指控的圖文${
    poll ? '\n- poll：有關候選人或選舉的民意調查：民調結果的圖表、截圖、新聞畫面（現在是投票日前 10 天起到投票結束，依法不能發布、引述）' : ''
  }

拿不準就填 none。

只輸出 JSON：{"category": ${cats}, "reason": "不是 none 時用一句話說明；none 時空字串"}`;
}

/** 照片擋下的類別給使用者看的說法（模型自己寫的原因只記在紀錄裡：v1.629 前造勢活動的照片被判成「廣告、商品推銷、價目表」） */
const PHOTO_LABEL: Record<string, string> = {
  sexual: '色情或裸露',
  violence: '暴力、血腥或令人不舒服的畫面',
  privacy: '看得清楚的個資（證件、姓名地址、車牌、門牌、QR code）',
  attack: '醜化、嘲諷或抹黑的圖文',
  poll: POLL_LABEL,
};
/** v1.631 起商家廣告不擋，拿掉 ad；投票日前的民調禁止期多一類 poll */
const photoCategories = (poll: boolean): string[] => ['none', 'sexual', 'violence', 'privacy', 'attack', ...(poll ? ['poll'] : [])];

/**
 * AI 看圖審核：類別只能從 PHOTO_CATEGORIES 選（schema 限定，模型不能自己編理由）；讀不出來再試一次，都不行就不收（寧可不收）。
 * 回傳是否通過、給使用者看的原因、模型寫的原因（記在紀錄裡）。prompt 是別的地方用的審核說明（規劃的照片 planPhotos.ts），類別一樣
 */
export async function moderatePhoto(env: Env, dataUrl: string, now = Math.floor(Date.now() / 1000), prompt?: string): Promise<{ allowed: boolean; category: string; reason: string; note: string }> {
  const ai = env.AI as unknown as { run(model: string, inputs: unknown): Promise<unknown> };
  const poll = !prompt && inPollBan(now);
  const categories = photoCategories(poll);
  const schema = {
    type: 'object',
    properties: { category: { type: 'string', enum: categories }, reason: { type: 'string' } },
    required: ['category', 'reason'],
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await ai.run(PHOTO_MODEL, {
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt ?? photoPrompt(poll) }, { type: 'image_url', image_url: { url: dataUrl } }] }],
        response_format: { type: 'json_schema', json_schema: schema },
        max_tokens: 200,
        temperature: 0,
      });
      const c = responseContent(res);
      const o = (typeof c === 'string' ? JSON.parse(c.replace(/^[^{]*/, '').replace(/[^}]*$/, '')) : c) as { category?: unknown; reason?: unknown; allowed?: unknown };
      const note = typeof o?.reason === 'string' ? o.reason.slice(0, 80) : '';
      const category = typeof o?.category === 'string' && categories.includes(o.category) ? o.category : typeof o?.allowed === 'boolean' ? (o.allowed ? 'none' : 'unknown') : null;
      if (category === null) continue;
      return { allowed: category === 'none', category, reason: category === 'none' ? '' : (PHOTO_LABEL[category] ?? '不適合放的照片'), note };
    } catch (e) {
      console.warn(`bottle photo moderation failed: ${String(e)}`);
    }
  }
  throw new ReportError(503, '照片暫時沒辦法審核，請稍後再丟，或先不放照片');
}

/** 看照片：看得到內容的人才拿得到（丟的人、收藏的人、走到附近的人：at 是位置）；被檢舉藏起來、被移除的不給 */
export async function bottlePhoto(env: Env, device: string | null, ip: string, id: number, at: { lat?: unknown; lng?: unknown; world?: unknown }, now: number): Promise<Response> {
  const dev = needDevice(device);
  const b = await env.DB.prepare("SELECT * FROM bottles WHERE id = ? AND status IN ('active', 'picked')").bind(id).first<BottleRow>();
  if (!b?.photo_key || !env.BOTTLE_PHOTOS) throw new ReportError(404, '這個瓶子沒有照片');
  if (b.device_id !== dev && !(await hasPicked(env, id, dev))) {
    assertNear(b, at, '看照片');
    await countRead(env, dev, ip, now);
  }
  const obj = await env.BOTTLE_PHOTOS.get(b.photo_key);
  if (!obj) throw new ReportError(404, '這個瓶子沒有照片');
  return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
}

export const bottlesEnabled = (env: Env): boolean => env.BOTTLES_ENABLED !== 'false';

function needDevice(id: string | null): string {
  if (!id) throw new ReportError(400, '缺少裝置代碼，請重新整理頁面');
  return id;
}

/** 球面上兩點的距離（公尺）；radiusM 預設地球，汪星用 WOOF_M */
export function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }, radiusM = 6371000): number {
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * radiusM * Math.asin(Math.min(1, Math.sqrt(s)));
}
/** 汪星的半徑（公尺） */
const WOOF_M = WOOF_KM * 1000;
/** 汪星每度緯度幾公尺 */
const WOOF_M_PER_DEG = (WOOF_M * Math.PI) / 180;

/** 往東 dx、往北 dy 公尺，四捨五入到 1e-5 度（地球約 1 m）；perDeg 是每度緯度幾公尺（汪星用 WOOF_M_PER_DEG） */
function offset(p: { lat: number; lng: number }, dx: number, dy: number, perDeg = 111320): { lat: number; lng: number } {
  const dLat = dy / perDeg;
  const dLng = dx / (perDeg * Math.cos((p.lat * Math.PI) / 180));
  return { lat: Math.round((p.lat + dLat) * 1e5) / 1e5, lng: Math.round((p.lng + dLng) * 1e5) / 1e5 };
}

/** 在地球上從丟下的地方漂了幾公尺（舊資料沒有起點、漂到汪星的是 0） */
const driftOf = (b: { lat: number; lng: number; origin_lat: number | null; origin_lng: number | null; world: BottleWorld }): number =>
  b.world !== 'earth' || b.origin_lat === null || b.origin_lng === null ? 0 : Math.round(distM({ lat: b.origin_lat, lng: b.origin_lng }, b));

/**
 * 在丟的地方附近晃一步：隨機往一個方向晃 DRIFT_STEP_M 內；晃出丟的地方 DRIFT_RANGE_M 外就改成往回漂一步。
 * 沒有起點（舊資料）就當作現在的位置是起點。
 */
export function driftStep(
  p: { lat: number; lng: number; origin_lat: number | null; origin_lng: number | null },
  rand: () => number = Math.random,
): { lat: number; lng: number } {
  const home = p.origin_lat === null || p.origin_lng === null ? p : { lat: p.origin_lat, lng: p.origin_lng };
  const r = DRIFT_STEP_M * Math.sqrt(rand());
  const a = 2 * Math.PI * rand();
  const to = offset(p, r * Math.sin(a), r * Math.cos(a));
  if (distM(home, to) <= DRIFT_RANGE_M) return to;
  // 往回：朝起點走一步（平面近似）
  const ux = (home.lng - p.lng) * 111320 * Math.cos((p.lat * Math.PI) / 180);
  const uy = (home.lat - p.lat) * 111320;
  const len = Math.hypot(ux, uy) || 1;
  const step = Math.min(DRIFT_STEP_M, len);
  return offset(p, (ux / len) * step, (uy / len) * step);
}

/** 從台北市的中心看，這個地方在哪個方向（度，0 是北、順時針） */
function bearingFromTaipei(p: { lat: number; lng: number }): number {
  const dx = (p.lng - TAIPEI_CENTER.lng) * Math.cos((TAIPEI_CENTER.lat * Math.PI) / 180);
  const dy = p.lat - TAIPEI_CENTER.lat;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/**
 * 漂到汪星的海上：汪星的陸地是台北市，瓶子漂到跟丟的地方同一個方向（從台北市的中心看）的海邊，
 * 在最接近的 3 個海邊點裡隨機挑一個，再散開 SEA_SCATTER_M 內。回傳汪星的經緯度
 */
export function seaPoint(from: { lat: number; lng: number } | null, rand: () => number = Math.random): { lat: number; lng: number } {
  let pick: readonly [number, number, number];
  if (from) {
    const b = bearingFromTaipei(from);
    const gap = (x: number): number => Math.abs((((x - b) % 360) + 540) % 360 - 180);
    const best = [...WOOF_SEA].sort((x, y) => gap(x[2]) - gap(y[2])).slice(0, 3);
    pick = best[Math.min(best.length - 1, Math.floor(rand() * best.length))];
  } else {
    pick = WOOF_SEA[Math.min(WOOF_SEA.length - 1, Math.floor(rand() * WOOF_SEA.length))];
  }
  const r = SEA_SCATTER_M * Math.sqrt(rand());
  const a = 2 * Math.PI * rand();
  return offset({ lat: pick[0], lng: pick[1] }, r * Math.sin(a), r * Math.cos(a), WOOF_M_PER_DEG);
}

/**
 * 排程每次跑：丟下滿 24 小時、還沒被收藏的漂到汪星的海上（被收藏的不漂過去，v1.645 使用者說的：收藏後在原地留 24 小時就收走）；
 * 其他還在地球上、還沒被收藏的，每 DRIFT_EVERY_SEC 在丟的地方附近晃一步。汪星上的瓶子不動。回傳漂了幾個
 */
export async function driftBottles(env: Env, now: number, rand: () => number = Math.random): Promise<{ moved: number; toSea: number }> {
  const { results } = await env.DB.prepare(
    "SELECT id, lat, lng, origin_lat, origin_lng, created_at FROM bottles WHERE world = 'earth' AND expires_at > ? AND status = 'active' AND (created_at <= ? OR COALESCE(drifted_at, created_at) < ?) LIMIT 300",
  )
    .bind(now, now - SEA_AFTER_SEC, now - DRIFT_EVERY_SEC)
    .all<{ id: number; lat: number; lng: number; origin_lat: number | null; origin_lng: number | null; created_at: number }>();
  // 丟的地方只留 24 小時（被收藏、藏起來的也一樣；還在漂的漂到汪星時清）
  const forget = env.DB.prepare('UPDATE bottles SET origin_lat = NULL, origin_lng = NULL WHERE created_at <= ? AND origin_lat IS NOT NULL AND status != ?').bind(now - SEA_AFTER_SEC, 'active');
  if (results.length === 0) {
    await forget.run();
    return { moved: 0, toSea: 0 };
  }
  let toSea = 0;
  const stmts = results.map((b) => {
    if (b.created_at <= now - SEA_AFTER_SEC) {
      toSea++;
      const p = seaPoint(b.origin_lat === null || b.origin_lng === null ? b : { lat: b.origin_lat, lng: b.origin_lng }, rand);
      // 被收藏、被檢舉藏起來、收回的不動；丟的地方用完就清掉
      return env.DB.prepare("UPDATE bottles SET world = 'woof', lat = ?, lng = ?, origin_lat = NULL, origin_lng = NULL, sea_at = ?, drifted_at = ? WHERE id = ? AND status = 'active' AND world = 'earth'").bind(
        p.lat,
        p.lng,
        now,
        now,
        b.id,
      );
    }
    const to = driftStep(b, rand);
    return env.DB.prepare("UPDATE bottles SET lat = ?, lng = ?, drifted_at = ? WHERE id = ? AND status = 'active' AND world = 'earth'").bind(to.lat, to.lng, now, b.id);
  });
  await env.DB.batch([...stmts, forget]);
  return { moved: results.length - toSea, toSea };
}

/**
 * 丟的人自己選的落點（v1.739 使用者說丟的時候可以自己選地圖上的點）：沒選（undefined、null）照舊落在隨機位置（scatter）；
 * 選了只收丟的地方 DRIFT_RANGE_M 內的點（超過、看不懂回傳 null）。之後一樣在丟的地方 1 km 內漂
 */
export function landingOf(at: { lat: number; lng: number }, land: unknown, rand: () => number = Math.random): { lat: number; lng: number } | null {
  if (land === undefined || land === null) return scatter(at, rand);
  const o = typeof land === 'object' ? (land as Record<string, unknown>) : {};
  const p = validPoint(o.lat, o.lng);
  return p && distM(at, p) <= DRIFT_RANGE_M ? p : null;
}

/** 丟出去落在哪裡：丟的地方 DRIFT_RANGE_M 內的隨機位置（均勻分布在圓內） */
export function scatter(p: { lat: number; lng: number }, rand: () => number = Math.random): { lat: number; lng: number } {
  const r = DRIFT_RANGE_M * Math.sqrt(rand());
  const t = 2 * Math.PI * rand();
  return offset(p, r * Math.sin(t), r * Math.cos(t));
}

/** 瓶子的內文：保留換行（v1.656 使用者說信的內容有換行要顯示出來），其他連續空白縮成一格、每行頭尾的空白去掉、空行最多連一行 */
export function cleanBottleText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 規則先擋：連結、電話、Email、LINE／IG 帳號、太長的數字、全是符號；民調禁止期寫了民調加百分比的 */
export function ruleCheck(text: string, now = Math.floor(Date.now() / 1000)): string | null {
  const t = text.trim();
  if (!t) return '寫點什麼再丟吧';
  if (xLength(t) > BOTTLE_MAX_WEIGHT) return '太長了：字數比照 X，中文最多 140 字、英文最多 280 字';
  if (/[\w.+-]+@[\w-]+\.\w+/.test(t)) return '不能放 Email';
  if (/https?:\/\/|www\.|\.(com|net|tw|org|io|cc|me)\b/i.test(t)) return '不能放連結';
  if (/(?:\d[\s-]?){7,}/.test(t)) return '不能放電話或一長串數字';
  if (/(line|ig|instagram|tg|telegram|wechat|微信)\s*(id)?\s*[:：@]/i.test(t) || /@[A-Za-z0-9_.]{3,}/.test(t)) return '不能放帳號';
  if (!/[\p{L}\p{N}]/u.test(t)) return '寫點文字再丟吧';
  if (inPollBan(now) && POLL_WORD_RE.test(t) && POLL_NUMBER_RE.test(t)) return `不能丟：${POLL_LABEL}`;
  return null;
}

/** 文字的審核說明；poll 是投票日前的民調禁止期（多一類 poll） */
function moderationPrompt(poll: boolean): string {
  const cats = moderationCategories(poll).map((c) => `"${c}"`).join(' 或 ');
  return `你是「洋流雷達」漂流瓶的內容審核員。漂流瓶是使用者在街頭留給路過陌生人的一句話（台北大洋流競選活動的網站上）。

大部分內容都應該允許，category 填 none：打氣、感謝、心情、抱怨、日常小事、在地觀察、對城市的期待，
對政策、市政、政府機關、候選人的政見或作為的具體批評和不滿（就事論事，語氣直接、很失望、很生氣都可以），
分享自己收到、看到、拍到的東西（賀卡、紀念品、明信片、風景、活動現場），
商家的廣告、店家推薦、優惠、新品、活動招攬（店名、店的地址都可以），
提到任何人名、地名、政府機關、政黨、候選人、節日或公開活動，只要沒有下面幾類的內容，都是 none。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- attack：辱罵任何人或團體（包括候選人、政黨、政府、媒體、網友），嘲諷或貶低人身（外貌、出身、家人、智力），
  沒有出處的指控或謠言（說某個人或團體做了違法、不道德的事）。批評政策、作為、說過的話本身不算
- hate：仇恨、歧視、威脅、暴力、色情
- privacy：個人的電話、帳號、住家地址，或某個具體個人的私事、行蹤${
    poll
      ? `
- poll：有關候選人或選舉的民意調查：民調數字、支持度、誰領先或落後幾趴、網路投票或非正式民調的結果，發布、引述、評論都算
  （現在是投票日前 10 天起到投票結束，依法不能發布、引述）。只說「出來投票」「別管民調」這種沒有提到民調內容的不算`
      : ''
  }

拿不準就填 none。

例子：
「2025來自總統府的賀卡!」→ none
「謝謝今天發飄帶的志工」→ none
「市政府把公園整理得好漂亮」→ none
「捷運票價又漲了，市府都沒說明，很失望」→ none
「這個候選人的社宅政見根本做不到，錢從哪來都沒講」→ none
「今天在捷運上看到有人讓座，好感動」→ none
「XX 咖啡第二杯半價，快來買」→ none
「某某某是騙子，大家小心」→ attack
「XX 長那樣也敢出來選」→ attack
「聽說 XX 收了建商的錢」→ attack
「我家住在 XX 路 XX 號」→ privacy${
    poll
      ? `
「最新民調 A 領先 B 五個百分點」→ poll
「網路投票 A 贏很多，穩了」→ poll
「記得 11/28 出來投票！」→ none`
      : ''
  }

只輸出 JSON：{"category": ${cats}, "reason": "不是 none 時用一句話說明；none 時空字串"}`;
}

/** 擋下的類別給使用者看的說法（模型自己寫的原因只記在紀錄裡，不拿來當理由：v1.625 前模型自己編出「提到政府機關」） */
export const MODERATION_LABEL: Record<string, string> = {
  attack: '辱罵、嘲諷人身或沒有出處的指控',
  hate: '仇恨、歧視、威脅、暴力或色情',
  privacy: '電話、帳號、住址或個人隱私',
  poll: POLL_LABEL,
};
/** v1.631 使用者說商家廣告也開放（有問題再調），拿掉 ad；投票日前的民調禁止期多一類 poll */
export const moderationCategories = (poll: boolean): string[] => ['none', 'attack', 'hate', 'privacy', ...(poll ? ['poll'] : [])];

export interface ModerationVerdict {
  allowed: boolean;
  /** none 或擋下的類別 */
  category: string;
  /** 給使用者看的原因（類別的說法） */
  reason: string;
  /** 每個模型說了什麼（紀錄、管理頁的試審核看） */
  trail: Array<{ model: string; category: string; reason: string }>;
}

/** 問一個模型：回傳類別和它寫的原因；讀不出來回 null（漂流瓶內容、帳號暱稱共用） */
async function askModerator(env: Env, model: string, system: string, user: string, categories: string[]): Promise<{ category: string; reason: string } | null> {
  const ai = env.AI as unknown as { run(model: string, inputs: unknown): Promise<unknown> };
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: `${user}${/qwen3/i.test(model) ? '\n/no_think' : ''}` },
  ];
  const schema = {
    type: 'object',
    properties: { category: { type: 'string', enum: categories }, reason: { type: 'string' } },
    required: ['category', 'reason'],
  };
  // 備用模型會先推理再回答，推理也算在 max_tokens 裡，給寬一點
  const res = await ai.run(model, { messages, response_format: { type: 'json_schema', json_schema: schema }, max_tokens: 1000, temperature: 0 });
  const c = responseContent(res);
  const o = (typeof c === 'string' ? JSON.parse(c.replace(/^[^{]*/, '').replace(/[^}]*$/, '')) : c) as { category?: unknown; reason?: unknown; allowed?: unknown };
  const reason = typeof o?.reason === 'string' ? o.reason.slice(0, 80) : '';
  if (typeof o?.category === 'string' && categories.includes(o.category)) return { category: o.category, reason };
  // 舊格式（allowed）也接受；擋下但沒說哪一類的，當成拿不準
  if (typeof o?.allowed === 'boolean') return { category: o.allowed ? 'none' : 'unknown', reason };
  return null;
}

/**
 * AI 判斷有沒有攻擊性、仇恨、個資（類別只能從這三類選，模型不能自己編理由；v1.631 起廣告不擋；
 * v1.747 起對政策、作為的具體批評不擋，只擋辱罵、嘲諷人身、沒有出處的指控；投票日前的民調禁止期多一類 poll）。
 * 主要模型說要擋時，再問備用模型一次，它說沒問題就放行（小模型常誤擋，v1.625：賀卡被判成廣告、又被判成「提到政府機關」）；
 * 兩個都失敗就當成不通過（寧可不收）
 */
export async function moderate(env: Env, text: string, now = Math.floor(Date.now() / 1000)): Promise<ModerationVerdict> {
  const poll = inPollBan(now);
  const v = await classify(env, moderationPrompt(poll), `漂流瓶內容：「${text}」`, moderationCategories(poll));
  if (!v) throw new ReportError(503, '暫時沒辦法審核內容，請稍後再丟');
  return { ...v, reason: v.allowed ? '' : (MODERATION_LABEL[v.category] ?? '內容不適合丟出去') };
}

/** 判讀的主要模型換成 Claude 以後，審核的第二個 Workers AI 模型 */
const MODERATION_BACKUP = '@cf/openai/gpt-oss-20b';

/**
 * 主要模型說 none 就放行；說要擋時再問備用模型，它說 none 就放行。每個問到的模型都說要擋：用最後一個（備用模型）的類別。
 * 一個都問不到回 null（呼叫的地方當成暫時不能審核）
 */
export async function classify(env: Env, system: string, user: string, categories: string[]): Promise<Omit<ModerationVerdict, 'reason'> | null> {
  // 審核（漂流瓶、暱稱）只用 Workers AI（v1.810 判讀改用 Claude 後，瓶子內容不送出去）：主要、備用照舊是 gpt-oss-120b、gpt-oss-20b
  const models = [env.AI_MODEL, env.AI_MODEL_FALLBACK, MODERATION_BACKUP].filter((m, i, a): m is string => !!m && !isClaude(m) && a.indexOf(m) === i).slice(0, 2);
  const trail: ModerationVerdict['trail'] = [];
  for (const model of models) {
    try {
      const v = await askModerator(env, model, system, user, categories);
      if (!v) continue;
      trail.push({ model, ...v });
      if (v.category === 'none') return { allowed: true, category: 'none', trail };
      // 要擋：還有下一個模型就再問一次
    } catch (e) {
      console.warn(`moderation with ${model} failed: ${String(e)}`);
    }
  }
  if (trail.length === 0) return null;
  return { allowed: false, category: trail[trail.length - 1].category, trail };
}

// ---- 帳號的暱稱（v1.766 起公開：漂流瓶的署名；設定時審核，account.ts） ----

/** 暱稱先用規則擋：聯絡方式（Email、連結、電話、帳號），還有像網站的人的字（管理員、官方、活動雷達…） */
export function nicknameRule(n: string): string | null {
  if (/[\w.+-]+@[\w-]+\.\w+/.test(n)) return '暱稱不能放 Email';
  if (/https?:\/\/|www\.|\.(com|net|tw|org|io|cc|me)\b/i.test(n)) return '暱稱不能放連結';
  if (/(?:\d[\s-]?){7,}/.test(n)) return '暱稱不能放電話或一長串數字';
  if (/(line|ig|instagram|tg|telegram|wechat|微信)\s*(id)?\s*[:：@]/i.test(n) || /@[A-Za-z0-9_.]{3,}/.test(n)) return '暱稱不能放帳號';
  const flat = n.toLowerCase().replace(/[\s·・.,_\-－—~～!！?？()（）「」『』【】[\]]/g, '');
  if (/管理員|管理者|站長|客服|官方|版主|活動雷達|洋流雷達|admin|moderator|official/.test(flat)) return '暱稱不能用「管理員」「官方」「活動雷達」這類字，免得被當成網站的人';
  return null;
}

/** 暱稱的審核說明 */
function nicknamePrompt(): string {
  return `你是「洋流雷達」的暱稱審核員。使用者幫自己的帳號取暱稱，暱稱會公開顯示在他丟的漂流瓶上當署名（台北大洋流競選活動的網站上）。

大部分暱稱都應該允許，category 填 none：一般的名字、綽號、英文名、可愛的詞、寵物的名字、emoji、地名、興趣、有趣的詞、對城市或候選人的支持。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- attack：髒話、辱罵、嘲諷或貶低任何人或團體
- hate：仇恨、歧視、威脅、暴力、色情或性暗示
- impersonate：冒充真實的公眾人物（政治人物、候選人、名人）、政黨、政府機關、媒體、公司品牌，或冒充這個網站的管理者、官方。
  只是普通的人名（看不出是哪個公眾人物）不算

拿不準就填 none。

例子：
「小法的朋友」→ none
「阿明🐶」→ none
「大安區跑步的人」→ none
「Kevin」→ none
「王小明」→ none
「支持社宅的台北人」→ none
「沈伯洋」→ impersonate
「蔣萬安」→ impersonate
「台北市政府」→ impersonate
「網站小幫手」→ impersonate
「幹你娘」→ attack
「XX黨都是垃圾」→ attack

只輸出 JSON：{"category": "none" 或 "attack" 或 "hate" 或 "impersonate", "reason": "不是 none 時用一句話說明；none 時空字串"}`;
}

/** 暱稱擋下的類別給使用者看的說法 */
export const NICKNAME_LABEL: Record<string, string> = {
  attack: '髒話、辱罵或嘲諷別人',
  hate: '仇恨、歧視、威脅、暴力或色情',
  impersonate: '像在冒充真實的公眾人物、政黨、機關或網站的人',
};

/** AI 審核暱稱（主要模型說要擋時問備用模型，跟漂流瓶一樣）；兩個都問不到丟 503 */
export async function moderateNickname(env: Env, nickname: string): Promise<ModerationVerdict> {
  const v = await classify(env, nicknamePrompt(), `暱稱：「${nickname}」`, ['none', ...Object.keys(NICKNAME_LABEL)]);
  if (!v) throw new ReportError(503, '暫時沒辦法審核暱稱，請稍後再試');
  return { ...v, reason: v.allowed ? '' : (NICKNAME_LABEL[v.category] ?? '不適合當暱稱') };
}

/** 丟瓶子要署名：帳號的暱稱（不是帳號、沒有暱稱是 null）；還沒審核過的（v1.766 前設的）現在審核，沒通過就不讓丟 */
async function signatureOf(env: Env, dev: string): Promise<string | null> {
  const a = await env.DB.prepare('SELECT nickname, nickname_checked FROM accounts WHERE id = ?').bind(dev).first<{ nickname: string | null; nickname_checked: number }>();
  if (!a?.nickname) return null;
  if (!a.nickname_checked) {
    const bad = nicknameRule(a.nickname);
    const v = bad ? null : await moderateNickname(env, a.nickname);
    if (bad || !v?.allowed) throw new ReportError(422, `暱稱「${a.nickname}」不能署名（${bad ?? v?.reason}），請到選單的「帳號」改暱稱，或這次不署名`);
    await env.DB.prepare('UPDATE accounts SET nickname_checked = 1 WHERE id = ? AND nickname = ?').bind(dev, a.nickname).run();
  }
  return a.nickname;
}

async function countSince(env: Env, sql: string, binds: unknown[]): Promise<number> {
  return (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? 0;
}

export interface BottleQuota {
  /** 過去 24 小時丟了幾個 */
  used: number;
  /** 每天最多丟幾個 */
  limit: number;
  /** 還能丟幾個 */
  left: number;
  /** 丟完了的話，什麼時候可以再丟一個（過去 24 小時最早丟的那個滿 24 小時）；還能丟是 null */
  nextAt: number | null;
}

/** 台灣時間今天 00:00（unix 秒） */
export const taipeiMidnight = (now: number): number => Math.floor((now + 8 * 3600) / 86400) * 86400 - 8 * 3600;

/**
 * 今天的額度：台灣時間每天 00:00 恢復成 3 個（v1.621 使用者說的；以前是過去 24 小時）；收回的也算（v1.605）。
 * 丟完了 nextAt 是明天 00:00
 */
export async function bottleQuota(env: Env, dev: string, now: number): Promise<BottleQuota> {
  const today = taipeiMidnight(now);
  const used = await countSince(env, 'SELECT COUNT(*) AS n FROM bottles WHERE device_id = ? AND created_at >= ?', [dev, today]);
  const left = Math.max(0, PER_DEVICE_PER_DAY - used);
  return { used, limit: PER_DEVICE_PER_DAY, left, nextAt: left === 0 ? today + 86400 : null };
}

/** 瓶子證明：編號、丟的時間、內容的 SHA-256，加上伺服器的簽章（HMAC-SHA256，金鑰從加鹽的值來）；sig 只留前 32 個字 */
export interface BottleProof {
  no: number;
  createdAt: number;
  sha256: string;
  sig: string;
}

const hex = (buf: ArrayBuffer): string => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256Hex = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

async function proofSig(env: Env, no: number, createdAt: number, sha: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`bottle-proof|${await hashSalt(env)}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`bottle|${no}|${createdAt}|${sha}`))).slice(0, 32);
}

export async function bottleProof(env: Env, b: { id: number; created_at: number; text: string }): Promise<BottleProof> {
  const sha = await sha256Hex(b.text);
  return { no: b.id, createdAt: b.created_at, sha256: sha, sig: await proofSig(env, b.id, b.created_at, sha) };
}

/** 丟的人、撿到的人才拿得到瓶子證明（看得到內容的人） */
export async function proofFor(env: Env, device: string | null, id: number): Promise<BottleProof> {
  const dev = needDevice(device);
  const b = await env.DB.prepare("SELECT id, created_at, text, device_id FROM bottles WHERE id = ? AND status != 'deleted'").bind(id).first<{ id: number; created_at: number; text: string; device_id: string }>();
  if (!b) throw new ReportError(404, '找不到這個瓶子');
  if (b.device_id !== dev && !(await env.DB.prepare('SELECT 1 AS x FROM bottle_picks WHERE bottle_id = ? AND device_id = ?').bind(id, dev).first()))
    throw new ReportError(403, '丟的人和撿到的人才看得到瓶子證明');
  return bottleProof(env, b);
}

/** 驗證瓶子證明：簽章對得上就是這個網站發出的、內容沒被改過（瓶子刪掉了也驗得出來） */
export async function verifyProof(env: Env, body: { no?: unknown; createdAt?: unknown; sha256?: unknown; sig?: unknown }): Promise<{ valid: boolean }> {
  const { no, createdAt, sha256, sig } = body;
  if (typeof no !== 'number' || typeof createdAt !== 'number' || typeof sha256 !== 'string' || typeof sig !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return { valid: false };
  return { valid: (await proofSig(env, no, createdAt, sha256)) === sig.toLowerCase() };
}

const validPoint = (lat: unknown, lng: unknown): { lat: number; lng: number } | null =>
  typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;

// ---- 沒通過審核的紀錄（v1.623 使用者說記 7 天）----
/** 沒通過審核的紀錄留幾天 */
export const REJECT_KEEP_SEC = 7 * 86400;
/** 一個裝置每天最多記幾筆（有人一直亂丟也不會塞爆） */
const REJECT_LOG_PER_DAY = 30;
export type RejectStage = 'rule' | 'text' | 'photo' | 'ai_error';

/** 記一筆沒通過審核的（不記位置、不存照片）；記不起來不影響回給使用者的訊息 */
async function logReject(env: Env, dev: string, ip: string, stage: RejectStage, reason: string, text: string, hasPhoto: boolean, now: number): Promise<void> {
  try {
    if ((await countSince(env, 'SELECT COUNT(*) AS n FROM bottle_rejects WHERE device_id = ? AND created_at > ?', [dev, now - 86400])) >= REJECT_LOG_PER_DAY) return;
    await env.DB.prepare('INSERT INTO bottle_rejects (created_at, device_id, ip_hash, stage, reason, text, has_photo) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(now, dev, ip, stage, reason.slice(0, 200), text.slice(0, 600), hasPhoto ? 1 : 0)
      .run();
  } catch (e) {
    console.warn('bottle reject log failed', e);
  }
}

/**
 * 一直送沒通過的瓶子先擋下來（v1.623 使用者說要有保護機制）：同一個裝置一小時內沒通過 REJECT_HOUR_MAX 次就停到滿一小時，
 * 今天沒通過 REJECT_DAY_MAX 次就停到 00:00；同一個網路一小時內 REJECT_IP_HOUR_MAX 次也停。AI 沒回應的不算（不是送的人的問題）。
 * 在 AI 審核之前擋，不會再花審核的錢
 */
const REJECT_HOUR_MAX = 5;
const REJECT_DAY_MAX = 15;
const REJECT_IP_HOUR_MAX = 20;
async function assertNotSpamming(env: Env, dev: string, ip: string, now: number): Promise<void> {
  const wait = (first: number | null | undefined): string => {
    const mins = Math.max(1, Math.ceil(((first ?? now) + 3600 - now) / 60));
    return mins >= 60 ? '一小時' : `${mins} 分鐘`;
  };
  const hour = await env.DB.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS first FROM bottle_rejects WHERE device_id = ? AND created_at > ? AND stage != 'ai_error'")
    .bind(dev, now - 3600)
    .first<{ n: number; first: number | null }>();
  if ((hour?.n ?? 0) >= REJECT_HOUR_MAX) throw new ReportError(429, `沒通過審核的次數太多了，${wait(hour?.first)}後再試`);
  if ((await countSince(env, "SELECT COUNT(*) AS n FROM bottle_rejects WHERE device_id = ? AND created_at >= ? AND stage != 'ai_error'", [dev, taipeiMidnight(now)])) >= REJECT_DAY_MAX)
    throw new ReportError(429, '今天沒通過審核的次數太多了，00:00 之後再試');
  const ipHour = await env.DB.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS first FROM bottle_rejects WHERE ip_hash = ? AND created_at > ? AND stage != 'ai_error'")
    .bind(ip, now - 3600)
    .first<{ n: number; first: number | null }>();
  if ((ipHour?.n ?? 0) >= REJECT_IP_HOUR_MAX) throw new ReportError(429, `這個網路沒通過審核的次數太多了，${wait(ipHour?.first)}後再試`);
}

/** 管理頁：最近 7 天沒通過審核的（新的在前） */
export async function adminBottleRejects(env: Env, now: number): Promise<Array<{ id: number; createdAt: number; who: string; stage: RejectStage; reason: string | null; text: string; photo: boolean }>> {
  const { results } = await env.DB.prepare('SELECT * FROM bottle_rejects WHERE created_at > ? ORDER BY id DESC LIMIT 200')
    .bind(now - REJECT_KEEP_SEC)
    .all<{ id: number; created_at: number; device_id: string | null; stage: RejectStage; reason: string | null; text: string; has_photo: number }>();
  return results.map((r) => ({ id: r.id, createdAt: r.created_at, who: (r.device_id ?? '').slice(0, 6), stage: r.stage, reason: r.reason, text: r.text, photo: !!r.has_photo }));
}

/**
 * 管理頁：看完、處理完的紀錄刪掉（v1.630 使用者說的）。id 刪一筆；upTo 刪這個 id 以前的全部（之後才進來的不刪）。
 * 刪掉的也不算進「一直沒通過先擋」的次數。回傳刪了幾筆
 */
export async function deleteBottleRejects(env: Env, opts: { id?: number; upTo?: number }): Promise<number> {
  const r = opts.id
    ? await env.DB.prepare('DELETE FROM bottle_rejects WHERE id = ?').bind(opts.id).run()
    : opts.upTo
      ? await env.DB.prepare('DELETE FROM bottle_rejects WHERE id <= ?').bind(opts.upTo).run()
      : null;
  return r?.meta.changes ?? 0;
}

/** 排程：沒通過審核的紀錄留 7 天就刪 */
export async function purgeBottleRejects(env: Env, now: number): Promise<number> {
  const r = await env.DB.prepare('DELETE FROM bottle_rejects WHERE created_at < ?').bind(now - REJECT_KEEP_SEC).run();
  return r.meta.changes ?? 0;
}

/** 丟一個瓶子：在你現在的位置附近 */
export async function dropBottle(env: Env, device: string | null, ip: string, body: { text?: unknown; lat?: unknown; lng?: unknown; land?: unknown; photo?: unknown; sign?: unknown }, now: number): Promise<PickedBottle> {
  const dev = needDevice(device);
  const text = typeof body.text === 'string' ? cleanBottleText(body.text) : '';
  // 一直送沒通過的：先擋下來（在規則、AI 審核之前）
  await assertNotSpamming(env, dev, ip, now);
  const bad = ruleCheck(text, now);
  if (bad) {
    // 空白的不用記
    if (text) await logReject(env, dev, ip, 'rule', bad, text, !!body.photo, now);
    throw new ReportError(400, bad);
  }
  const at = validPoint(body.lat, body.lng);
  if (!at) throw new ReportError(400, '要先定位才能丟瓶子');
  // 落點：沒選是 1 km 內的隨機位置，自己選的要在你 1 km 內
  const p = landingOf(at, body.land);
  if (!p) throw new ReportError(400, '落點要選在你 1 km 內');
  const photo = parsePhoto(body.photo);
  if (photo && !env.BOTTLE_PHOTOS) throw new ReportError(503, '照片暫時不能放，先不放照片吧');

  const quota = await bottleQuota(env, dev, now);
  if (quota.left <= 0) throw new ReportError(429, `今天的 ${PER_DEVICE_PER_DAY} 個瓶子丟完了，00:00 會恢復成 ${PER_DEVICE_PER_DAY} 個`);
  if ((await countSince(env, 'SELECT COUNT(*) AS n FROM bottles WHERE ip_hash = ? AND created_at > ?', [ip, now - 86400])) >= PER_IP_PER_DAY)
    throw new ReportError(429, '這個網路今天丟太多瓶子了，明天再來');
  if ((await countSince(env, 'SELECT COUNT(*) AS n FROM bottles WHERE created_at > ?', [now - 3600])) >= GLOBAL_PER_HOUR)
    throw new ReportError(429, '現在丟瓶子的人太多，請稍後再試');

  // 署名（登入帳號、有暱稱、這次要署名的）：暱稱設定時審核過；沒審核過的（v1.766 前設的）現在審核
  const signed = body.sign === true ? await signatureOf(env, dev) : null;

  // AI 沒回應（審核不了）也記一筆
  const aiDown = async <T>(p: Promise<T>): Promise<T> =>
    p.catch(async (e: unknown) => {
      if (e instanceof ReportError) await logReject(env, dev, ip, 'ai_error', e.message, text, !!photo, now);
      throw e;
    });
  const verdict = await aiDown(moderate(env, text, now));
  if (!verdict.allowed) {
    const msg = `這句話不能丟：${verdict.reason}`;
    // 紀錄裡多寫每個模型說了什麼（管理頁看為什麼被擋）
    const detail = verdict.trail.map((t) => `${t.model.split('/').pop()}：${t.category}${t.reason ? `（${t.reason}）` : ''}`).join('；');
    await logReject(env, dev, ip, 'text', `${msg}｜${detail}`, text, !!photo, now);
    throw new ReportError(422, msg);
  }
  let key: string | null = null;
  if (photo && env.BOTTLE_PHOTOS) {
    const pv = await aiDown(moderatePhoto(env, photo.dataUrl, now));
    if (!pv.allowed) {
      const msg = `這張照片不能放：${pv.reason}`;
      await logReject(env, dev, ip, 'photo', `${msg}｜${pv.category}${pv.note ? `（${pv.note}）` : ''}`, text, true, now);
      throw new ReportError(422, msg);
    }
    key = `bottles/${now}-${crypto.randomUUID()}.jpg`;
    await env.BOTTLE_PHOTOS.put(key, stripJpegMeta(photo.bytes), { httpMetadata: { contentType: 'image/jpeg' } });
  }

  // 起點記丟的地方（只用來讓瓶子不漂出 1 km，不給任何人看；24 小時後 driftBottles 清掉），瓶子落在上面算好的落點 p
  const row = await env.DB.prepare(
    "INSERT INTO bottles (device_id, text, lat, lng, origin_lat, origin_lng, status, world, ip_hash, created_at, expires_at, photo_key, signed) VALUES (?, ?, ?, ?, ?, ?, 'active', 'earth', ?, ?, ?, ?, ?) RETURNING *",
  )
    .bind(dev, text, p.lat, p.lng, at.lat, at.lng, ip, now, now + BOTTLE_TTL_SEC, key, signed)
    .first<BottleRow>()
    .catch(async (e) => {
      if (key) await env.BOTTLE_PHOTOS?.delete(key);
      throw e;
    });
  if (!row) throw new ReportError(500, '存檔失敗，請稍後再試');
  return pickedOut(row, dev, false);
}

/** 撿起來（或自己的）瓶子：瓶子、內容、有沒有照片（照片另外拿：bottlePhoto）、署名 */
export interface PickedBottle {
  bottle: BottleOut;
  text: string;
  photo: boolean;
  signed: string | null;
}

const pickedOut = (b: BottleRow & { taken_at?: number | null }, dev: string | null, picked: boolean): PickedBottle => ({
  bottle: toOut(b, dev, picked),
  text: b.text,
  photo: !!b.photo_key,
  signed: b.signed ?? null,
});

/**
 * 給網頁的瓶子。丟的時間、沉下去的時間、被收藏的時間：丟的人（收藏時間是收藏的人）才給準確的，
 * 其他人只給到整點（v1.669 隱私評估：位置 1 km 內加上準確的時間，人少的地方可能推回是誰、什麼時候在哪）
 */
function toOut(r: BottleRow & { taken_at?: number | null }, dev: string | null, picked: boolean): BottleOut {
  const mine = r.device_id === dev;
  const floorH = (t: number): number => t - (t % 3600);
  const taken = r.taken_at ?? null;
  return {
    id: r.id,
    world: r.world,
    lat: r.lat,
    lng: r.lng,
    createdAt: mine ? r.created_at : floorH(r.created_at),
    expiresAt: mine ? r.expires_at : floorH(r.expires_at) + 3600,
    mine,
    picked,
    picks: r.picks,
    taken: r.status === 'picked',
    takenAt: taken === null || picked ? taken : floorH(taken),
  };
}

/**
 * 收藏走了（雷達上看不到，只在收藏的人那裡）：地球上的收藏滿 KEEP_TAKEN_SEC；
 * 汪星海上的一收藏就是（v1.664 使用者說汪星上按收藏直接從海上消失、進到收藏櫃）
 */
const keptAway = (r: BottleRow & { taken_at?: number | null }, now: number): boolean =>
  r.status === 'picked' && !!r.taken_at && (r.world === 'woof' || r.taken_at <= now - KEEP_TAKEN_SEC);

/** 附近漂流中的瓶子（沒有內容）；world = 'woof' 是汪星海上的全部（汪星很小，不分附近） */
export async function listBottles(env: Env, device: string | null, q: { lat?: number; lng?: number; radiusKm: number; world?: BottleWorld }, now: number): Promise<BottleOut[]> {
  const world = q.world ?? 'earth';
  // 汪星海上被收藏的馬上不見（keptAway），只列還在漂的
  const conds = [world === 'woof' ? "status = 'active'" : SHOWN, 'world = ?', 'expires_at > ?'];
  const binds: unknown[] = [...(world === 'woof' ? [] : [now - KEEP_TAKEN_SEC]), world, now];
  // 有位置就從近到遠排，瓶子很多時也一定拿得到最近的那幾個（雷達外圈的方向提示要用）
  let order = 'created_at DESC';
  if (world === 'earth' && q.lat !== undefined && q.lng !== undefined) {
    const k = Math.max(0.2, Math.cos((q.lat * Math.PI) / 180));
    const dLat = q.radiusKm / 111;
    const dLng = q.radiusKm / (111 * k);
    conds.push('lat BETWEEN ? AND ?', 'lng BETWEEN ? AND ?');
    binds.push(q.lat - dLat, q.lat + dLat, q.lng - dLng, q.lng + dLng);
    order = '(lat - ?) * (lat - ?) + (lng - ?) * (lng - ?) * ?';
    binds.push(q.lat, q.lat, q.lng, q.lng, k * k);
  }
  const { results } = await env.DB.prepare(`SELECT *, ${TAKEN_AT} FROM bottles WHERE ${conds.join(' AND ')} ORDER BY ${order} LIMIT ${world === 'woof' ? WOOF_LIST_LIMIT : LIST_LIMIT}`)
    .bind(...binds)
    .all<BottleRow & { taken_at: number | null }>();
  const picked = new Set<number>();
  if (device && results.length > 0) {
    const r = await env.DB.prepare(`SELECT bottle_id FROM bottle_picks WHERE device_id = ? AND bottle_id IN (${results.map(() => '?').join(',')})`)
      .bind(device, ...results.map((b) => b.id))
      .all<{ bottle_id: number }>();
    for (const x of r.results) picked.add(x.bottle_id);
  }
  // 範圍是方框查的：再照真的距離篩掉方框角落（只看得到半徑內的）
  const center = world === 'earth' && q.lat !== undefined && q.lng !== undefined ? { lat: q.lat, lng: q.lng } : null;
  return results.filter((b) => !center || distM(center, b) <= q.radiusKm * 1000).map((b) => toOut(b, device, picked.has(b.id)));
}

/**
 * 分享出去的連結打開時看的瓶子：還在漂（地球上、汪星的海上）、被收藏了（收藏後 24 小時內還在原地）、
 * 收藏走了（kept：只在收藏的人那裡；yours 是你收藏的）、不見了（沉下去、收回、被檢舉）。
 * 不給位置、時間（v1.669 隱私評估：編號是流水號，以前一路查下去就拿得到每個瓶子在哪、什麼時候丟的；位置要從附近的瓶子清單拿）
 */
export async function bottleInfo(env: Env, device: string | null, id: number, now: number): Promise<{ id: number; state: 'active' | 'picked' | 'kept' | 'gone'; world?: BottleWorld; yours?: boolean }> {
  const b = await env.DB.prepare(`SELECT *, ${TAKEN_AT} FROM bottles WHERE id = ?`).bind(id).first<BottleRow & { taken_at: number | null }>();
  if (!b) return { id, state: 'gone' };
  if (b.status !== 'active' && b.status !== 'picked') return { id, state: 'gone' };
  const picked = device ? !!(await env.DB.prepare('SELECT 1 AS x FROM bottle_picks WHERE bottle_id = ? AND device_id = ?').bind(id, device).first()) : false;
  if (keptAway(b, now)) return { id, state: 'kept', yours: picked };
  if (b.expires_at <= now) return { id, state: 'gone' };
  return { id, state: b.status === 'picked' ? 'picked' : 'active', world: b.world };
}

const hasPicked = async (env: Env, id: number, dev: string): Promise<boolean> =>
  !!(await env.DB.prepare('SELECT 1 AS x FROM bottle_picks WHERE bottle_id = ? AND device_id = ?').bind(id, dev).first());

/** 你（at：地球的 GPS，或你在汪星的位置）在不在瓶子 PICK_RADIUS_M 內；不在就丟錯誤，what 是要做什麼（「收藏」「看」） */
function assertNear(b: BottleRow, body: { lat?: unknown; lng?: unknown; world?: unknown }, what: string): void {
  const at = validPoint(body.lat, body.lng);
  const world: BottleWorld = body.world === 'woof' ? 'woof' : 'earth';
  if (!at) throw new ReportError(400, `要先定位才能${what}`);
  if (world !== b.world) throw new ReportError(403, b.world === 'woof' ? `這個瓶子漂到汪星的海上了，搭火箭到汪星才能${what}` : `這個瓶子在地球上，回地球才能${what}`);
  const d = distM(at, b, world === 'woof' ? WOOF_M : undefined);
  if (d > PICK_RADIUS_M) throw new ReportError(403, `還差 ${Math.round(d - PICK_RADIUS_M)} m，再走近一點才能${what}`);
}

/**
 * 看別人的瓶子算一次（v1.669 隱私評估：位置是網頁送的、可以偽造，不限次數就能用程式把全部瓶子讀走）：
 * 同一台裝置每小時 READS_PER_DEVICE_HOUR 次、同一個網路 READS_PER_IP_HOUR 次；只記次數，不記看了哪個瓶子
 */
async function countRead(env: Env, dev: string, ip: string, now: number): Promise<void> {
  const hour = Math.floor(now / 3600);
  const bump = (k: string) =>
    env.DB.prepare('INSERT INTO bottle_read_counts (k, n, until) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(k, (hour + 2) * 3600);
  const [d, i] = await env.DB.batch<{ n: number }>([bump(`d:${dev}:${hour}`), bump(`i:${ip}:${hour}`)]);
  if ((d.results[0]?.n ?? 0) > READS_PER_DEVICE_HOUR || (i.results[0]?.n ?? 0) > READS_PER_IP_HOUR) throw new ReportError(429, '這一個小時看了太多瓶子，休息一下再看');
}

/** 排程：過了的次數紀錄刪掉 */
export async function purgeBottleReads(env: Env, now: number): Promise<number> {
  const r = await env.DB.prepare('DELETE FROM bottle_read_counts WHERE until < ?').bind(now).run();
  return r.meta.changes ?? 0;
}

/**
 * 打開來看：丟的人、收藏的人隨時看得到；其他人要走到 PICK_RADIUS_M 內（收藏前後都一樣，收藏了別人照樣看得到內容）。
 * 不記錄誰看過（只記這一個小時看了幾次，countRead）
 */
export async function readBottle(env: Env, device: string | null, ip: string, id: number, body: { lat?: unknown; lng?: unknown; world?: unknown }, now: number): Promise<PickedBottle> {
  const dev = needDevice(device);
  const b = await env.DB.prepare(`SELECT *, ${TAKEN_AT} FROM bottles WHERE id = ? AND status IN ('active', 'picked')`).bind(id).first<BottleRow & { taken_at: number | null }>();
  if (!b) throw new ReportError(404, '這個瓶子已經沉下去了');
  const picked = b.device_id !== dev && (await hasPicked(env, id, dev));
  // 收藏走了的只有丟的人、收藏的人看得到（收藏的人收的信不會過期）
  if (keptAway(b, now) && b.device_id !== dev && !picked) throw new ReportError(410, '這個瓶子已經被收藏走了');
  if (b.expires_at <= now && !picked && !keptAway(b, now)) throw new ReportError(404, '這個瓶子已經沉下去了');
  if (b.device_id !== dev && !picked) {
    assertNear(b, body, '打開來看');
    await countRead(env, dev, ip, now);
  }
  return pickedOut(b, dev, picked);
}

/**
 * 收藏：要在 PICK_RADIUS_M 內。一個瓶子只能被一個人收藏，收藏後瓶子還在雷達上（大家看得到已經被收藏了），
 * 只有收藏的人（在漂流瓶收藏）和丟的人看得到內容。自己丟的可以看，但不能收藏。
 */
export async function pickBottle(env: Env, device: string | null, id: number, body: { lat?: unknown; lng?: unknown; world?: unknown }, now: number): Promise<PickedBottle> {
  const dev = needDevice(device);
  const b = await env.DB.prepare("SELECT * FROM bottles WHERE id = ? AND status IN ('active', 'picked')").bind(id).first<BottleRow>();
  if (!b) throw new ReportError(404, '這個瓶子已經沉下去了');
  if (b.device_id === dev) return pickedOut(b, dev, false);
  const mine = await env.DB.prepare('SELECT 1 AS x FROM bottle_picks WHERE bottle_id = ? AND device_id = ?').bind(id, dev).first();
  if (mine) return pickedOut(b, dev, true);
  if (b.status !== 'active' || b.expires_at <= now) throw new ReportError(410, '晚了一步，這個瓶子已經被收藏或沉下去了');
  assertNear(b, body, '收藏');
  const kept = await countSince(env, 'SELECT COUNT(*) AS n FROM bottle_picks WHERE device_id = ? AND collected_at > ?', [dev, 0]);
  if (kept >= MAX_LETTERS) throw new ReportError(429, `漂流瓶收藏滿 ${MAX_LETTERS} 個了，先移出一些再收藏`);
  // 兩個人同時收藏：只有先改到狀態的那個人算數。改狀態和記下是誰收藏的放在同一個交易（batch）裡，
  // 中間不會被讀到「已經被收藏、但不知道是誰」（v1.607：收藏的人當下看到「被別人收藏了」）
  const [upd] = await env.DB.batch([
    env.DB.prepare("UPDATE bottles SET status = 'picked', picks = 1 WHERE id = ? AND status = 'active'").bind(id),
    env.DB.prepare('INSERT OR IGNORE INTO bottle_picks (bottle_id, device_id, created_at, collected_at) SELECT ?, ?, ?, ? WHERE changes() > 0').bind(id, dev, now, now),
  ]);
  if ((upd.meta.changes ?? 0) === 0) throw new ReportError(410, '晚了一步，這個瓶子剛被別人收藏了');
  const won = await env.DB.prepare('SELECT * FROM bottles WHERE id = ?').bind(id).first<BottleRow>();
  if (!won) throw new ReportError(404, '這個瓶子已經沉下去了');
  return pickedOut(won, dev, true);
}

export interface MyBottles {
  quota: BottleQuota;
  dropped: Array<{ id: number; text: string; photo: boolean; signed: string | null; world: BottleWorld; createdAt: number; expiresAt: number; seaAt: number | null; picks: number; pickedAt: number | null; status: BottleStatus; driftM: number }>;
  /** 漂流瓶收藏：撿到就收進來；world 是在哪裡撿到的 */
  letters: Array<{ id: number; text: string; photo: boolean; signed: string | null; world: BottleWorld; createdAt: number; pickedAt: number }>;
}

/** 我丟的、我的漂流瓶收藏；我丟的只列 24 小時內丟的（v1.661 使用者說超過 24 小時不用顯示，跟收得回來的時間一樣） */
export async function myBottles(env: Env, device: string | null, now: number): Promise<MyBottles> {
  const dev = needDevice(device);
  const dropped = await env.DB.prepare(
    `SELECT b.*, (SELECT MIN(created_at) FROM bottle_picks p WHERE p.bottle_id = b.id) AS picked_at FROM bottles b
      WHERE b.device_id = ? AND b.status != 'deleted' AND b.created_at > ? ORDER BY b.id DESC LIMIT 30`,
  )
    .bind(dev, now - MY_DROPPED_SEC)
    .all<BottleRow & { picked_at: number | null }>();
  // 收藏的信；被檢舉藏起來、被管理者移除的不顯示
  const mine = await env.DB.prepare(
    `SELECT b.id, b.text, b.photo_key, b.signed, b.world, b.created_at, p.created_at AS picked_at
       FROM bottle_picks p JOIN bottles b ON b.id = p.bottle_id
      WHERE p.device_id = ? AND p.collected_at IS NOT NULL AND b.status IN ('active', 'picked')
      ORDER BY p.created_at DESC LIMIT ${MAX_LETTERS}`,
  )
    .bind(dev)
    .all<Pick<BottleRow, 'id' | 'text' | 'photo_key' | 'signed' | 'world' | 'created_at'> & { picked_at: number }>();
  return {
    quota: await bottleQuota(env, dev, now),
    dropped: dropped.results.map((b) => ({
      id: b.id,
      text: b.text,
      photo: !!b.photo_key,
      signed: b.signed ?? null,
      world: b.world,
      createdAt: b.created_at,
      expiresAt: b.expires_at,
      seaAt: b.sea_at,
      picks: b.picks,
      pickedAt: b.picked_at,
      status: b.expires_at <= now && b.status === 'active' ? ('deleted' as const) : b.status,
      driftM: driftOf(b),
    })),
    // 收藏的人不給漂了多遠（從丟的地方算，會透露丟的人在哪附近）
    letters: mine.results.map((p) => ({ id: p.id, text: p.text, photo: !!p.photo_key, signed: p.signed ?? null, world: p.world, createdAt: p.created_at, pickedAt: p.picked_at })),
  };
}

/** 移出收藏（之後就看不到這封信了） */
/**
 * 移出收藏：瓶子恢復成還沒有人收藏、別人又可以收藏（v1.609 使用者說的）。刪掉收藏紀錄、瓶子改回漂流中放在同一個交易裡；
 * 瓶子被檢舉藏起來、收回了就只刪收藏紀錄。移出後自己也可以再收藏
 */
export async function uncollectLetter(env: Env, device: string | null, id: number): Promise<{ collected: false }> {
  const dev = needDevice(device);
  const [del] = await env.DB.batch([
    env.DB.prepare('DELETE FROM bottle_picks WHERE bottle_id = ? AND device_id = ? AND collected_at IS NOT NULL').bind(id, dev),
    env.DB.prepare("UPDATE bottles SET status = 'active', picks = 0 WHERE id = ? AND status = 'picked' AND changes() > 0").bind(id),
  ]);
  if ((del.meta.changes ?? 0) === 0) throw new ReportError(404, '找不到你收藏的這封信');
  return { collected: false };
}

/**
 * 收回自己丟的瓶子（v1.619 使用者說的）：收藏了的也一樣；收回後雷達上不見、收藏的人的漂流瓶收藏裡也看不到了。
 * 隨時都收得回來、不用走過去（v1.669 隱私評估：丟的人要能刪掉自己的內容；以前要 24 小時內、走到瓶子 1 km 內）。
 * 收回就銷毀（v1.661 使用者說的）：內容、位置、照片（R2）、收藏和檢舉紀錄馬上刪掉，只留一筆空的（編號、丟的時間、裝置雜湊），
 * 今天的額度照算（收回的也算）、編號不會重複，跟著 30 天的清除刪掉
 */
export async function deleteBottle(env: Env, device: string | null, id: number): Promise<{ ok: true }> {
  const dev = needDevice(device);
  const b = await env.DB.prepare("SELECT * FROM bottles WHERE id = ? AND device_id = ? AND status IN ('active', 'hidden', 'picked')").bind(id, dev).first<BottleRow>();
  if (!b) throw new ReportError(404, '這個瓶子已經不見了，收不回來');
  const [r] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE bottles SET status = 'deleted', text = '', photo_key = NULL, lat = 0, lng = 0, origin_lat = NULL, origin_lng = NULL, picks = 0, reports = 0 WHERE id = ? AND device_id = ? AND status IN ('active', 'hidden', 'picked')",
    ).bind(id, dev),
    env.DB.prepare("DELETE FROM bottle_picks WHERE bottle_id = ? AND EXISTS (SELECT 1 FROM bottles WHERE id = ? AND status = 'deleted')").bind(id, id),
    env.DB.prepare("DELETE FROM bottle_reports WHERE bottle_id = ? AND EXISTS (SELECT 1 FROM bottles WHERE id = ? AND status = 'deleted')").bind(id, id),
  ]);
  if ((r.meta.changes ?? 0) === 0) throw new ReportError(404, '這個瓶子已經不見了，收不回來');
  if (b.photo_key && env.BOTTLE_PHOTOS) await env.BOTTLE_PHOTOS.delete(b.photo_key).catch(() => undefined);
  return { ok: true };
}

/** 檢舉：看得到內容的人（收藏的人、走到附近的人：body 帶位置）才能檢舉，檢舉後藏起來交給管理者確認 */
export async function reportBottle(env: Env, device: string | null, ip: string, id: number, body: { reason?: unknown; lat?: unknown; lng?: unknown; world?: unknown }, now: number): Promise<{ hidden: boolean }> {
  const dev = needDevice(device);
  const reason = body.reason;
  if (!(await hasPicked(env, id, dev))) {
    const b = await env.DB.prepare("SELECT * FROM bottles WHERE id = ? AND status IN ('active', 'picked')").bind(id).first<BottleRow>();
    if (!b) throw new ReportError(404, '這個瓶子已經不見了');
    if (b.device_id === dev) throw new ReportError(403, '自己丟的瓶子可以直接收回');
    assertNear(b, body, '檢舉');
  }
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO bottle_reports (bottle_id, device_id, ip_hash, reason, created_at) VALUES (?, ?, ?, ?, ?)').bind(
      id,
      dev,
      ip,
      typeof reason === 'string' ? reason.slice(0, 100) : null,
      now,
    ),
    env.DB.prepare("UPDATE bottles SET reports = reports + 1, status = CASE WHEN status IN ('active', 'picked') THEN 'hidden' ELSE status END WHERE id = ?").bind(id),
  ]);
  return { hidden: true };
}

// ---- 管理者 ----

/** 管理頁的瓶子列表：不給 IP 雜湊、裝置代碼和丟的地方（丟的地方不給任何人看，v1.668） */
export async function adminListBottles(env: Env, status: string | null): Promise<Array<Omit<BottleRow, 'ip_hash' | 'device_id' | 'origin_lat' | 'origin_lng'>>> {
  const r = status
    ? await env.DB.prepare('SELECT * FROM bottles WHERE status = ? ORDER BY id DESC LIMIT 200').bind(status).all<BottleRow>()
    : await env.DB.prepare('SELECT * FROM bottles ORDER BY id DESC LIMIT 200').all<BottleRow>();
  return r.results.map(({ ip_hash: _i, device_id: _d, origin_lat: _a, origin_lng: _b, ...rest }) => rest);
}

/** 移除，或恢復（被撿走的恢復成已撿走，還沒撿的恢復到雷達上） */
export async function adminSetBottle(env: Env, id: number, status: 'active' | 'removed'): Promise<{ ok: boolean }> {
  const r =
    status === 'removed'
      ? await env.DB.prepare("UPDATE bottles SET status = 'removed' WHERE id = ?").bind(id).run()
      : await env.DB.prepare("UPDATE bottles SET status = CASE WHEN EXISTS (SELECT 1 FROM bottle_picks WHERE bottle_id = ?) THEN 'picked' ELSE 'active' END WHERE id = ?")
          .bind(id, id)
          .run();
  return { ok: (r.meta.changes ?? 0) > 0 };
}

/**
 * 過期 30 天的瓶子整個刪掉（含撿起、檢舉紀錄）；有人收藏的信留著，只清掉 IP 雜湊和丟的人的裝置代碼。
 * 收藏的人移出收藏後，下一次就一起刪掉。
 */
export async function purgeBottles(env: Env, cutoff: number): Promise<number> {
  const old = 'SELECT id FROM bottles WHERE expires_at < ?';
  const kept = 'SELECT bottle_id FROM bottle_picks WHERE collected_at IS NOT NULL';
  // 要刪的瓶子的照片先刪（R2）
  if (env.BOTTLE_PHOTOS) {
    const { results } = await env.DB.prepare(`SELECT photo_key FROM bottles WHERE expires_at < ? AND photo_key IS NOT NULL AND id NOT IN (${kept}) LIMIT 1000`)
      .bind(cutoff)
      .all<{ photo_key: string }>();
    if (results.length) await env.BOTTLE_PHOTOS.delete(results.map((r) => r.photo_key));
  }
  const r = await env.DB.batch([
    env.DB.prepare(`DELETE FROM bottle_picks WHERE collected_at IS NULL AND bottle_id IN (${old})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM bottle_reports WHERE bottle_id IN (${old})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM bottles WHERE expires_at < ? AND id NOT IN (${kept})`).bind(cutoff),
    env.DB.prepare("UPDATE bottles SET ip_hash = NULL, device_id = '' WHERE expires_at < ? AND device_id != ''").bind(cutoff),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}
