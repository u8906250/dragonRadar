/**
 * 政黨雷達「藍綠分析」（2026-12-03 使用者說新增藍綠分析到政黨雷達，放上分析結果並說明如何分析）：
 * 2014 年以後（2026-12-03 使用者說加入 2014、2016、2018）的總統、立委政黨票、縣市長，全國票數分成綠、藍兩邊。哪些算綠是使用者一項一項定的，綠以外都算藍。
 * 議員、區域立委無黨籍很多、看不出立場，使用者說拿掉。資料用政黨雷達同一份中選會選舉資料庫的資料，按了才載入
 */
import type { ElectionYear, SeatYear } from './election';

/** 算綠的政黨（中選會資料寫的名稱；同一黨不同年寫法不同的都列） */
export const GREEN_PARTIES: ReadonlyArray<string> = [
  '民主進步黨',
  '時代力量',
  '台灣基進',
  '台灣綠黨',
  '綠黨',
  '社會民主黨',
  '綠黨社會民主黨聯盟',
  '小民參政歐巴桑聯盟',
  '台灣團結聯盟',
  '台聯黨',
  '一邊一國行動黨',
  '喜樂島聯盟',
  '台灣維新',
  '台澎黨',
  '自由台灣黨',
  '台灣獨立黨',
];

/** 算綠的無黨籍：哪一次選舉（BG_ELECTIONS 的 key）、縣市、名字、為什麼 */
export const GREEN_PEOPLE: ReadonlyArray<{ election: string; county: string; name: string; why: string }> = [
  // 1996～2012：背景助手查過、證據清楚的照規則算綠；規則決定不了的使用者選了只有張志明算綠（2026-12-03）
  { election: 'mayor-1998', county: '南投縣', name: '彭百顯', why: '民進黨籍立委，初選輸了退黨參選' },
  { election: 'mayor-1998', county: '臺南市', name: '許添財', why: '前民進黨立委，1999 回民進黨' },
  { election: 'mayor-2002', county: '澎湖縣', name: '許麗音', why: '民進黨籍馬公市長，這次改無黨籍' },
  { election: 'mayor-2002', county: '臺中市', name: '張溫鷹', why: '民進黨籍現任臺中市長，初選輸了退黨參選' },
  { election: 'mayor-2006', county: '南投縣', name: '林宗男', why: '民進黨籍現任南投縣長，初選輸了退黨參選' },
  { election: 'mayor-2006', county: '臺東縣', name: '劉櫂豪', why: '民進黨員、副縣長，來不及拿提名用無黨籍' },
  { election: 'mayor-2010', county: '花蓮縣', name: '張志明', why: '民進黨在花蓮沒推人、支持他' },
  { election: 'mayor-2014', county: '臺北市', name: '柯文哲', why: '民進黨在臺北沒推人、支持他' },
  { election: 'mayor-2014', county: '彰化縣', name: '黃文玲', why: '前台聯立委' },
  { election: 'mayor-2014', county: '新竹市', name: '蔡仁堅', why: '前民進黨新竹市長' },
  { election: 'mayor-2022', county: '桃園市', name: '鄭寶清', why: '前民進黨立委' },
  { election: 'mayor-2022', county: '臺南市', name: '許忠信', why: '前台聯立委、主張台獨' },
  { election: 'mayor-2026', county: '花蓮縣', name: '張峻', why: '民進黨在花蓮沒推人、跟他合作' },
];

interface Row {
  county: string;
  name: string;
  party: string;
  votes: number;
}

export interface BlueGreen {
  key: string;
  label: string;
  green: number;
  blue: number;
  total: number;
}

/** 一個縣市的綠票、全部有效票（縣市長、總統才有）；towns 給雷達拉到那個縣市用 */
export interface CountyBlueGreen {
  code: string;
  name: string;
  green: number;
  total: number;
  towns: Array<{ code: string }>;
}

export type BgKind = 'president' | 'party' | 'mayor';
export interface BgElection extends BlueGreen {
  kind: BgKind;
  year: number;
  date: string;
  counties: CountyBlueGreen[] | null;
}

/** 全國的票（national）和各縣市的票（縣市長、總統才有） */
interface Loaded {
  national: Row[];
  counties: Array<{ code: string; name: string; towns: Array<{ code: string }>; rows: Row[] }> | null;
}
const countyRows = (d: ElectionYear): NonNullable<Loaded['counties']> =>
  d.counties.map((c) => ({ code: c.code, name: c.name, towns: c.towns.map((t) => ({ code: t.code })), rows: c.cands.map(([, name, party, votes]) => ({ county: c.name, name, party, votes })) }));
