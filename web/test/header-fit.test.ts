import { expect, it } from 'vitest';
import { fitHead } from '../src/header-fit';

it('電腦全螢幕的標題列：照實際寬度排，標題、搜尋框、按鈕不會疊在一起', () => {
  for (let width = 500; width <= 1600; width += 7)
    for (const brand of [130, 160, 240])
      for (const controls of [240, 262, 310, 340]) {
        const icons = 132;
        const f = fitHead({ width, brand, controls, icons });
        const end = width - f.right;
        if (f.mode === 'under') {
          // 整組在下一排：只要不超出左右
          expect(end - icons - 6 - f.find).toBeGreaterThanOrEqual(0);
          continue;
        }
        expect(end).toBeLessThanOrEqual(width - controls);
        const left = f.mode === 'row' ? end - icons - 6 - f.find : end - icons;
        expect(left).toBeGreaterThanOrEqual(brand);
        if (f.mode === 'drop') {
          expect(end + f.shift - f.find).toBeGreaterThanOrEqual(0);
          expect(end + f.shift).toBeLessThanOrEqual(width);
        }
      }
});

it('夠寬就是 300，擠一點先縮，再擠才換到下一排', () => {
  expect(fitHead({ width: 1200, brand: 150, controls: 300, icons: 132 })).toMatchObject({ mode: 'row', find: 300 });
  expect(fitHead({ width: 840, brand: 150, controls: 300, icons: 132 })).toMatchObject({ mode: 'row', find: 236 });
  expect(fitHead({ width: 700, brand: 150, controls: 300, icons: 132 }).mode).toBe('drop');
  expect(fitHead({ width: 520, brand: 150, controls: 300, icons: 132 }).mode).toBe('under');
});
