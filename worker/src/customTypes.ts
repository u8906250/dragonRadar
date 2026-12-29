/**
 * 管理者新增的類型（2026-11-30 使用者說在類型錯誤回報那邊管理員可以新增類型；店家類型和活動類型都可以）：
 * 活動雷達的活動類型、台派雷達的店家類型、書店雷達的書店類型、美食品味手動新增的店家類型、寵物友善店家的類型（2026-12-03）。存在 settings 的 custom_types（JSON 陣列），
 * 每個請求、排程開始時讀（同一個 isolate 30 秒內不重讀；新增、刪除後馬上換）。
 * 圖示從固定的一組選（CUSTOM_ICONS，網頁 topic-icons.ts 畫），顏色新增時自動配（同一個雷達還沒用過的 CUSTOM_PALETTE）。
 * AI 判讀也會用（使用者選的）：判讀說明、schema 加上新類型，判讀規則的版本跟著變（reports.ts planVersion）
 */
import type { Env } from './env';

// dog：寵物友善店家的類型（2026-12-03 使用者說狗狗陪伴改成寵物友善，收寵物友善店家）
export type TypeScope = 'activity' | 'taipai' | 'books' | 'food' | 'sights' | 'dog' | 'party';
export const TYPE_SCOPES: readonly TypeScope[] = ['activity', 'taipai', 'books', 'food', 'sights', 'dog', 'party'];
export interface CustomType {
  /** 代碼（u_ 開頭，不跟內建的重複）：店家存在 extra.type、網頁的圖示和類型按鈕照這個分 */
  key: string;
  /** 名稱：活動的主題就寫這個（extra.topic） */
  label: string;
  scope: TypeScope;
  icon: string;
  color: string;
  created_at: number;
}

/** 可以選的圖示（網頁 topic-icons.ts 的 glyphSvg 畫） */
export const CUSTOM_ICONS = [
  'star', 'paw', 'leaf', 'flower', 'sun', 'moon', 'camera', 'house', 'ball', 'bell', 'tag', 'bike',
  // 2026-12-01 使用者說再新增幾個圖示，例如麵包（蛋糕 dessert、音符 music、愛心 social 用內建的圖）
  'bread', 'dessert', 'icecream', 'plant', 'shirt', 'sofa', 'briefcase', 'cap', 'stage', 'crystal', 'people', 'music', 'social',
  // 2026-12-04 使用者說店家新增餅乾類型：加一個餅乾的圖示
  'cookie',
  // 2026-12-05 使用者說新增豆花跟剉冰類型：一碗豆花（芋圓、湯匙）、一碗剉冰（跟餐廳細類冰品同一個圖）
  'douhua', 'shavedice',
  // 2026-12-11 使用者說政黨雷達的「食品安全」換圖：一碗飯＋小盾牌打勾
  'foodsafe',
  // 2026-12-14 使用者說公民雷達老鼠問題的圖示改成老鼠
  'rat',
  // 2026-12-29 使用者說公民雷達新增「統戰」類型：磁鐵吸著一顆星星
  'magnet',
] as const;
/** 新類型的顏色：跟內建類型的顏色分得開，上面畫白色小圖示所以不能太淡；同一個雷達照順序用還沒用過的 */
export const CUSTOM_PALETTE = ['#4f46e5', '#0f766e', '#c2410c', '#be185d', '#65a30d', '#0369a1', '#a16207', '#7e22ce', '#047857', '#9f1239', '#4d7c0f', '#1e40af'];
/** 名稱最多幾個字（活動的主題最多 6 個字，extract.ts cleanTopic） */
export const TYPE_LABEL_MAX = 6;

const KEY = 'custom_types';
const TTL_MS = 30_000;
let cache: CustomType[] = [];
let loadedAt = -Infinity;

const isType = (v: unknown): v is CustomType => {
  const t = v as CustomType;
  return !!t && typeof t.key === 'string' && typeof t.label === 'string' && TYPE_SCOPES.includes(t.scope) && typeof t.icon === 'string' && typeof t.color === 'string';
};

/** 讀新增的類型（30 秒內讀過就不重讀；讀不到當作沒有） */
export async function loadCustomTypes(env: Env, force = false): Promise<CustomType[]> {
  if (!force && Date.now() - loadedAt < TTL_MS) return cache;
  try {
    const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
    const list: unknown = row ? JSON.parse(row.value) : [];
    cache = Array.isArray(list) ? list.filter(isType) : [];
    loadedAt = Date.now();
  } catch {
    // settings 讀不到（測試、示範資料）：照舊用上次的
  }
  return cache;
}

/** 新增的類型（scope 給了只回那個雷達的），照新增的順序 */
export const customTypes = (scope?: TypeScope): CustomType[] => (scope ? cache.filter((t) => t.scope === scope) : cache);

/** 測試用：直接換掉新增的類型 */
export function setCustomTypes(list: CustomType[]): void {
  cache = list;
  loadedAt = Date.now();
}

/** 內建的類型加上新增的（新增的排在「其他」前面） */
export function withCustomTypes(base: Record<string, string>, scope: TypeScope): Record<string, string> {
  const extra = customTypes(scope);
  if (!extra.length) return base;
  const { other, ...rest } = base;
  const out: Record<string, string> = { ...rest };
  for (const t of extra) out[t.key] = t.label;
  return other === undefined ? out : { ...out, other };
}

/** 判讀說明裡列新增的店家類型（接在內建的後面、「其他」前面）：「、u_ab12c（寵物用品）」 */
export const customTypeOptions = (scope: Exclude<TypeScope, 'activity'>): string => customTypes(scope).map((t) => `、${t.key}（${t.label}）`).join('');

