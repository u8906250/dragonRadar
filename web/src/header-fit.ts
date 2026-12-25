/**
 * 電腦全螢幕：標題、搜尋（放大鏡、定位、指北針）、按鈕（3D、道具、雷達、清單、⋯）排在同一排。
 * 每一塊照實際的寬度排（2026-12-25 使用者說雷達按鈕跟搜尋框重疊：以前按鈕那邊留多寬是寫死的，視窗窄、字寬一點就疊到）
 */
export interface HeadFit {
  /** row：搜尋框排在同一排；drop：框放到下一排、放大鏡那幾顆還在同一排；under：整組搬到下一排 */
  mode: 'row' | 'drop' | 'under';
  /** 搜尋框多寬 */
  find: number;
  /** 搜尋那一組離右邊多遠 */
  right: number;
  /** drop：框往右移多少才不會超出左邊 */
  shift: number;
  /** 框靠到左邊了：左上角的東西往下讓 */
  low: boolean;
}
const GAP = 8;
const EDGE = 10;
const FIND_MAX = 300;
const FIND_MIN = 180;

/** width 是標題列多寬；brand 是標題右邊到哪；controls 是按鈕那一組從哪開始到最右邊；icons 是放大鏡、定位、指北針加起來 */
export function fitHead(o: { width: number; brand: number; controls: number; icons: number }): HeadFit {
  const right = Math.ceil(o.controls) + GAP;
  const free = o.width - o.brand - GAP - right;
  const inRow = Math.floor(free - o.icons - 6);
  if (inRow >= FIND_MIN) return { mode: 'row', find: Math.min(FIND_MAX, inRow), right, shift: 0, low: false };
  const wide = Math.min(FIND_MAX, Math.floor(o.width - EDGE * 2));
  if (free >= o.icons) {
    const left = o.width - right - wide;
    const shift = Math.max(0, Math.ceil(EDGE - left));
    return { mode: 'drop', find: wide, right, shift, low: left + shift < 180 };
  }
  const find = Math.max(120, Math.min(FIND_MAX, Math.floor(o.width - EDGE * 2 - o.icons - 6)));
  return { mode: 'under', find, right: EDGE, shift: 0, low: true };
}

/** 標題列、按鈕寬度變了（視窗大小、收起清單、3D 按鈕出現、換雷達）就重排 */
export function watchHead(app: HTMLElement): void {
  const bar = app.querySelector<HTMLElement>('.topbar')!;
  const brand = bar.querySelector<HTMLElement>('.brand')!;
  const controls = bar.querySelector<HTMLElement>('.controls')!;
  const icons = [...app.querySelectorAll<HTMLElement>('.overlay-tr > button')];
  const wide = matchMedia('(min-width: 900px)');
  const paint = (): void => {
    if (!app.classList.contains('full') || !wide.matches) {
      delete app.dataset.head;
      // toggle：本來就沒有時不會動到 class（remove 會，下面的 MutationObserver 就一直叫自己）
      app.classList.toggle('head-low', false);
      return;
    }
    const b = bar.getBoundingClientRect();
    const seen = icons.map((e) => e.offsetWidth).filter((w) => w > 0);
    const f = fitHead({ width: b.width, brand: brand.getBoundingClientRect().right - b.left, controls: b.right - controls.getBoundingClientRect().left, icons: seen.reduce((n, w) => n + w, 0) + Math.max(0, seen.length - 1) * 6 });
    app.dataset.head = f.mode;
    app.classList.toggle('head-low', f.low);
    app.style.setProperty('--head-right', `${f.right}px`);
    app.style.setProperty('--find-w', `${f.find}px`);
    app.style.setProperty('--find-shift', `${-f.shift}px`);
  };
  const ro = new ResizeObserver(paint);
  for (const e of [bar, brand, controls, ...icons]) ro.observe(e);
  // 全螢幕開關、收起清單
  new MutationObserver(paint).observe(app, { attributes: true, attributeFilter: ['class'] });
  paint();
}
