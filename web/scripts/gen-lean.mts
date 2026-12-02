/**
 * 政黨雷達「藍綠」的資料（2026-12-01 使用者說針對台北新北特別藍或綠的里做分析，做進政黨雷達）：
 * 從 web/src/election-年.ts、election-年-li.ts 取臺北市、新北市各里歷屆總統、市長選舉民進黨、國民黨候選人的得票，
 * 寫成 web/src/election-lean.ts。在 web/ 下跑：npx vite-node scripts/gen-lean.mts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
/** 2012 年以後的總統、市長（2012 年起臺北市、新北市的里代碼對得上現在的） */
const ELECTIONS: Array<{ year: number; kind: 'president' | 'mayor' }> = [
  { year: 2012, kind: 'president' },
  { year: 2014, kind: 'mayor' },
  { year: 2016, kind: 'president' },
  { year: 2018, kind: 'mayor' },
  { year: 2020, kind: 'president' },
  { year: 2022, kind: 'mayor' },
  { year: 2024, kind: 'president' },
  { year: 2026, kind: 'mayor' },
];
const CITIES: Record<string, string> = { '63000': '臺北市', '65000': '新北市' };
const DPP = '民主進步黨';
const KMT = '中國國民黨';

type Cand = [number, string, string, number];
const cities: Record<string, { name: string; elections: Array<{ green: string; blue: string; votes: [number, number, number]; top2: boolean; third: [string, number] | null } | null> }> = {};
const villages: Record<string, number[]> = {};
/** 鄉鎮市區的名稱（照 2024 總統的） */
const towns: Record<string, string> = {};
for (const [i, e] of ELECTIONS.entries()) {
  const { ELECTION } = await import(`${SRC}election-${e.year}.ts`);
  const { VILLAGE_VOTES } = (await import(`${SRC}election-${e.year}-li.ts`)) as { VILLAGE_VOTES: Record<string, number[]> };
  for (const [code, name] of Object.entries(CITIES)) {
    const city = (cities[code] ??= { name, elections: ELECTIONS.map(() => null) });
    const c = (ELECTION.counties as Array<{ name: string; cands: Cand[]; towns: Array<{ code: string; name: string }> }>).find((x) => x.name === name);
    if (c && e.year === 2024) for (const t of c.towns) towns[t.code] = t.name;
    const di = c ? c.cands.findIndex((x) => x[2] === DPP) : -1;
    const ki = c ? c.cands.findIndex((x) => x[2] === KMT) : -1;
    // 那一次沒有民進黨或國民黨的候選人（2014 臺北市長民進黨沒推人）：這一次不算
    if (!c || di < 0 || ki < 0) continue;
    const total = c.cands.reduce((a, x) => a + x[3], 0);
    const top2 = [...c.cands].sort((a, b) => b[3] - a[3]).slice(0, 2).every((x) => x[2] === DPP || x[2] === KMT);
    // 綠、藍以外得票最多的候選人（2022 臺北市長黃珊珊）
    const other = c.cands.filter((x) => x[2] !== DPP && x[2] !== KMT).sort((a, b) => b[3] - a[3])[0];
    city.elections[i] = { green: c.cands[di][1], blue: c.cands[ki][1], votes: [c.cands[di][3], c.cands[ki][3], total], top2, third: other ? [other[1], other[3]] : null };
    for (const [vcode, v] of Object.entries(VILLAGE_VOTES)) {
      if (!vcode.startsWith(code)) continue;
      const t = v.reduce((a, b) => a + b, 0);
      if (t <= 0) continue;
      const row = (villages[vcode] ??= ELECTIONS.flatMap(() => [-1, -1, -1]));
      row.splice(i * 3, 3, v[di], v[ki], t);
    }
  }
}
/**
 * 各里的背景（「為什麼這麼藍或綠」，使用者選的）：內政部、財政部的開放資料（政府資料開放授權條款第 1 版），
 * 先下載到 web/scripts/.election/why/（只留臺北市、新北市）。用 2025 年底的里界（跟選舉的里代碼一樣）：
 * - age_11412_tp_ntpc.csv：內政部戶政司「村里戶數、單一年齡人口」2025 年 12 月（data.gov.tw 77132）
 * - edu_114_tp_ntpc.csv：內政部「各村里教育程度資料」114 年底，15 歲以上（data.gov.tw 8409）
 * - income_112_taipei.csv、income_112_newtaipei.csv：財政部財政資訊中心「綜稅綜合所得總額各縣市鄉鎮村里統計分析表」112 年度（data.gov.tw 17983、17975）
 * - indig_11412_tp_ntpc.csv：內政部「現住人口數按性別及原住民身分分」2025 年 12 月（data.gov.tw 77145）
 */
