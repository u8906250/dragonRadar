import { describe, expect, it } from 'vitest';
import { paginate, pdfBytes, wrap } from '../src/plan-pdf';
import { planFile } from '../src/plans';

/** 規劃匯出 PDF（2026-12-24） */
describe('換行', () => {
  const w = (s: string, n: number): string[] => wrap(s, n, (x) => [...x].reduce((a, c) => a + (c.charCodeAt(0) < 256 ? 1 : 2), 0));
  it('中文一個字一個字斷，英文、時間不從中間斷，標點不在一行的開頭', () => {
    expect(w('帶換洗衣物、毛巾', 10)).toEqual(['帶換洗衣物、', '毛巾']);
    expect(w('搭 Grab 上山 08:30 出發', 9)).toEqual(['搭 Grab', '上山', '08:30 出', '發']);
    expect(w('一\n二', 10)).toEqual(['一', '二']);
    expect(w('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });
});

it('分頁：一塊不拆開，標題跟著下一塊；比一頁高的自己一頁', () => {
  const b = (h: number, keep = false) => ({ h, keep });
  expect(paginate([b(40), b(40), b(10, true), b(20), b(30)], 100)).toEqual([[0, 1], [2, 3, 4]]);
  expect(paginate([b(50), b(150), b(20)], 100)).toEqual([[0], [1], [2]]);
  expect(paginate([b(10, true)], 100)).toEqual([[0]]);
});

it('PDF 檔：每個物件的位置對、每頁一張圖、網址跳脫', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
  const page = { jpeg, w: 10, h: 20, links: [{ x: 40, y: 40, w: 100, h: 10, url: 'https://commons.wikimedia.org/wiki/File:วัด_(1).jpg' }] };
  const s = new TextDecoder('latin1').decode(pdfBytes('清邁', [page, { ...page, links: [] }]));
  const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
  expect(s.slice(xref, xref + 4)).toBe('xref');
  const at = [...s.slice(xref).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
  expect(at).toHaveLength(9);
  at.forEach((o, i) => expect(s.slice(o, o + 8)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  expect(s).toContain('/Count 2');
  expect(s).toContain('/Title <FEFF6E058DEF>'.replace(/6E058DEF/, [...'清邁'].map((c) => c.charCodeAt(0).toString(16)).join('')));
  expect(s).toContain('File:%E0%B8%A7%E0%B8%B1%E0%B8%94_\\(1\\).jpg');
  expect(planFile('清邁 5/天: "A"', 'pdf')).toBe('清邁 5 天 A.pdf');
});
