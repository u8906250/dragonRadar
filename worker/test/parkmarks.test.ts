import { describe, expect, it } from 'vitest';
import { parseParkMark } from '../src/parkmarks';

describe('parseParkMark', () => {
  it('takes a kind, a spot in 中山公園, a heading and a short note', () => {
    expect(parseParkMark({ kind: 'lamp', lat: 25.03853, lng: 121.56024 })).toEqual({ kind: 'lamp', lat: 25.03853, lng: 121.56024, heading: 0, note: null, w: null, l: null, src_lat: null, src_lng: null });
    expect(parseParkMark({ kind: 'bench', lat: 25.038531234567, lng: 121.560241234567, heading: -90, note: '  映池 南邊\n第二張 ' })).toEqual({
      kind: 'bench',
      lat: 25.0385312,
      lng: 121.5602412,
      heading: 270,
      note: '映池 南邊 第二張',
      w: null,
      l: null,
      src_lat: null,
      src_lng: null,
    });
    expect(parseParkMark({ kind: 'other', lat: 25.039, lng: 121.56, heading: 725, note: '   ' })).toMatchObject({ heading: 5, note: null });
    expect([...((parseParkMark({ kind: 'bin', lat: 25.039, lng: 121.56, note: '洋'.repeat(100) }) as { note: string }).note)]).toHaveLength(60);
  });
  it('takes the long stone bench (2026-12-03)', () => {
    expect(parseParkMark({ kind: 'slablong', lat: 25.039, lng: 121.56, heading: 90 })).toMatchObject({ kind: 'slablong', heading: 90 });
  });
  it('takes grass and floor as a rectangle that has to have a size (2026-12-08)', () => {
    expect(parseParkMark({ kind: 'grass', lat: 25.039, lng: 121.56, heading: 30, w: 4.04, l: 12.36 })).toMatchObject({ kind: 'grass', heading: 30, w: 4, l: 12.4, src_lat: null });
    expect(parseParkMark({ kind: 'floor', lat: 25.039, lng: 121.56, w: 0.5, l: 150 })).toMatchObject({ w: 0.5, l: 150 });
    expect(parseParkMark({ kind: 'floor', lat: 25.039, lng: 121.56 })).toMatch(/w and l/);
    // 地板（跟映池前面的廣場一樣的地面）也是一塊
    expect(parseParkMark({ kind: 'ground', lat: 25.039, lng: 121.56, heading: 0, w: 10, l: 20 })).toMatchObject({ kind: 'ground', w: 10, l: 20 });
    expect(parseParkMark({ kind: 'ground', lat: 25.039, lng: 121.56 })).toMatch(/w and l/);
    expect(parseParkMark({ kind: 'grass', lat: 25.039, lng: 121.56, w: 0.2, l: 3 })).toMatch(/w and l/);
    expect(parseParkMark({ kind: 'grass', lat: 25.039, lng: 121.56, w: 3, l: 151 })).toMatch(/w and l/);
    // 其他種類的大小不存
    expect(parseParkMark({ kind: 'bench', lat: 25.039, lng: 121.56, w: 3, l: 3 })).toMatchObject({ w: null, l: null });
  });
  it('takes a tree with a crown size and where it was moved from (2026-12-08)', () => {
    expect(parseParkMark({ kind: 'tree', lat: 25.039, lng: 121.56 })).toMatchObject({ kind: 'tree', w: 6, l: null, src_lat: null, src_lng: null });
    expect(parseParkMark({ kind: 'tree', lat: 25.039, lng: 121.56, w: 8.26, src_lat: 25.03912345678, src_lng: 121.5601 })).toMatchObject({ w: 8.3, src_lat: 25.0391235, src_lng: 121.5601 });
    expect(parseParkMark({ kind: 'tree', lat: 25.039, lng: 121.56, w: 40 })).toMatch(/w must/);
    expect(parseParkMark({ kind: 'tree', lat: 25.039, lng: 121.56, src_lat: 25.0478, src_lng: 121.517 })).toMatch(/src_lat/);
    expect(parseParkMark({ kind: 'tree', lat: 25.039, lng: 121.56, src_lat: 25.039 })).toMatch(/src_lat/);
  });
  it('refuses unknown kinds, missing or far-away spots and bad headings', () => {
    expect(parseParkMark({ kind: 'shrub', lat: 25.039, lng: 121.56 })).toMatch(/kind/);
    expect(parseParkMark({ kind: 'lamp', lat: '25.039', lng: 121.56 })).toMatch(/lat/);
    expect(parseParkMark({ kind: 'lamp', lat: 25.0478, lng: 121.517 })).toBe('not in 中山公園');
    expect(parseParkMark({ kind: 'lamp', lat: 25.039, lng: 121.56, heading: 'north' })).toMatch(/heading/);
    expect(parseParkMark(null)).toMatch(/kind/);
  });
});