/** 判讀規則的版本要跟著變的部分：新增的類型（沒有是空字串） */
export const customTypesSig = (): string => cache.map((t) => `${t.scope}:${t.key}:${t.label}`).join('|');

async function save(env: Env, list: CustomType[], now: number): Promise<void> {
  await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(KEY, JSON.stringify(list), now)
    .run();
  setCustomTypes(list);
}

const randomKey = (): string => {
  const b = new Uint8Array(5);
  crypto.getRandomValues(b);
  return `u_${[...b].map((x) => (x % 36).toString(36)).join('')}`;
};

/**
 * 新增一個類型：{ scope, label, icon }；builtin 是那個雷達內建類型的名稱（名稱不能重複）。
 * 顏色自動配：同一個雷達新增的類型還沒用過的顏色，都用過了照順序輪
 */
export async function addCustomType(env: Env, body: unknown, builtin: readonly string[], now: number): Promise<CustomType> {
  const b = (body ?? {}) as { scope?: unknown; label?: unknown; icon?: unknown };
  if (!TYPE_SCOPES.includes(b.scope as TypeScope)) throw new TypeError('scope 要是 activity、taipai、books、food、sights、dog 或 party');
  const scope = b.scope as TypeScope;
  const label = typeof b.label === 'string' ? b.label.replace(/\s+/g, '').trim() : '';
  if (!label || [...label].length > TYPE_LABEL_MAX) throw new TypeError(`類型名稱要 1～${TYPE_LABEL_MAX} 個字`);
  if (scope === 'activity' && /^活動$|活動$/.test(label)) throw new TypeError('活動類型的名稱不要用「活動」結尾');
  if (!(CUSTOM_ICONS as readonly string[]).includes(b.icon as string)) throw new TypeError('請選一個圖示');
  const list = await loadCustomTypes(env, true);
  const same = list.filter((t) => t.scope === scope);
  if (builtin.includes(label) || same.some((t) => t.label === label)) throw new TypeError(`已經有「${label}」這個類型了`);
  const used = new Set(same.map((t) => t.color));
  const color = CUSTOM_PALETTE.find((c) => !used.has(c)) ?? CUSTOM_PALETTE[same.length % CUSTOM_PALETTE.length];
  let key = randomKey();
  while (list.some((t) => t.key === key)) key = randomKey();
  const type: CustomType = { key, label, scope, icon: b.icon as string, color, created_at: now };
  await save(env, [...list, type], now);
  return type;
}

/**
 * 改新增的類型的名稱（2026-12-01 使用者說「工作室」改「工作空間」）或圖示（同一天新增了麵包這些圖示，舊的類型也能換）：
 * { label?, icon? }，規則跟新增一樣。代碼、顏色不變，店家照舊是這個類型（存的是代碼）；
 * 活動的主題存的是名稱，改名時這個主題的活動、手動改過的主題一起改成新名稱
 */
export async function updateCustomType(env: Env, key: string, body: unknown, builtin: readonly string[], now: number): Promise<CustomType> {
  const list = await loadCustomTypes(env, true);
  const t = list.find((x) => x.key === key);
  if (!t) throw new TypeError('沒有這個類型');
  const raw = (body ?? {}) as { label?: unknown; icon?: unknown };
  if (raw.label === undefined && raw.icon === undefined) throw new TypeError('要給新的名稱或圖示');
  let label = t.label;
  if (raw.label !== undefined) {
    label = typeof raw.label === 'string' ? raw.label.replace(/\s+/g, '').trim() : '';
    if (!label || [...label].length > TYPE_LABEL_MAX) throw new TypeError(`類型名稱要 1～${TYPE_LABEL_MAX} 個字`);
    if (label !== t.label) {
      if (t.scope === 'activity' && /活動$/.test(label)) throw new TypeError('活動類型的名稱不要用「活動」結尾');
      if (builtin.includes(label) || list.some((x) => x.scope === t.scope && x.key !== key && x.label === label)) throw new TypeError(`已經有「${label}」這個類型了`);
    }
  }
  if (raw.icon !== undefined && !(CUSTOM_ICONS as readonly string[]).includes(raw.icon as string)) throw new TypeError('請選一個圖示');
  const icon = raw.icon === undefined ? t.icon : (raw.icon as string);
  if (label === t.label && icon === t.icon) return t;
  if (t.scope === 'activity' && label !== t.label) {
    await env.DB.batch([
      env.DB.prepare("UPDATE events SET extra = json_set(extra, '$.topic', ?), updated_at = ? WHERE json_valid(extra) AND json_extract(extra, '$.topic') = ?").bind(label, now, t.label),
      env.DB.prepare("UPDATE manual_fixes SET topic = ? WHERE kind = 'topic' AND topic = ?").bind(label, t.label),
    ]);
  }
  const updated = { ...t, label, icon };
  await save(
    env,
    list.map((x) => (x.key === key ? updated : x)),
    now,
  );
  return updated;
}

/**
 * 刪掉新增的類型：店家是這個類型的改回「其他」；活動的主題是文字，留著（雷達上只是不再有那個圖示）
 */
export async function deleteCustomType(env: Env, key: string, now: number): Promise<{ removed: boolean; reverted: number }> {
  const list = await loadCustomTypes(env, true);
  const t = list.find((x) => x.key === key);
  if (!t) return { removed: false, reverted: 0 };
  let reverted = 0;
  if (t.scope !== 'activity') {
    const r = await env.DB.prepare(
      `UPDATE events SET extra = json_set(extra, '$.type', 'other'), updated_at = ?
        WHERE kind = 'store' AND json_valid(extra) AND json_extract(extra, '$.type') = ?`,
    )
      .bind(now, key)
      .run();
    reverted = r.meta.changes ?? 0;
  }
  await save(
    env,
    list.filter((x) => x.key !== key),
    now,
  );
  return { removed: true, reverted };
}
