/**
 * 國館的草一塊一塊記著（2026-12-22 使用者說手機開車頓頓的）：以前每走 5 公尺就把附近兩萬多格重算一次要不要長草，手機一次卡四分之一秒，
 * 開車一秒跑十幾公尺就一直頓。現在每一塊只算一次，走到新的地方只算新的那幾塊、每一格畫面只算一點點；沒有草地的地方不用算
 */
import type { Pt } from './woof-land';

export class GrassTiles {
  private readonly tiles = new Map<string, Float32Array[]>();
  private at = '';
  private todo: Array<[number, number]> | null = null;
  /**
   * size：一塊幾公尺；near：草畫到離你多遠；
   * make：算第 (i, j) 塊的草（每一種草一串 4×4 的矩陣）
   */
  constructor(
    readonly size: number,
    readonly near: number,
    private readonly make: (i: number, j: number) => Float32Array[],
  ) {}
  /** 你在這一塊的任何地方，near 公尺內會碰到的每一塊（近的在前面） */
  around(i: number, j: number): Array<[number, number]> {
    const n = Math.ceil(this.near / this.size) + 1;
    const out: Array<[number, number]> = [];
    const gap = (d: number): number => Math.max(0, Math.abs(d) - 1) * this.size;
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (Math.hypot(gap(a), gap(b)) < this.near) out.push([i + a, j + b]);
    return out.sort((p, q) => Math.hypot(p[0] - i, p[1] - j) - Math.hypot(q[0] - i, q[1] - j));
  }
  /** 重新排一次；all：草地改了，每一塊都重算 */
  reset(all = false): void {
    this.at = '';
    if (all) this.tiles.clear();
  }
  /**
   * 每一格畫面叫一次：走到別的一塊就把還沒算過的算一算（最多 budgetMs 毫秒，算不完下一格再算；剛到的地方一次算完）。
   * 全部算好了回傳要畫的每一塊，其他時候 null（照舊畫原本的：near 外面的草本來就看不到，慢幾格沒關係）
   */
  step(p: Pt, budgetMs: number, clock: () => number = () => performance.now()): Float32Array[][] | null {
    const [i, j] = [Math.floor(p[0] / this.size), Math.floor(p[1] / this.size)];
    const key = `${i},${j}`;
    const fresh = this.at === '';
    if (key !== this.at) {
      this.at = key;
      this.todo = this.around(i, j);
    }
    if (!this.todo) return null;
    const t0 = clock();
    for (const [a, b] of this.todo) {
      const k = `${a},${b}`;
      if (this.tiles.has(k)) continue;
      if (!fresh && clock() - t0 >= budgetMs) return null;
      this.tiles.set(k, this.make(a, b));
    }
    const out = this.todo.map(([a, b]) => this.tiles.get(`${a},${b}`)!);
    this.todo = null;
    // 走遠了的不用一直記著
    if (this.tiles.size > 240)
      for (const k of [...this.tiles.keys()]) {
        const [a, b] = k.split(',').map(Number);
        if (Math.max(Math.abs(a - i), Math.abs(b - j)) > 6) this.tiles.delete(k);
      }
    return out;
  }
}