const WHY = fileURLToPath(new URL('./.election/why/', import.meta.url));
/** 內政部、財政部的檔案用私用區的字寫「磘」「獇」 */
const fixName = (s: string): string => s.replace(/\u{FFFA8}/gu, '磘').replace(/\u{FFFB5}/gu, '獇').replace(/^\uFEFF/, '').trim();
const csv = (file: string): string[][] =>
  readFileSync(`${WHY}${file}`, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(',').map((x) => fixName(x.replace(/^"|"$/g, ''))));
const why: Record<string, { pop: number; old: number; young: number; uni: number | null; income: number | null; indig: number | null }> = {};
const byName = new Map<string, string>();
{
  const [head, ...rows] = csv('age_11412_tp_ntpc.csv');
  const col = (name: string): number => head.indexOf(name);
  for (const r of rows) {
    const code = r[col('區域別代碼')];
    const pop = Number(r[col('人口數')]);
    let old = 0;
    let young = 0;
    for (let a = 0; a <= 100; a++) {
      const label = a === 100 ? '100歲以上' : `${a}歲`;
      const n = Number(r[col(`${label}-男`)]) + Number(r[col(`${label}-女`)]);
      if (a >= 65) old += n;
      if (a >= 20 && a <= 39) young += n;
    }
    why[code] = { pop, old: pop ? old / pop : 0, young: pop ? young / pop : 0, uni: null, income: null, indig: null };
    byName.set(`${r[col('區域別')]}${r[col('村里')]}`, code);
  }
}
{
  // 兩列標頭：第 1 列英文、第 2 列中文；大學以上＝博士、碩士（畢業、肄業）＋大學畢業
  const [, head, ...rows] = csv('edu_114_tp_ntpc.csv');
  const sum = (r: string[], names: string[]): number => names.reduce((a, n) => a + Number(r[head.indexOf(`${n}_男`)]) + Number(r[head.indexOf(`${n}_女`)]), 0);
  for (const r of rows) {
    const w = why[r[head.indexOf('區域別代碼')]];
    const total = Number(r[head.indexOf('總計')]);
    if (w && total > 0) w.uni = sum(r, ['博畢', '博肄', '碩畢', '碩肄', '大畢']) / total;
  }
}
for (const file of ['income_112_taipei.csv', 'income_112_newtaipei.csv']) {
  // 沒有代碼，照「縣市區＋里名」對；中位數是每個納稅單位的綜合所得，千元
  const [head, ...rows] = csv(file);
  for (const r of rows) {
    const code = byName.get(`${r[head.indexOf('縣市別')]}${r[head.indexOf('村里')]}`);
    if (code && why[code]) why[code].income = Number(r[head.indexOf('中位數')]);
  }
}
{
  // 原住民＝總計 − 非原住民（男、女）
  const [head, ...rows] = csv('indig_11412_tp_ntpc.csv');
  for (const r of rows) {
    const w = why[r[head.indexOf('區域別代碼')]];
    const total = Number(r[head.indexOf('總計')]);
    if (w && total > 0) w.indig = (total - Number(r[head.indexOf('非原住民人口數_男')]) - Number(r[head.indexOf('非原住民人口數_女')])) / total;
  }
}
const permille = (x: number | null): number => (x === null ? -1 : Math.round(x * 1000));

/**
 * 各里的投票率（2026-12-02 使用者說加年齡＋投票率的分析，選了 2026 市長跟 2022 比）：中選會「選舉概況表」的選舉人數、投票數，
 * 先用 scripts/fetch-turnout.py 下載到 .election/年/json/。中選會的里 → 內政部代碼照 gen-election.py：區代碼加里代碼後 3 碼，
 * 有效票要跟那一次的得票加起來一樣；對不上的在同一區找有效票一樣的里
 */
const TURNOUT: Array<{ year: number; theme: string }> = [
  { year: 2022, theme: '05cc7b904c7a30cc7c88d5b10898c98e' },
  { year: 2026, theme: '30c6d409ffd4adbb8c006ce93b1527a1' },
];
const turnout: Record<string, number[]> = {};
/** 全市 [2022 選舉人數, 2022 投票數, 2026 選舉人數, 2026 投票數]（全部的里，包括對不上現在里代碼的） */
const cityTurnout: Record<string, number[]> = {};
const missed: string[] = [];
for (const [k, t] of TURNOUT.entries()) {
  const i = ELECTIONS.findIndex((e) => e.year === t.year);
  for (const city of Object.keys(CITIES)) {
    const file = fileURLToPath(new URL(`./.election/${t.year}/json/${t.theme}-profiles-L-${city}.json`, import.meta.url));
    const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Array<{ dept_code: string; li_code: string; tbox_no: string; area_name: string; valid_ticket: number; vote_ticket: number; votable_population: number }>>;
    const taken = new Set<string>();
    const rows = Object.values(data)
      .flat()
      .filter((r) => r.li_code !== '0000' && r.tbox_no === '0000');
    const total = (cityTurnout[city] ??= [0, 0, 0, 0]);
    for (const r of rows) {
      total[k * 2] += r.votable_population;
      total[k * 2 + 1] += r.vote_ticket;
    }
    const valid = (code: string): number => villages[code]?.[i * 3 + 2] ?? -1;
    const put = (code: string, r: (typeof rows)[number]): void => {
      taken.add(code);
      const row = (turnout[code] ??= TURNOUT.flatMap(() => [-1, -1]));
      row.splice(k * 2, 2, r.votable_population, r.vote_ticket);
    };
    const later: typeof rows = [];
    for (const r of rows) {
      const code = `${city}${r.dept_code}${r.li_code.slice(-3)}`;
      if (valid(code) === r.valid_ticket && !taken.has(code)) put(code, r);
      else later.push(r);
    }
    for (const r of later) {
      const town = `${city}${r.dept_code}`;
      const hit = Object.keys(villages).filter((c) => c.startsWith(town) && !taken.has(c) && valid(c) === r.valid_ticket);
      if (hit.length === 1) put(hit[0], r);
      else missed.push(`${t.year} ${town} ${r.area_name}`);
    }
  }
}

