/**
 * 店家營業時段是哪幾天（伺服器 worker/src/hours.ts 讀好的 [哪一天, 開始分鐘, 結束分鐘]）：
 * 1–7 每週星期幾（1 = 週一）；101–131 每月幾號（100 + 號）；200 + 第幾個 × 10 + 星期幾是每月第幾個星期幾（第 6 個是最後一個）；
 * 開始、結束都是 0 是那一天公休（「每月最後一個週一公休」，蓋掉那天每週的時段）。每個月的是 v1.901 加的（使用者說要看得懂
 * 「每個月10號20號30號 12:00～18:00」「每月第一個週六」）
 */
export type OpenSlot = [day: number, from: number, to: number];

/** day 是台灣時間的第幾天（從 1970-01-01 算）：那一天符不符合這個代碼 */
export function onDay(code: number, day: number): boolean {
  // 1970-01-01 是星期四；每週的不用建日期（雷達每一格每家店都要算，v1.918 效能）
  const weekday = ((((day + 3) % 7) + 7) % 7) + 1;
  if (code <= 7) return code === weekday;
  const t = new Date(day * 86400_000);
  const date = t.getUTCDate();
  if (code <= 131) return code - 100 === date;
  if (code % 10 !== weekday) return false;
  const nth = Math.floor((code - 200) / 10);
  if (nth === 6) {
    const monthDays = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return date + 7 > monthDays;
  }
  return Math.ceil(date / 7) === nth;
}

/** 那一天開的時段（那天公休是空的） */
export function slotsOn(slots: OpenSlot[], day: number): OpenSlot[] {
  if (slots.some(([c, a, b]) => a === b && onDay(c, day))) return [];
  return slots.filter(([c, a, b]) => b > a && onDay(c, day));
}

/** 上次算的那一段（照時段陣列記）：同一天、時間沒倒退、還沒過那一段的結束就一樣，不用重算 */
const windowCache = new WeakMap<OpenSlot[], { day: number; at: number; win: { start: number; end: number } | null }>();

/**
 * 店家現在開著的那一段（接著開的下一段併進來，24 小時營業的連成一段），沒開就是下一段；都沒開是 null。
 * 只有每週的看一週；有每個月的看兩個月（「每月 31 號」可能隔兩個月才有）。
 * 雷達縮放、拖曳每一格每家店都要問一次（v1.918 效能：幾百家店每格重算佔了縮放時一成多的時間），同一天沒過那一段就用記住的
 */
export function storeWindow(slots: OpenSlot[], now: number): { start: number; end: number } | null {
  const today = Math.floor((now + 8 * 3600) / 86400);
  const c = windowCache.get(slots);
  if (c && c.day === today && now >= c.at && (!c.win || now < c.win.end)) return c.win;
  const win = computeWindow(slots, now, today);
  windowCache.set(slots, { day: today, at: now, win });
  return win;
}

function computeWindow(slots: OpenSlot[], now: number, today: number): { start: number; end: number } | null {
  const ahead = slots.some(([c]) => c > 7) ? 62 : 8;
  const wins: Array<{ start: number; end: number }> = [];
  for (let day = today - 1; day <= today + ahead; day++) {
    const start = day * 86400 - 8 * 3600;
    for (const [, from, to] of slotsOn(slots, day)) wins.push({ start: start + from * 60, end: start + to * 60 });
  }
  wins.sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const w of wins) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
  }
  return merged.find((w) => w.end > now) ?? null;
}
