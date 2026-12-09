import { afterEach, describe, expect, it, vi } from 'vitest';
import { addNewSessions, pageActivities } from '../src/reports';
import { eventPageText } from '../src/sources/eventpage';
import { fetchKktix, isKktixMainUrl, kktixOnline, kktixPermalink, kktixSessionLinks, oneShow, parseKktixPage, parseKktixUrl } from '../src/sources/kktix';
// 2026-12-09 抓的 KKTIX 頁面，只留介紹、JSON-LD、場次清單（多場次的相聲巡演、其中一場、地點寫主辦地址的線上課）
import online from './fixtures/kktix-online.html?raw';
import session from './fixtures/kktix-session.html?raw';
import tour from './fixtures/kktix-tour.html?raw';

const at = (s: string): number => Date.parse(`${s}+08:00`) / 1000;
const NOW = at('2026-12-09T12:00:00');
const TOUR = 'comedyclub_lostcontrolcrosstalk2027';

afterEach(() => vi.unstubAllGlobals());

describe('KKTIX 的連結', () => {
  it('finds organizer event pages, dropping registration paths and tracking query', () => {
    expect(parseKktixUrl('https://comedyclub.kktix.cc/events/lostcontrolcrosstalk2027?utm_source=facebook&utm_medium=post')).toEqual({ id: TOUR });
    expect(parseKktixUrl('報名 https://ComedyClub.kktix.cc/events/lostcontrolcrosstalk20270213-1/registrations/new')).toEqual({ id: 'comedyclub_lostcontrolcrosstalk20270213-1' });
    expect(kktixPermalink('comedyclub_lostcontrolcrosstalk20270213-1')).toBe('https://comedyclub.kktix.cc/events/lostcontrolcrosstalk20270213-1');
  });
  it('skips pages that are not one event, and lookalike domains', () => {
    expect(parseKktixUrl('https://comedyclub.kktix.cc/')).toBeNull();
    expect(parseKktixUrl('https://comedyclub.kktix.cc/events')).toBeNull();
    expect(parseKktixUrl('https://www.kktix.cc/events/abc')).toBeNull();
    expect(parseKktixUrl('https://comedyclub.kktix.cc.example.com/events/abc')).toBeNull();
    // kktix.com 的網址讀不到（403）：另外請回報的人貼主辦的網址
    expect(parseKktixUrl('https://kktix.com/events/abc123')).toBeNull();
    expect(isKktixMainUrl('https://kktix.com/events/abc123')).toBe(true);
    expect(isKktixMainUrl('https://comedyclub.kktix.cc/events/abc')).toBe(false);
  });
});

describe('KKTIX 的活動頁', () => {
  it('reads one session page: times with zone, venue, address, and the meta description', () => {
    const p = parseKktixPage(session, 'comedyclub_lostcontrolcrosstalk20270110')!;
    expect(p.name).toBe('【新竹 1/10 午】相聲失控《原聲變態》加演場');
    expect(p.description).toMatch(/^最新推出 相聲失控/);
    const [s] = p.sessions;
    expect([s.startDate, s.endDate, s.venue, s.address, s.online, s.cancelled]).toEqual([
      '2027-01-10T14:30:00.000+08:00',
      '2027-01-10T16:30:00.000+08:00',
      '新竹SOGO巨城店4F演藝廳B廳',
      '新竹市中央路239號',
      false,
      false,
    ]);
    // 單場的頁面沒有場次清單
    expect(kktixSessionLinks(session, 'comedyclub_lostcontrolcrosstalk20270110')).toEqual([]);
  });
  it('lists the sessions of a multi-session page', () => {
    expect(kktixSessionLinks(tour, TOUR)).toEqual([
      'comedyclub_lostcontrolcrosstalk20270110',
      'comedyclub_lostcontrolcrosstalk20270213',
      'comedyclub_lostcontrolcrosstalk20270213-1',
      'comedyclub_lostcontrolcrosstalk20270219',
      'comedyclub_lostcontrolcrosstalk20270220',
    ]);
  });
  it('tells online courses from events at a place', () => {
    // 線上課：地點寫主辦的地址，名稱寫「線上課」
    expect(parseKktixPage(online, '1500_sibeliusspecialistonline')!.sessions[0].online).toBe(true);
    expect(kktixOnline({ name: '讀書會', venue: '線上 Google Meet', address: null })).toBe(true);
    expect(kktixOnline({ name: '讀書會', venue: null, address: null })).toBe(true);
    expect(kktixOnline({ name: 'Online Workshop', venue: 'Zoom', address: '' })).toBe(true);
    // 有實體場的、只是另外直播的：照實體活動
    expect(kktixOnline({ name: '字戀小聚', venue: 'justfont（台北市中正區鎮江街 1 巷 3 號 1 樓）；YouTube 公開直播', address: 'justfont（台北市中正區鎮江街 1 巷 3 號 1 樓）' })).toBe(false);
    expect(kktixOnline({ name: '新書分享會（實體＋線上直播）', venue: '書店', address: '台北市大安區' })).toBe(false);
    expect(kktixOnline({ name: '相聲失控', venue: 'Comedy Plus + 大廳', address: '台北市復興北路480號B1' })).toBe(false);
  });
  it('puts an online course under 線上 without a pin', () => {
    const acts = pageActivities(parseKktixPage(online, '1500_sibeliusspecialistonline')!, NOW);
    expect(acts).toEqual([{ title: '1500 SOUND ACADEMY 聲量音創學院 Sibelius Specialist 密集班線上課', startAt: at('2026-12-12T10:00:00'), endAt: at('2026-12-13T17:00:00'), place: '線上', lat: null, lng: null, venue: null }]);
  });
});

