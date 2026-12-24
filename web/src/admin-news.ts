/**
 * 回報管理有幾則新的（2026-12-24 使用者說「管理回報如果有新的 請在管理員進到頁面時顯示有幾則新的」）：
 * 雷達頁（main.ts）一進來跳橫幅、回報管理頁（admin.html）最上面列各區。新的＝還沒處理、這個瀏覽器上次打開回報管理時還沒有的
 */

/** 伺服器給的：各區還沒處理的編號（worker/src/adminPending.ts） */
export type AdminPending = Partial<Record<PendingKind, string[]>>;
export type PendingKind = 'feedback' | 'reviews' | 'supports' | 'updates' | 'wishes';

/** 照回報管理頁的順序；at 是那一區的錨點 */
export const PENDING_KINDS: ReadonlyArray<{ key: PendingKind; label: string; at: string }> = [
  { key: 'feedback', label: '回報問題', at: 'feedback' },
  { key: 'reviews', label: '待審核', at: 'taipai' },
  { key: 'supports', label: '台派補充', at: 'taipai-supports' },
  { key: 'updates', label: '市政進度', at: 'issue-updates' },
  { key: 'wishes', label: '許願', at: 'wishes' },
];

/** 上次打開回報管理時看過的（這個瀏覽器） */
export const LS_ADMIN_SEEN = 'dr.adminSeen';

const keyOf = (kind: PendingKind, id: string): string => `${kind}:${id}`;

/** 還沒處理的全部編號：打開回報管理時存起來 */
export function pendingKeys(p: AdminPending): string[] {
  return PENDING_KINDS.flatMap(({ key }) => (p[key] ?? []).map((id) => keyOf(key, id)));
}

/** 存的「看過的」；沒存過、壞掉的當成都沒看過 */
export function readSeen(raw: string | null): Set<string> {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export interface PendingCount {
  key: PendingKind;
  label: string;
  at: string;
  /** 還沒處理的幾則 */
  n: number;
  /** 其中新的幾則 */
  fresh: number;
}

/** 有還沒處理的那幾區：各幾則、幾則新的 */
export function countPending(p: AdminPending, seen: ReadonlySet<string>): PendingCount[] {
  return PENDING_KINDS.map(({ key, label, at }) => {
    const ids = p[key] ?? [];
    return { key, label, at, n: ids.length, fresh: ids.filter((id) => !seen.has(keyOf(key, id))).length };
  }).filter((c) => c.n > 0);
}

export const freshTotal = (list: readonly PendingCount[]): number => list.reduce((n, c) => n + c.fresh, 0);

/** 雷達頁橫幅寫的；沒有新的是 null */
export function freshText(list: readonly PendingCount[]): string | null {
  const fresh = list.filter((c) => c.fresh > 0);
  if (!fresh.length) return null;
  return `回報管理有 ${freshTotal(fresh)} 則新的（${fresh.map((c) => `${c.label} ${c.fresh}`).join('、')}），點這裡去看`;
}
