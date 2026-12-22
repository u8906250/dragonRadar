/**
 * 3D 畫得慢的時候自動畫粗一點（2026-12-22 使用者說「坐車的時候 看路上還是卡卡的」）：連續看一小段每一格隔多久，
 * 太慢就少畫一點像素，順了一陣子再試著畫細回來。
 * 降到底也沒有比較快（手機省電模式本來就一秒 30 格、慢的不是顯示卡）就還原，不再試，不然只是變糊。
 * 要降到底才知道：螢幕固定一秒 60 次，一格要 30 毫秒的降一級變 21 毫秒，看起來一樣是每兩次才換一張。
 */
/** 每一級畫多少（乘在原本的解析度上） */
export const PACE_SCALE = [1, 0.84, 0.7, 0.58] as const;
/** 看幾格決定一次 */
const WINDOW = 36;
/** 中間那一格超過這麼久（毫秒，約一秒 42 格）算慢 */
const SLOW_MS = 24;
/** 大部分的格子都在這以內算順 */
const FAST_MS = 18.5;
/** 連續順了幾次才試著畫細回來（一次 36 格，約 0.6 秒） */
const FAST_RUNS = 20;
/** 停這麼久的不算（切到別的分頁、開面板） */
const GAP_MS = 400;

export class FramePace {
  level = 0;
  private gaps: number[] = [];
  private fast = 0;
  /** 開始降之前中間那一格多久（降到底了看有沒有比較快） */
  private before: number | null = null;
  /** 最細只能到這一級（試過畫細回來又變慢） */
  private best = 0;
  private stuck = false;
  /** 剛從粗的試著畫細 */
  private tried = false;

  get scale(): number {
    return PACE_SCALE[this.level];
  }

  /** 沒有連著畫（畫面停著）：重新看 */
  rest(): void {
    this.gaps.length = 0;
  }

  /** 這一格跟上一格隔多久（毫秒）；回傳要不要換解析度 */
  frame(ms: number): boolean {
    if (this.stuck) return false;
    if (ms > GAP_MS) {
      this.rest();
      return false;
    }
    this.gaps.push(ms);
    if (this.gaps.length < WINDOW) return false;
    const l = this.gaps.sort((a, b) => a - b);
    const mid = l[WINDOW >> 1];
    const most = l[Math.floor(WINDOW * 0.8)];
    this.gaps = [];
    const was = this.level;
    if (mid > SLOW_MS) {
      this.fast = 0;
      if (this.tried) this.best = this.level + 1;
      this.tried = false;
      this.before ??= mid;
      if (this.level < PACE_SCALE.length - 1) this.level++;
      else if (mid > this.before * 0.85) {
        // 畫粗了也一樣慢：慢的不是像素，還原
        this.level = this.best = 0;
        this.stuck = true;
      }
    } else {
      this.tried = false;
      this.before = null;
      this.fast = most < FAST_MS ? this.fast + 1 : 0;
      if (this.fast >= FAST_RUNS && this.level > this.best) {
        this.level--;
        this.fast = 0;
        this.tried = true;
      }
    }
    return this.level !== was;
  }
}
