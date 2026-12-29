import { describe, expect, it } from 'vitest';
import { NEWS, newsBanner, newsHtml, type NewsItem, readNews, unreadNews, untoldNews } from '../src/whats-new';

const item = (id: string, date: string): NewsItem => ({ id, date, title: id, text: '說明' });

describe('新功能', () => {
  it('代號不重複、日期新的在上面', () => {
    expect(new Set(NEWS.map((n) => n.id)).size).toBe(NEWS.length);
    for (const n of NEWS) expect(n.date).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(NEWS.map((n) => n.date)).toEqual(NEWS.map((n) => n.date).sort().reverse());
  });
  it('原本就在用的人：這個功能上線以前的當看過；第一次來的全部當看過', () => {
    expect(unreadNews(readNews(null, false)).map((n) => n.id)).toContain('rat');
    expect(unreadNews(readNews(null, false)).map((n) => n.id)).not.toContain('plan-tools');
    expect(unreadNews(readNews(null, true))).toEqual([]);
  });
  it('看過的不算；之後加的新的才算，跳過橫幅的不再跳', () => {
    const list = [item('c', '2027-02-01'), item('b', '2027-01-01'), item('a', '2026-12-29')];
    const s = readNews(JSON.stringify({ read: ['a'], told: ['a', 'b'] }), false, list);
    expect(unreadNews(s, list).map((n) => n.id)).toEqual(['c', 'b']);
    expect(untoldNews(s, list).map((n) => n.id)).toEqual(['c']);
  });
  it('存的東西壞掉不會出錯', () => {
    for (const raw of ['x', '3', '[]', '{"read":5}', 'null']) expect(Array.isArray(readNews(raw, false).read)).toBe(true);
  });
  it('橫幅、清單', () => {
    expect(newsBanner([item('遊戲', '2026-12-29')])).toBe('新功能：遊戲，點這裡看');
    expect(newsBanner([item('a', '2026-12-29'), item('b', '2026-12-29')])).toContain('2 個');
    const html = newsHtml(['rat']);
    expect(html.match(/<i>新<\/i>/g)).toHaveLength(1);
    expect(html).toContain('data-news-go="rat"');
    expect(html).toContain('12/29');
  });
});
