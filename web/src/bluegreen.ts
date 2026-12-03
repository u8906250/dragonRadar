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

const presidentRows = (d: ElectionYear): Row[] => (d.national?.cands ?? []).map(([, name, party, votes]) => ({ county: '', name, party, votes }));
const mayorRows = (d: ElectionYear): Row[] => d.counties.flatMap((c) => c.cands.map(([, name, party, votes]) => ({ county: c.name, name, party, votes })));
const partyRows = (d: SeatYear): Row[] => (d.national ?? []).map(([, party, votes]) => ({ county: '', name: party, party, votes }));

export const BG_ELECTIONS: ReadonlyArray<{ key: string; label: string; load: () => Promise<Row[]> }> = [
  { key: 'mayor-2014', label: '2014 縣市長', load: () => import('./election-2014').then((m) => mayorRows(m.ELECTION)) },
  { key: 'president-2016', label: '2016 總統', load: () => import('./election-2016').then((m) => presidentRows(m.ELECTION)) },
  { key: 'party-2016', label: '2016 立委政黨票', load: () => import('./election-party-2016').then((m) => partyRows(m.SEATS)) },
  { key: 'mayor-2018', label: '2018 縣市長', load: () => import('./election-2018').then((m) => mayorRows(m.ELECTION)) },
  { key: 'president-2020', label: '2020 總統', load: () => import('./election-2020').then((m) => presidentRows(m.ELECTION)) },
  { key: 'party-2020', label: '2020 立委政黨票', load: () => import('./election-party-2020').then((m) => partyRows(m.SEATS)) },
  { key: 'mayor-2022', label: '2022 縣市長', load: () => import('./election-2022').then((m) => mayorRows(m.ELECTION)) },
  { key: 'president-2024', label: '2024 總統', load: () => import('./election-2024').then((m) => presidentRows(m.ELECTION)) },
  { key: 'party-2024', label: '2024 立委政黨票', load: () => import('./election-party-2024').then((m) => partyRows(m.SEATS)) },
  { key: 'mayor-2026', label: '2026 縣市長', load: () => import('./election-2026').then((m) => mayorRows(m.ELECTION)) },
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

let loaded: Promise<BlueGreen[]> | null = null;
/** 每次選舉的結果（第一次按「藍綠分析」才載入那幾年的資料） */
export function loadBlueGreen(): Promise<BlueGreen[]> {
  loaded ??= Promise.all(BG_ELECTIONS.map((e) => e.load().then((rows) => tally(e.key, e.label, rows))));
  loaded.catch(() => (loaded = null));
  return loaded;
}