/** 巡演的每一場：照新竹那場的頁面換日期、地點 */
const child = (slug: string): string => {
  const day = { '20270110': '01-10', '20270213': '02-13', '20270213-1': '02-13', '20270219': '02-19', '20270220': '02-20' }[slug.replace('lostcontrolcrosstalk', '')]!;
  const time = slug.endsWith('-1') ? ['19:30', '21:30'] : ['14:30', '16:30'];
  // 台中 2/13 午那場的頁面結束時間寫成 2/20 16:30（主辦填錯，實際抓到的）
  const endDay = slug.endsWith('20270213') ? '02-20' : day;
  return session
    .replaceAll('2027-01-10T14:30', `2027-${day}T${time[0]}`)
    .replaceAll('2027-01-10T16:30', `2027-${endDay}T${time[1]}`)
    .replace(/"location":\{[^}]*\}/, day === '01-10' ? '$&' : '"location":{"@type":"EventVenue","name":"Comedy Plus + 大廳","address":"台北市復興北路480號B1"}');
};

describe('KKTIX 的多場次頁面', () => {
  it('reads each session page one by one, waiting between pages', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      const slug = url.split('/events/')[1];
      if (slug === 'lostcontrolcrosstalk2027') return new Response(tour);
      if (slug === 'lostcontrolcrosstalk20270219') return new Response('not found', { status: 404 });
      return new Response(child(slug));
    });
    const waits: number[] = [];
    const r = await fetchKktix({ id: TOUR }, async (ms) => void waits.push(ms));
    expect(r.status).toBe('ok');
    const page = (r as { page: Parameters<typeof eventPageText>[0] }).page;
    expect(urls[0]).toBe('https://comedyclub.kktix.cc/events/lostcontrolcrosstalk2027');
    expect(urls.length).toBe(6);
    expect(waits).toEqual([1100, 1100, 1100, 1100, 1100]);
    // 整個活動的名稱、介紹照主頁；不見了的那場（2/19）少掉
    expect(page.name).toBe('2027年 相聲失控《原聲變態》加演場');
    expect(page.sessions.map((s) => s.startDate)).toEqual([
      '2027-01-10T14:30:00.000+08:00',
      '2027-02-13T14:30:00.000+08:00',
      '2027-02-13T19:30:00.000+08:00',
      '2027-02-20T14:30:00.000+08:00',
    ]);
    expect(page.sessions[0].address).toBe('新竹市中央路239號');
    // 結束日期填錯的那場：照開始那天、16:30 結束
    expect(page.sessions[1].endDate).toBe('2027-02-13T16:30:00.000+08:00');
    expect(page.sessions[1].address).toBe('台北市復興北路480號B1');
    // 每一場各一筆
    const acts = pageActivities(page, NOW) as Array<{ startAt: number; place: string }>;
    expect(acts.map((a) => [a.startAt, a.place])).toEqual([
      [at('2027-01-10T14:30:00'), '新竹市中央路239號'],
      [at('2027-02-13T14:30:00'), '台北市復興北路480號B1'],
      [at('2027-02-13T19:30:00'), '台北市復興北路480號B1'],
      [at('2027-02-20T14:30:00'), '台北市復興北路480號B1'],
    ]);
  });
  it('keeps a show that ends after midnight, and one that ends the same day', () => {
    const s = { name: 'x', cancelled: false, online: false, venue: 'v', address: 'a' };
    const late = { ...s, startDate: '2027-02-13T21:00:00.000+08:00', endDate: '2027-02-14T01:00:00.000+08:00' };
    expect(oneShow(late)).toEqual(late);
    // 跨了好幾天、結束的時刻在開始之前：沒辦法改成同一天，照原本的
    const odd = { ...s, startDate: '2027-02-13T15:00:00.000+08:00', endDate: '2027-02-20T14:00:00.000+08:00' };
    expect(oneShow(odd)).toEqual(odd);
  });
  it('gives up (instead of losing sessions) when a session page cannot be read', async () => {
    vi.stubGlobal('fetch', async (url: string) => (url.endsWith('lostcontrolcrosstalk2027') ? new Response(tour) : new Response('busy', { status: 503 })));
    expect((await fetchKktix({ id: TOUR }, async () => {})).status).toBe('error');
  });
  it('is gone when the page is gone', async () => {
    vi.stubGlobal('fetch', async () => new Response('not found', { status: 404 }));
    expect((await fetchKktix({ id: TOUR }, async () => {})).status).toBe('gone');
  });
});