const codes = Object.keys(villages).sort();
writeFileSync(
  `${SRC}election-lean.ts`,
  `/**
 * 政黨雷達「藍綠」（2026-12-01 使用者說針對台北新北特別藍或綠的里做分析，做進政黨雷達）：臺北市、新北市各里
 * 2012～2026 總統、市長選舉民進黨（綠）、國民黨（藍）候選人的得票和那一里的有效票。資料：中選會選舉資料庫。
 * 由 web/scripts/gen-lean.mts 產生，不要手改。
 */

/** 哪幾次選舉（舊到新） */
export const LEAN_ELECTIONS: ReadonlyArray<{ year: number; kind: 'president' | 'mayor' }> = ${JSON.stringify(ELECTIONS)};
/**
 * 兩個市每一次的候選人和全市得票 [綠, 藍, 有效票]；top2 是綠、藍是全市前兩名（2018 臺北市長民進黨第三，不算正面對決）；
 * third 是綠、藍以外得票最多的候選人 [名字, 票數]（沒有是 null）；那一次沒有綠或藍的候選人是 null
 */
export const LEAN_CITIES: Record<string, { name: string; elections: Array<{ green: string; blue: string; votes: [number, number, number]; top2: boolean; third: [string, number] | null } | null> }> = ${JSON.stringify(cities)};
/** 鄉鎮市區的名稱（代碼 8 碼） */
export const LEAN_TOWNS: Record<string, string> = ${JSON.stringify(towns)};
/** 各里（內政部村里代碼）每一次的 [綠, 藍, 有效票] 接成一列；那一次對不上這一里（改名、合併）是 -1 */
export const LEAN_VOTES: Record<string, number[]> = {${codes.map((c) => `"${c}":[${villages[c].join(',')}]`).join(',\n')}};
/** 全市市長選舉的 [2022 選舉人數, 2022 投票數, 2026 選舉人數, 2026 投票數]（中選會選舉概況表各里加起來） */
export const LEAN_CITY_TURNOUT: Record<string, number[]> = ${JSON.stringify(cityTurnout)};
/** 各里的 [2022 選舉人數, 2022 投票數, 2026 選舉人數, 2026 投票數]（市長選舉，中選會選舉概況表）；對不上是 -1 */
export const LEAN_TURNOUT: Record<string, number[]> = {${codes
    .filter((c) => turnout[c])
    .map((c) => `"${c}":[${turnout[c].join(',')}]`)
    .join(',\n')}};
/**
 * 各里的背景：[戶籍人口, 65 歲以上‰, 20～39 歲‰, 大學以上‰（15 歲以上）, 綜合所得中位數（千元，每個納稅單位）, 原住民‰]，沒有是 -1。
 * 人口、年齡、原住民是 2025 年 12 月底，教育程度是 2025 年底，所得是 112 年度（2023 年）
 */
export const LEAN_WHY: Record<string, number[]> = {${codes
    .filter((c) => why[c])
    .map((c) => {
      const w = why[c];
      return `"${c}":[${w.pop},${permille(w.old)},${permille(w.young)},${permille(w.uni)},${w.income ?? -1},${permille(w.indig)}]`;
    })
    .join(',\n')}};
`,
);
console.log('背景對到', codes.filter((c) => why[c]).length, '所得', codes.filter((c) => why[c]?.income !== null && why[c]).length, '教育', codes.filter((c) => why[c]?.uni !== null && why[c]).length, '沒對到', codes.filter((c) => !why[c]).join(' '));
console.log('投票率對到', codes.filter((c) => turnout[c]).length, '沒對到', missed.length, missed.slice(0, 20).join('、'));
console.log('里', codes.length, Object.values(cities).map((c) => `${c.name} ${c.elections.map((e) => (e ? (e.top2 ? 'Y' : 'n') : '-')).join('')}`).join('; '));
