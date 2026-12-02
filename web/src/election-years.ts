/**
 * 政黨雷達的年份卷軸（左上角，由下往上）：id 是那一格資料檔的年（election-年.ts），label 是卷軸上寫的。
 * 2014 年起直轄市長、縣市長同一天選；以前分開選，一格合兩次（2009/10 是 2009 縣市長＋2010 直轄市長），1994 只有臺北市、高雄市
 * （v1.868 使用者說中選會資料庫有的都放上去）。總統選舉 1996～2024 照年份穿插在同一個卷軸（v1.873 使用者說的，president；
 * v1.874 卷軸上不寫「總統」；v1.875 使用者說總統分開卷軸、可以切換，main.ts 照 president 分成兩個卷軸）。
 * 卷軸一開始就要畫，所以跟資料分開，很小
 */
export const ELECTION_STOPS: ReadonlyArray<{ id: number; label: string; president?: boolean }> = [
  { id: 1994, label: '1994' },
  { id: 1996, label: '1996', president: true },
  { id: 1998, label: '1997/98' },
  { id: 2000, label: '2000', president: true },
  { id: 2002, label: '2001/02' },
  { id: 2004, label: '2004', president: true },
  { id: 2006, label: '2005/06' },
  { id: 2008, label: '2008', president: true },
  { id: 2010, label: '2009/10' },
  { id: 2012, label: '2012', president: true },
  { id: 2014, label: '2014' },
  { id: 2016, label: '2016', president: true },
  { id: 2018, label: '2018' },
  { id: 2020, label: '2020', president: true },
  { id: 2022, label: '2022' },
  { id: 2024, label: '2024', president: true },
  { id: 2026, label: '2026' },
];

/** 有村里得票的格（v1.876 使用者說先做總統跟 2014 以後的縣市長；2026 是 11/30 中選會選舉資料庫放上去後加的） */
export const VILLAGE_YEARS: ReadonlySet<number> = new Set([1996, 2000, 2004, 2008, 2012, 2014, 2016, 2018, 2020, 2022, 2024, 2026]);

/**
 * 政黨雷達的選舉種類（v1.900 使用者說加市議員、立委）：左上角「縣市長｜議員／總統｜立委」切換卷軸，立委下面再分「區域｜政黨票」
 */
export type ElectionKind = 'mayor' | 'council' | 'president' | 'legis' | 'party';
/** 議員：直轄市議員＋縣市議員（區域）。跟縣市長一樣 2014 年起同一天選，以前一格合兩次；有到里的資料的才放（2002 起，使用者選的） */
const COUNCIL_STOPS = [
  { id: 2002, label: '2002' },
  { id: 2006, label: '2005/06' },
  { id: 2010, label: '2009/10' },
  { id: 2014, label: '2014' },
  { id: 2018, label: '2018' },
  { id: 2022, label: '2022' },
  { id: 2026, label: '2026' },
];
/** 立委：2008 年起單一選區（有到里的資料，使用者選的）；區域、政黨票同一個卷軸 */
const LEGIS_STOPS = [2008, 2012, 2016, 2020, 2024].map((id) => ({ id, label: String(id) }));
/** 每種選舉的卷軸（由舊到新） */
export const STOPS_OF: Record<ElectionKind, ReadonlyArray<{ id: number; label: string }>> = {
  mayor: ELECTION_STOPS.filter((s) => !s.president),
  president: ELECTION_STOPS.filter((s) => s.president),
  council: COUNCIL_STOPS,
  legis: LEGIS_STOPS,
  party: LEGIS_STOPS,
};
/** 每種選舉有村里得票的格 */
export const VILLAGES_OF: Record<ElectionKind, ReadonlySet<number>> = {
  mayor: new Set([...VILLAGE_YEARS].filter((y) => !ELECTION_STOPS.find((s) => s.id === y)?.president)),
  president: new Set([...VILLAGE_YEARS].filter((y) => ELECTION_STOPS.find((s) => s.id === y)?.president)),
  council: new Set(COUNCIL_STOPS.map((s) => s.id)),
  legis: new Set(LEGIS_STOPS.map((s) => s.id)),
  party: new Set(LEGIS_STOPS.map((s) => s.id)),
};

/**
 * 藍綠（2026-12-01 使用者說針對台北新北特別藍或綠的里做分析，做進政黨雷達）：卷軸上面「藍綠」切過去，兩種看法（lean.ts 算；
 * v1.912 使用者說三種不容易懂，選了減成兩種）。放這裡是因為按鈕一開始就要畫，資料（election-lean.ts）切過去才載入
 */
export type LeanMode = 'deep' | 'shift' | 'turnout';
export const LEAN_MODES: ReadonlyArray<{ key: LeanMode; label: string }> = [
  { key: 'deep', label: '藍綠地圖' },
  { key: 'shift', label: '2026 轉向' },
  // 2026-12-02 使用者說加年齡＋投票率的分析，選了多一個投票率地圖（2026 市長跟 2022 比）
  { key: 'turnout', label: '投票率' },
];
export const isLeanMode = (v: unknown): v is LeanMode => LEAN_MODES.some((m) => m.key === v);
