import { expect, it } from 'vitest';
import { distToLine } from '../src/radar';

it('點的地方離路線多遠：量到線段，不是量到轉彎的點', () => {
  const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }];
  expect(distToLine({ x: 50, y: 7 }, line)).toBe(7);
  expect(distToLine({ x: 110, y: 25 }, line)).toBe(10);
  // 超出兩頭量到頭尾
  expect(distToLine({ x: -3, y: 4 }, line)).toBe(5);
  // 兩點一樣的線段不會變成 NaN
  expect(distToLine({ x: 3, y: 4 }, [{ x: 0, y: 0 }, { x: 0, y: 0 }])).toBe(5);
  expect(distToLine({ x: 3, y: 4 }, [])).toBe(Infinity);
});
