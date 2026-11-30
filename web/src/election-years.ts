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