const president = (d: ElectionYear): Loaded => ({ national: (d.national?.cands ?? []).map(([, name, party, votes]) => ({ county: '', name, party, votes })), counties: countyRows(d) });
const mayor = (d: ElectionYear): Loaded => {
  const counties = countyRows(d);
  return { national: counties.flatMap((c) => c.rows), counties };
};
const party = (d: SeatYear): Loaded => ({ national: (d.national ?? []).map(([, name, votes]) => ({ county: '', name, party: name, votes })), counties: null });

/**
 * 每次選舉：key 給 GREEN_PEOPLE 對、date 是畫在走勢圖上的日子（縣市長一格合兩次選舉的，用大部分縣市投票的那天）。
 * 1996～2012 是 2026-12-03 使用者問 2014 之前畫出來會不會更容易看出變化、要我查清楚再做（1994 只有臺北、高雄兩市，不算全國，不放）
 */
export const BG_ELECTIONS: ReadonlyArray<{ key: string; label: string; kind: BgKind; year: number; date: string; load: () => Promise<Loaded> }> = [
  { key: 'president-1996', label: '1996 總統', kind: 'president', year: 1996, date: '1996-03-23', load: () => import('./election-1996').then((m) => president(m.ELECTION)) },
  { key: 'mayor-1998', label: '1997/98 縣市長', kind: 'mayor', year: 1998, date: '1997-11-29', load: () => import('./election-1998').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2000', label: '2000 總統', kind: 'president', year: 2000, date: '2000-03-18', load: () => import('./election-2000').then((m) => president(m.ELECTION)) },
  { key: 'mayor-2002', label: '2001/02 縣市長', kind: 'mayor', year: 2002, date: '2001-12-01', load: () => import('./election-2002').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2004', label: '2004 總統', kind: 'president', year: 2004, date: '2004-03-20', load: () => import('./election-2004').then((m) => president(m.ELECTION)) },
  { key: 'mayor-2006', label: '2005/06 縣市長', kind: 'mayor', year: 2006, date: '2005-12-03', load: () => import('./election-2006').then((m) => mayor(m.ELECTION)) },
  { key: 'party-2008', label: '2008 立委政黨票', kind: 'party', year: 2008, date: '2008-01-12', load: () => import('./election-party-2008').then((m) => party(m.SEATS)) },
  { key: 'president-2008', label: '2008 總統', kind: 'president', year: 2008, date: '2008-03-22', load: () => import('./election-2008').then((m) => president(m.ELECTION)) },
  { key: 'mayor-2010', label: '2009/10 縣市長', kind: 'mayor', year: 2010, date: '2009-12-05', load: () => import('./election-2010').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2012', label: '2012 總統', kind: 'president', year: 2012, date: '2012-01-14', load: () => import('./election-2012').then((m) => president(m.ELECTION)) },
  { key: 'party-2012', label: '2012 立委政黨票', kind: 'party', year: 2012, date: '2012-01-14', load: () => import('./election-party-2012').then((m) => party(m.SEATS)) },
  { key: 'mayor-2014', label: '2014 縣市長', kind: 'mayor', year: 2014, date: '2014-11-29', load: () => import('./election-2014').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2016', label: '2016 總統', kind: 'president', year: 2016, date: '2016-01-16', load: () => import('./election-2016').then((m) => president(m.ELECTION)) },
  { key: 'party-2016', label: '2016 立委政黨票', kind: 'party', year: 2016, date: '2016-01-16', load: () => import('./election-party-2016').then((m) => party(m.SEATS)) },
  { key: 'mayor-2018', label: '2018 縣市長', kind: 'mayor', year: 2018, date: '2018-11-24', load: () => import('./election-2018').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2020', label: '2020 總統', kind: 'president', year: 2020, date: '2020-01-11', load: () => import('./election-2020').then((m) => president(m.ELECTION)) },
  { key: 'party-2020', label: '2020 立委政黨票', kind: 'party', year: 2020, date: '2020-01-11', load: () => import('./election-party-2020').then((m) => party(m.SEATS)) },
  { key: 'mayor-2022', label: '2022 縣市長', kind: 'mayor', year: 2022, date: '2022-11-26', load: () => import('./election-2022').then((m) => mayor(m.ELECTION)) },
  { key: 'president-2024', label: '2024 總統', kind: 'president', year: 2024, date: '2024-01-13', load: () => import('./election-2024').then((m) => president(m.ELECTION)) },
  { key: 'party-2024', label: '2024 立委政黨票', kind: 'party', year: 2024, date: '2024-01-13', load: () => import('./election-party-2024').then((m) => party(m.SEATS)) },
  { key: 'mayor-2026', label: '2026 縣市長', kind: 'mayor', year: 2026, date: '2026-11-28', load: () => import('./election-2026').then((m) => mayor(m.ELECTION)) },
];

export function isGreen(election: string, r: Row): boolean {
  return GREEN_PARTIES.includes(r.party) || GREEN_PEOPLE.some((p) => p.election === election && p.county === r.county && p.name === r.name);
}

export function tally(key: string, label: string, rows: Row[]): BlueGreen {
  let green = 0;
  let total = 0;
  for (const r of rows) {
    total += r.votes;
    if (isGreen(key, r)) green += r.votes;
  }
  return { key, label, green, blue: total - green, total };
}

/** 綠占有效票的比例 */
export const greenShare = (x: { green: number; total: number }): number => (x.total > 0 ? x.green / x.total : 0);

let loaded: Promise<BgElection[]> | null = null;
/** 每次選舉的結果（第一次按「藍綠分析」才載入那幾年的資料） */
export function loadBlueGreen(): Promise<BgElection[]> {
  loaded ??= Promise.all(
    BG_ELECTIONS.map((e) =>
      e.load().then(({ national, counties }) => ({
        ...tally(e.key, e.label, national),
        kind: e.kind,
        year: e.year,
        date: e.date,
        counties: counties?.map((c) => {
          const t = tally(e.key, c.name, c.rows);
          return { code: c.code, name: c.name, green: t.green, total: t.total, towns: c.towns };
        }) ?? null,
      })),
    ),
  );
  loaded.catch(() => (loaded = null));
  return loaded;
}

/** 十次選舉的投票日（全國同一天的合成一天） */
export const BG_VOTE_DAYS: ReadonlyArray<{ date: string; label: string }> = [
  { date: '2014-11-29', label: '2014 縣市長' },
  { date: '2016-01-16', label: '2016 總統、立委' },
  { date: '2018-11-24', label: '2018 縣市長' },
  { date: '2020-01-11', label: '2020 總統、立委' },
  { date: '2022-11-26', label: '2022 縣市長' },
  { date: '2024-01-13', label: '2024 總統、立委' },
  { date: '2026-11-28', label: '2026 縣市長' },
];

/**
 * 重大事件（2026-12-03 使用者說加入美國、中國、日本、韓國等國家、股票經濟、太陽花、反送中、COVID-19 等重大事件分析；
 * 選了走勢圖上標時間＋事件表、美國中國日韓全球都放）。只寫發生了什麼、哪一天，不寫跟選票的因果
 */
export type BgWhere = '台灣' | '香港' | '中國' | '美國' | '日本' | '韓國' | '全球';
export const BG_EVENTS: ReadonlyArray<{ date: string; where: BgWhere; title: string }> = [
  { date: '2014-03-18', where: '台灣', title: '太陽花學運：學生占領立法院，反對服貿協議（到 4/10）' },
  { date: '2015-11-07', where: '中國', title: '馬英九、習近平在新加坡見面（馬習會）' },
  { date: '2016-05-20', where: '台灣', title: '蔡英文就任總統，中國中斷兩岸官方聯繫' },
  { date: '2016-11-08', where: '美國', title: '川普當選美國總統' },
  { date: '2017-03-10', where: '韓國', title: '朴槿惠被彈劾下台，5 月文在寅當選總統' },
  { date: '2018-03-11', where: '中國', title: '中國修憲，取消國家主席任期限制' },
  { date: '2018-07-06', where: '美國', title: '美中貿易戰：美國對中國商品加徵關稅' },
  { date: '2019-01-02', where: '中國', title: '習近平提「一國兩制台灣方案」（告台灣同胞書 40 週年談話）' },
  { date: '2019-06-09', where: '香港', title: '反送中：香港大遊行（主辦單位稱 103 萬人），反對修訂《逃犯條例》' },
  { date: '2020-01-23', where: '全球', title: 'COVID-19：武漢封城，疫情擴散到全世界（3/11 世界衛生組織宣布全球大流行）' },
  { date: '2020-06-06', where: '台灣', title: '高雄市長韓國瑜被罷免，第一位被罷免的直轄市長' },
  { date: '2020-06-30', where: '香港', title: '香港《國安法》開始實施' },
  { date: '2020-09-16', where: '日本', title: '安倍晉三辭職，菅義偉接任首相' },
  { date: '2020-11-03', where: '美國', title: '拜登當選美國總統' },
  { date: '2021-05-19', where: '台灣', title: 'COVID-19 本土疫情升溫，全國三級警戒' },
  { date: '2021-10-04', where: '日本', title: '岸田文雄接任首相' },
  { date: '2022-02-24', where: '全球', title: '俄羅斯全面入侵烏克蘭' },
  { date: '2022-05-10', where: '韓國', title: '尹錫悅就任韓國總統' },
  { date: '2022-07-08', where: '日本', title: '安倍晉三遇刺身亡' },
  { date: '2022-08-02', where: '美國', title: '美國眾議院議長裴洛西訪台，中國 8/4 起圍台軍演' },
  { date: '2022-10-23', where: '中國', title: '習近平第三次連任中共總書記' },
  { date: '2023-04-08', where: '中國', title: '中國「聯合利劍」圍台軍演' },
  { date: '2023-10-07', where: '全球', title: '以色列、哈瑪斯戰爭爆發' },
  { date: '2024-05-17', where: '台灣', title: '立法院審國會改革法案，青鳥行動在立法院外抗議（到 5/28 三讀）' },
  { date: '2024-05-23', where: '中國', title: '賴清德就職後，中國「聯合利劍-2024A」圍台軍演' },
  { date: '2024-09-05', where: '台灣', title: '民眾黨主席柯文哲因京華城案被羈押（後來被起訴）' },
  { date: '2024-10-01', where: '日本', title: '石破茂接任首相' },
  { date: '2024-11-05', where: '美國', title: '川普再次當選美國總統' },
  { date: '2024-12-03', where: '韓國', title: '尹錫悅宣布戒嚴，12/14 國會通過彈劾' },
  { date: '2025-04-02', where: '美國', title: '川普宣布「對等關稅」（台灣 32%）' },
  { date: '2025-06-03', where: '韓國', title: '李在明當選韓國總統' },
  { date: '2025-07-26', where: '台灣', title: '大罷免投票：國民黨立委罷免案 7/26 24 案、8/23 7 案，都沒通過（7/26 新竹市長高虹安罷免案也沒通過）' },
  { date: '2025-10-21', where: '日本', title: '高市早苗接任首相' },
];

/** 事件之後的下一次選舉（同一天以後；最後一次之後的是 null） */
export function nextVoteDay(date: string): { date: string; label: string; days: number } | null {
  const d = BG_VOTE_DAYS.find((v) => v.date >= date);
  if (!d) return null;
  return { ...d, days: Math.round((Date.parse(d.date) - Date.parse(date)) / 86400000) };
}

/**
 * 經濟（同上，使用者選了台股加權指數、經濟成長率、失業率）：每一個投票日一筆。
 * taiex：投票日前一個月每天收盤的平均（證交所「市場成交資訊」FMTQIK，2026-12-03 抓的）；
 * gdp：實質經濟成長率、unemp：年平均失業率（戶籍人口），主計總處 2026-12-03 查：投票前最近一整年（一月投票看前一年），
 * 2026 經濟成長率是 2026-11-27 的預測、失業率是 1～10 月平均
 */
export const BG_ECONOMY: ReadonlyArray<{ date: string; taiexMonth: string; taiex: number; gdp?: number; gdpNote?: string; unemp?: number; unempNote?: string }> = [
  { date: '2014-11-29', taiexMonth: '2014/10', taiex: 8819, gdp: 4.72, gdpNote: '2014', unemp: 3.96, unempNote: '2014' },
  { date: '2016-01-16', taiexMonth: '2015/12', taiex: 8298, gdp: 1.47, gdpNote: '2015', unemp: 3.78, unempNote: '2015' },
  { date: '2018-11-24', taiexMonth: '2018/10', taiex: 10088, gdp: 2.91, gdpNote: '2018', unemp: 3.71, unempNote: '2018' },
  { date: '2020-01-11', taiexMonth: '2019/12', taiex: 11854, gdp: 3.06, gdpNote: '2019', unemp: 3.73, unempNote: '2019' },
  { date: '2022-11-26', taiexMonth: '2022/10', taiex: 13107, gdp: 2.68, gdpNote: '2022', unemp: 3.67, unempNote: '2022' },
  { date: '2024-01-13', taiexMonth: '2023/12', taiex: 17570, gdp: 1.08, gdpNote: '2023', unemp: 3.48, unempNote: '2023' },
  { date: '2026-11-28', taiexMonth: '2026/10', taiex: 47715, gdp: 13.28, gdpNote: '2026 預測', unemp: 3.34, unempNote: '2026 1～10 月' },
];