/** 假的 D1：這則回報已經有的場次（開始時間、分類）、手動改過時間的原本時間；記下跑過的 SQL */
const fakeEnv = (events: Array<{ start_at: number; extra: string | null; ended_reason?: string }>, fixes: number[] = []) => {
  const seen: Array<{ q: string; b: unknown[] }> = [];
  const stmt = (q: string, b: unknown[] = []): unknown => ({
    q,
    b,
    bind: (...x: unknown[]) => stmt(q, x),
    first: async () => {
      seen.push({ q, b });
      return /RETURNING/.test(q) ? { id: 77, post_id: b[0], start_at: b[4] } : null;
    },
    all: async () => {
      seen.push({ q, b });
      if (/SELECT start_at, extra, ended_reason FROM events/.test(q)) return { results: events };
      if (/SELECT at_key FROM manual_fixes/.test(q)) return { results: fixes.map((at_key) => ({ at_key })) };
      return { results: [] };
    },
    run: async () => {
      seen.push({ q, b });
      return { meta: { changes: 1, last_row_id: 77 } };
    },
  });
  const env = {
    DB: {
      prepare: (q: string) => stmt(q),
      batch: async (list: Array<{ q: string; b: unknown[] }>) => {
        for (const s of list) seen.push({ q: s.q, b: s.b });
        return list.map(() => ({ results: [], meta: { changes: 1, last_row_id: 77 } }));
      },
    },
  };
  return { env: env as never, seen };
};

describe('之後才進到 90 天內的場次', () => {
  // 線上的場次不查地圖：一個月一堂的線上課，第三堂原本超過 90 天
  const course = {
    id: 'x',
    name: '線上讀書會',
    organizer: null,
    description: '',
    sessions: [at('2026-12-20T20:00:00'), at('2027-01-17T20:00:00'), at('2027-04-11T20:00:00')].map((t) => ({
      name: '線上讀書會',
      startDate: new Date(t * 1000).toISOString(),
      endDate: new Date((t + 7200) * 1000).toISOString(),
      cancelled: false,
      online: true,
      venue: null,
      address: null,
    })),
  };
  const extra = JSON.stringify({ topic: 'talk', tags: ['讀書會'], online: true });
  const inserts = (seen: Array<{ q: string; b: unknown[] }>) => seen.filter((s) => /INSERT INTO events/.test(s.q));

  it('adds only the sessions not on the radar yet, with the same topic and tags', async () => {
    const later = at('2026-12-20T12:00:00');
    const { env, seen } = fakeEnv([{ start_at: at('2026-12-20T20:00:00'), extra }]);
    const n = await addNewSessions(env, 'ktx-x', course, eventPageText(course), later);
    // 4/11 那堂在 12/20 看還超過 90 天，只補 1/17
    expect(n).toBe(1);
    const [ins] = inserts(seen);
    expect(ins.b).toContain(at('2027-01-17T20:00:00'));
    expect(ins.b).toContain('ktx-x');
    expect(JSON.stringify(ins.b)).toContain('\\"topic\\":\\"talk\\"');
    // 已經放上去的不動
    expect(seen.some((s) => /DELETE FROM events|UPDATE events SET status = 'deleted'/.test(s.q))).toBe(false);
  });
  it('adds nothing when every session in range is known (also by the time before a manual fix)', async () => {
    const { env, seen } = fakeEnv([{ start_at: at('2026-12-20T21:00:00'), extra }, { start_at: at('2027-01-17T20:00:00'), extra }], [at('2026-12-20T20:00:00')]);
    expect(await addNewSessions(env, 'ktx-x', course, eventPageText(course), at('2026-12-20T12:00:00'))).toBe(0);
    expect(inserts(seen)).toEqual([]);
  });
  it('adds nothing after the organizer page was taken down from the radar', async () => {
    const { env, seen } = fakeEnv([{ start_at: at('2026-12-20T20:00:00'), extra, ended_reason: 'reported' }]);
    expect(await addNewSessions(env, 'ktx-x', course, eventPageText(course), at('2026-12-20T12:00:00'))).toBe(0);
    expect(inserts(seen)).toEqual([]);
  });
});
