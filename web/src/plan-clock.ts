/**
 * 規劃每一站幾點到、幾點離開、趕不趕得上（2026-12-23 使用者同意做「檢查時間」）：不碰畫面，plan-sheet.ts、plan-play.ts 用。
 * 只用寫了的「幾點到」「停留多久」和路上的時間往下推，推不出來的不猜（null）。
 * 沒寫停留多久的當作一到就走（最快的情況）：這樣還趕不上，就一定趕不上
 */
import type { PlanStop } from './plans';

export interface StopClock {
  /** 從那天 0:00 算幾分鐘（過半夜會超過 1440）；不知道是 null */
  arrive: number | null;
  leave: number | null;
  /** 寫的時間趕不上：要跟使用者說的話 */
  late: string | null;
}
/** 路上幾分鐘；null 是不知道；fly 是搭飛機（兩邊時區可能不一樣，不比） */
export type Travel = number | null | 'fly';

/** 晚這麼多分鐘以內不提醒：大家寫的時間多半是整點、半點 */
export const LATE_OK_MIN = 5;
const DAY_MIN = 1440;

const minOf = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** 「10:05」；過半夜的寫「隔天 01:00」 */
export function clockText(min: number): string {
  const m = Math.floor(min);
  const t = m % DAY_MIN;
  return `${m >= DAY_MIN ? '隔天 ' : ''}${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

type ClockStop = Pick<PlanStop, 'name' | 'time' | 'stay'>;
/** 同一天的每一站（照順序）；go(i) 是從第 i 站到下一站，label 是「搭車」「走路」 */
export function dayClock(stops: ClockStop[], go: (i: number) => { min: Travel; label: string }): StopClock[] {
  const out: StopClock[] = [];
  /** 最快幾點離開上一站；known 是真的知道（到的時間、停留多久都有） */
  let from: { at: number; known: boolean } | null = null;
  stops.forEach((s, i) => {
    const way = i > 0 ? go(i - 1) : null;
    let want = s.time ? minOf(s.time) : null;
    // 晚上 23:00 之後寫 00:30：是過半夜，不是寫錯
    if (want !== null && from) while (from.at - want > DAY_MIN / 2) want += DAY_MIN;
    let arrive = want;
    let late: string | null = null;
    let soonest: number | null = null;
    if (from && way && way.min !== 'fly') {
      soonest = from.at + (way.min ?? 0);
      if (want === null) arrive = from.known && way.min !== null ? soonest : null;
      else if (soonest > want) {
        if (soonest - want > LATE_OK_MIN)
          late =
            way.min === null
              ? `最快 ${clockText(from.at)} 離開${stops[i - 1].name}，這裡卻寫 ${clockText(want)} 到`
              : `趕不上：最快 ${clockText(from.at)} 離開${stops[i - 1].name}，${way.label} ${way.min} 分，${clockText(soonest)} 才到（寫的是 ${clockText(want)}）`;
        arrive = soonest;
      }
    }
    const leave = arrive !== null && s.stay !== null ? arrive + s.stay : null;
    out.push({ arrive, leave, late });
    const least = arrive ?? soonest;
    from = least === null ? null : { at: least + (s.stay ?? 0), known: leave !== null };
  });
  // 沒寫停留多久、下一站寫了幾點到：照路上的時間往回推幾點要走
  for (let i = 0; i + 1 < out.length; i++) {
    const next = out[i + 1].arrive;
    const { min } = go(i);
    if (out[i].leave === null && next !== null && typeof min === 'number') out[i].leave = Math.max(out[i].arrive ?? 0, next - min);
  }
  return out;
}
