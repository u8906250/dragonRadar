/**
 * 雷達上的搜尋框：v1.785 全螢幕雷達的搜尋地址（右上的放大鏡）；2026-12-05 使用者說把清單「＋回報」旁邊的搜尋整合進來、預設打開
 * （選了點放大鏡可以收起來，記住）。一般雷達、全螢幕都有：
 * - 打字就篩雷達和清單（跟以前清單的搜尋一樣，不連網），下拉列雷達上符合的前幾筆，點了選到那一筆
 * - 地點：網頁裡就有的縣市、鄉鎮市區、地標邊打邊列（places-tw、pois-tw、pois-chiangmai，不連網）；伺服器查的（Photon、Nominatim，台灣；國外的要寫完整的地址）
 *   加上台派雷達上的店家（2026-12-31）；要點「查地址、地名」，或雷達上沒有符合的時候按 Enter 才查（Nominatim 的使用規範不能邊打邊查）。
 *   點一個地點雷達飛過去、插一根針，篩選清掉，框裡寫那個地點的名字
 * - 你在汪星、Kepler-22b：只篩，不查地點
 */
import { searchPlaces, type PlaceHit } from './api';
import { haversineKm, type LatLng } from './geo';

export type FoundPlace = PlaceHit;

/** 網頁裡就有的最多列幾筆、全部最多幾筆 */
const LOCAL_MAX = 3;
const ALL_MAX = 8;
/** 伺服器查到的台派雷達店家（worker 的 geo-search.ts 寫的種類） */
const STORE_KIND = '台派店家';
/** 同名、這麼近就當成同一個 */
const SAME_KM = 0.5;

/** pois-tw 的種類 */
const POI_KIND: Record<string, string> = {
  lpark: '公園',
  park: '公園',
  es: '國小',
  jh: '國中',
  hs: '高中職',
  school: '大學',
  culture: '文化',
  historic: '古蹟',
  temple: '寺廟',
  airport: '機場',
  attraction: '景點',
  fun: '遊樂園',
  gov: '政府',
  stadium: '體育場',
};

export interface LocalData {
  counties: ReadonlyArray<readonly [string, number, number]>;
  towns: ReadonlyArray<readonly [string, number, number, string]>;
  pois: ReadonlyArray<readonly [string, number, number, string, number]>;
}

/** 清邁地標的其他說法（2026-12-23）：英文、別的中文譯名也找得到（地標寫「帕邢寺」，很多人打「帕辛寺」） */
export const CM_ALIASES: Record<string, string[]> = {
  帕邢寺: ['帕辛寺', '帕辛哈寺', 'Wat Phra Singh'],
  柴迪隆寺: ['契迪龍寺', '聖隆骨寺', '大佛塔', 'Wat Chedi Luang'],
  '素帖寺（雙龍寺）': ['素帖山雙龍寺', '雙龍寺', 'Wat Phra That Doi Suthep'],
  素帖山: ['Doi Suthep'],
  'MAYA 購物中心': ['Maya', 'Maya 百貨', 'Maya 商場', 'Maya Lifestyle Shopping Center'],
  清曼寺: ['Wat Chiang Man'],
  松德寺: ['Wat Suan Dok'],
  柴尤寺: ['七塔寺', 'Wat Chet Yot', 'Wat Jed Yod'],
  帕拉寺: ['Wat Pha Lat', 'Wat Palad'],
  羅摩利寺: ['洛莫利寺', 'Wat Lok Moli'],
  布帕蘭寺: ['Wat Buppharam'],
  潘道寺: ['Wat Phan Tao'],
  悟孟寺: ['烏蒙寺', 'Wat Umong', 'Wat U Mong'],
  銀廟: ['素攀寺', '銀寺', 'Wat Sri Suphan', 'Silver Temple'],
  塔佩門: ['塔佩門', '他佩門', 'Tha Phae Gate', 'Thapae Gate'],
  清邁門: ['Chiang Mai Gate'],
  清邁門市場: ['Chiang Mai Gate Market'],
  瓦洛洛市場: ['Warorot Market', '龍眼市場'],
  清邁夜市: ['長康路夜市', 'Night Bazaar'],
  週日夜市: ['周日夜市', '塔佩路夜市', '週日步行街', 'Sunday Walking Street', 'Sunday Night Market'],
  週六夜市: ['周六夜市', '週六步行街', 'Saturday Walking Street', 'Wua Lai'],
  三王紀念碑: ['三王紀念像', '三王像', 'Three Kings Monument'],
  蒲屏皇宮: ['蒲屏宮', 'Bhubing Palace', 'Bhuping Palace'],
  清邁動物園: ['Chiang Mai Zoo'],
  清邁夜間動物園: ['Night Safari'],
  清邁大學: ['Chiang Mai University', 'CMU'],
  '真心市集 Jing Jai': ['JJ Market', 'Jing Jai Market'],
  鐵橋: ['Iron Bridge'],
  清邁機場: ['CNX', 'Chiang Mai Airport'],
  '皇家花園（Rajapruek）': ['拉查帕皇家花園', 'Royal Park Rajapruek'],
};

/** 機場的正式名稱、別的說法、代碼（2026-12-23 使用者說機場也要標） */
export const AIRPORT_ALIASES: Record<string, string[]> = {
  桃園機場: ['桃園國際機場', '臺灣桃園國際機場', 'TPE', 'Taoyuan Airport'],
  松山機場: ['臺北松山機場', '臺北機場', 'TSA', 'Songshan Airport'],
  高雄機場: ['高雄國際機場', '小港機場', 'KHH', 'Kaohsiung Airport'],
  臺中機場: ['臺中國際機場', '清泉崗機場', 'RMQ', 'Taichung Airport'],
  臺南機場: ['臺南航空站', 'TNN', 'Tainan Airport'],
  嘉義機場: ['水上機場', '嘉義航空站', 'CYI'],
  花蓮機場: ['花蓮航空站', 'HUN', 'Hualien Airport'],
  臺東機場: ['豐年機場', '臺東航空站', 'TTT'],
  恆春機場: ['恆春航空站'],
  澎湖機場: ['馬公機場', 'MZG'],
  金門機場: ['尚義機場', '金門尚義機場', 'KNH'],
  南竿機場: ['馬祖南竿機場', '馬祖機場', 'LZN'],
  北竿機場: ['馬祖北竿機場', '馬祖機場', 'MFK'],
  綠島機場: ['GNI'],
  蘭嶼機場: ['KYD'],
  七美機場: ['CMJ'],
  望安機場: ['WOT'],
};

/** 比對用：台→臺、全形英數轉半形、拿掉空白、英文小寫 */
export const fold = (s: string): string =>
  s
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/台/g, '臺')
    .replace(/[\s　]+/g, '')
    .toLowerCase();

/** 地標外框的公頃 → 飛過去的範圍：看得到整個 */
const poiKm = (ha: number): number => Math.min(5, Math.max(0.3, (Math.sqrt(Math.max(0, ha)) / 10) * 0.75));

/**
 * 網頁裡就有的：名字一樣的最先，再來是開頭一樣的，再來是名字裡有（打兩個字以上才算）；
 * 一樣的先縣市、再鄉鎮市區、再地標（打「大安」先列大安區），同一種照離畫面中間的遠近。
 * 地標寫它在哪個縣市（照最近的鄉鎮市區中心，40 公里內）
 */
export function localMatches(q: string, d: LocalData, near: LatLng | null, max = LOCAL_MAX): FoundPlace[] {
  const k = fold(q);
  if (!k) return [];
  const cands: Array<{ hit: FoundPlace; rank: number; tier: number; d: number }> = [];
  const consider = (names: string[], tier: number, hit: FoundPlace): void => {
    let rank = 3;
    for (const name of names) {
      const n = fold(name);
      rank = Math.min(rank, n === k ? 0 : n.startsWith(k) ? 1 : k.length >= 2 && n.includes(k) ? 2 : 3);
    }
    if (rank < 3) cands.push({ hit, rank, tier, d: near ? haversineKm(near, hit) : 0 });
  };
  for (const [name, lat, lng] of d.counties) consider([name], 0, { name, area: '', kind: '縣市', lat, lng, km: name.endsWith('縣') ? 30 : 15 });
  for (const [name, lat, lng, county] of d.towns) consider([name, `${county}${name}`], 1, { name, area: county, kind: county === '泰國' ? '城市' : '鄉鎮市區', lat, lng, km: 4 });
  for (const [name, lat, lng, kind, ha] of d.pois) consider([name, ...((kind === 'airport' ? AIRPORT_ALIASES[name] : undefined) ?? (lat < 20 ? CM_ALIASES[name] : undefined) ?? [])], 2, { name, area: '', kind: POI_KIND[kind] ?? '', lat, lng, km: poiKm(ha) });
  cands.sort((a, b) => a.rank - b.rank || a.tier - b.tier || a.d - b.d);
  const out = cands.slice(0, max).map((c) => c.hit);
  for (const h of out) if (!h.area && h.kind !== '縣市') h.area = countyNear(h, d.towns);
  return out;
}

function countyNear(p: LatLng, towns: LocalData['towns']): string {
  let best = '';
  let bd = 40;
  for (const t of towns) {
    const dk = haversineKm(p, { lat: t[1], lng: t[2] });
    if (dk < bd) {
      bd = dk;
      best = t[3];
    }
  }
  return best;
}

/** 網頁裡的先、伺服器的接著；同名、SAME_KM 內的只留一筆 */
export function mergeHits(local: FoundPlace[], server: FoundPlace[]): FoundPlace[] {
  const out: FoundPlace[] = [];
  for (const h of [...local, ...server]) {
    if (out.some((o) => fold(o.name) === fold(h.name) && haversineKm(o, h) < SAME_KM)) continue;
    out.push(h);
    if (out.length >= ALL_MAX) break;
  }
  return out;
}

/** 下拉列的雷達上符合的一筆 */
export interface FindMatch {
  id: number;
  title: string;
  /** 類型、距離 */
  sub: string;
}

export interface FindHooks {
  /** 畫面中間（排遠近用） */
  center(): LatLng;
  /** 飛過去、插針 */
  go(p: FoundPlace): void;
  /** 拿掉針 */
  clear(): void;
  /** 篩雷達和清單（空的是不篩） */
  filter(q: string): void;
  /** 篩完符合的前幾筆（近的先）和總共幾筆 */
  matches(max: number): { list: FindMatch[]; total: number };
  /** 選到雷達上的這一筆 */
  pick(id: number): void;
  /** 能不能用（火箭飛行中不能） */
  usable(): boolean;
  /** 查不查地點（你在地球才查） */
  canPlace(): boolean;
}

/** 下拉最多列幾筆雷達上符合的 */
const ITEM_MAX = 5;
/** 打字停一下再篩，免得每個字都重畫 */
const TYPE_MS = 150;
const LS_OPEN = 'dr.findOpen';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
let hooks: FindHooks | null = null;
/** 剛選了地點：框裡寫的是地點的名字，不拿來篩 */
let placeName: string | null = null;
/** 伺服器查過的字和結果（網頁裡就有的排前面）；字改了就不算 */
let placeFor: string | null = null;
let placeHits: FoundPlace[] = [];
/** 查到一半又查了、字改了：舊的結果不用 */
let seq = 0;
let typeTimer = 0;
let local: LocalData | null = null;

const readOpen = (): boolean => {
  try {
    return localStorage.getItem(LS_OPEN) !== '0';
  } catch {
    return true;
  }
};
let open = readOpen();

/** 篩選用的字：剛選了地點時是空的 */
export function findFilterText(): string {
  return placeName !== null ? '' : el<HTMLInputElement>('find-input').value;
}

/** 框裡的字換成這個（篩選由呼叫的人處理）：關鍵字按鈕、換雷達、選到不符合的那一則 */
export function setFindText(v: string): void {
  const input = el<HTMLInputElement>('find-input');
  window.clearTimeout(typeTimer);
  seq++;
  placeName = placeFor = null;
  placeHits = [];
  input.value = v;
  el('find-clear').hidden = v === '';
  setStatus('');
  setDrop(false);
  syncBtn();
}

/** 能不能用變了（火箭起飛、降落）：放大鏡、框跟著藏 */
export function syncFind(): void {
  const usable = hooks?.usable() ?? false;
  const btn = el<HTMLButtonElement>('find-btn');
  btn.hidden = !usable;
  el('find-box').hidden = !usable || !open;
  syncBtn();
}

function syncBtn(): void {
  const btn = el<HTMLButtonElement>('find-btn');
  btn.setAttribute('aria-expanded', String(open));
  // 收起來、還在篩：放大鏡標成選了，提醒還在篩
  btn.classList.toggle('on', !open && findFilterText().trim() !== '');
}

function setStatus(text: string): void {
  const status = el('find-status');
  status.textContent = text;
  status.hidden = text === '';
}

function setDrop(on: boolean): void {
  el('find-box').classList.toggle('drop', on);
}

/** 清邁（2026-12-23 清邁有地標了）：找得到城市，地標旁邊寫「泰國」 */
export const CHIANG_MAI = ['清邁', 18.7883, 98.9853, '泰國'] as const;
let localData: Promise<LocalData> | null = null;
/** 縣市、鄉鎮市區、地標（約 100 KB）：點搜尋框、打字時才載入 */
export function loadLocal(): Promise<LocalData> {
  localData ??= Promise.all([import('./places-tw'), import('./pois-tw'), import('./pois-chiangmai')])
    .then(([pl, po, cm]) => (local = { counties: pl.TW_COUNTIES, towns: [...pl.TW_TOWNS, CHIANG_MAI], pois: [...po.TW_POIS, ...cm.CHIANG_MAI_POIS] }))
    .catch(() => {
      localData = null;
      return { counties: [], towns: [], pois: [] };
    });
  return localData;
}

const li = (child: HTMLElement): HTMLLIElement => {
  const x = document.createElement('li');
  x.appendChild(child);
  return x;
};
function headRow(text: string): HTMLLIElement {
  const x = document.createElement('li');
  x.className = 'find-head';
  x.textContent = text;
  return x;
}
function hitRow(title: string, sub: string, onPick: () => void, cls = ''): HTMLLIElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `find-hit${cls ? ` ${cls}` : ''}`;
  const name = document.createElement('b');
  name.textContent = title;
  b.appendChild(name);
  if (sub) {
    const s = document.createElement('span');
    s.textContent = sub;
    b.appendChild(s);
  }
  b.addEventListener('click', onPick);
  return li(b);
}

/** 下拉：雷達上符合的、地點（網頁裡就有的、伺服器查的）、「查地址、地名」 */
function renderDrop(): void {
  const h = hooks;
  const list = el<HTMLUListElement>('find-results');
  const q = el<HTMLInputElement>('find-input').value.trim();
  if (!h || !q || placeName !== null) {
    list.replaceChildren();
    return;
  }
  const rows: HTMLLIElement[] = [];
  const m = h.matches(ITEM_MAX);
  if (m.total > 0) {
    rows.push(headRow(`符合的（${m.total}）`));
    for (const x of m.list) rows.push(hitRow(x.title, x.sub, () => pickItem(x.id)));
  }
  if (h.canPlace()) {
    const searched = placeFor === q;
    // 在台派雷達上：上面「符合的」已經有的店家不重複列
    const listed = new Set(m.list.map((x) => fold(x.title)));
    const places = (searched ? placeHits : local ? localMatches(q, local, h.center()) : []).filter((p) => p.kind !== STORE_KIND || !listed.has(fold(p.name)));
    if (places.length > 0) rows.push(headRow('地點'));
    for (const p of places) rows.push(hitRow(p.name, [p.kind, p.area].filter(Boolean).join(' · '), () => goPlace(p)));
    if (!searched) rows.push(hitRow(`查地址、地名「${q}」`, '', () => searchPlace(q), 'find-ask'));
  }
  list.replaceChildren(...rows);
}

function pickItem(id: number): void {
  setDrop(false);
  el('find-input').blur();
  hooks?.pick(id);
}

function goPlace(p: FoundPlace): void {
  const input = el<HTMLInputElement>('find-input');
  window.clearTimeout(typeTimer);
  seq++;
  placeName = p.name;
  input.value = p.name;
  el('find-clear').hidden = false;
  setStatus('');
  setDrop(false);
  input.blur();
  hooks?.filter('');
  hooks?.go(p);
  syncBtn();
}

function searchPlace(q: string): void {
  const h = hooks;
  if (!h) return;
  const my = ++seq;
  const near = h.center();
  setStatus('搜尋中…');
  setDrop(true);
  void (async () => {
    const lo = localMatches(q, await loadLocal(), near);
    if (my !== seq) return;
    const r = await searchPlaces(q, near);
    if (my !== seq) return;
    placeFor = q;
    placeHits = mergeHits(lo, r.ok ? r.data : []);
    renderDrop();
    if (!r.ok) setStatus(placeHits.length > 0 ? `${r.message}，只列出網頁裡就有的` : r.message);
    else setStatus(placeHits.length > 0 ? '' : `找不到「${q}」這個地點。可以換個寫法，例如加上縣市、寫完整的路名`);
  })();
}

export function wireFind(h: FindHooks): void {
  hooks = h;
  const btn = el<HTMLButtonElement>('find-btn');
  const box = el<HTMLDivElement>('find-box');
  const form = el<HTMLFormElement>('find-form');
  const input = el<HTMLInputElement>('find-input');
  const clearBtn = el<HTMLButtonElement>('find-clear');
  const filterNow = (): void => {
    window.clearTimeout(typeTimer);
    h.filter(findFilterText());
  };
  // 放大鏡：收起來、打開（記住）；打開時游標放進框裡
  btn.addEventListener('click', () => {
    open = box.hidden;
    try {
      localStorage.setItem(LS_OPEN, open ? '1' : '0');
    } catch {
      /* 存不了就算了 */
    }
    syncFind();
    if (open) {
      box.classList.remove('pop');
      void box.offsetWidth;
      box.classList.add('pop');
      input.focus();
    } else {
      setDrop(false);
      input.blur();
    }
  });
  // 點其他地方收起下拉（v1.852 使用者說的；框照樣開著，找到的地點的針留著）
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!box.classList.contains('drop')) return;
      const t = e.target as Node;
      if (box.contains(t) || btn.contains(t)) return;
      setDrop(false);
    },
    true,
  );
  input.addEventListener('focus', () => {
    void loadLocal().then(() => {
      if (box.classList.contains('drop')) renderDrop();
    });
    // 剛選了地點：整個選起來，打字直接換掉
    if (placeName !== null) {
      input.select();
      return;
    }
    if (input.value.trim() === '') return;
    renderDrop();
    setDrop(true);
  });
  input.addEventListener('input', () => {
    seq++;
    placeName = placeFor = null;
    placeHits = [];
    setStatus('');
    clearBtn.hidden = input.value === '';
    void loadLocal().then(() => {
      if (box.classList.contains('drop')) renderDrop();
    });
    window.clearTimeout(typeTimer);
    typeTimer = window.setTimeout(() => {
      h.filter(input.value);
      renderDrop();
      setDrop(input.value.trim() !== '');
      syncBtn();
    }, TYPE_MS);
  });
  clearBtn.addEventListener('click', () => {
    setFindText('');
    h.filter('');
    h.clear();
    input.focus();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    setDrop(false);
    input.blur();
  });
  // Enter：雷達上有符合的就收起下拉、鍵盤（跟以前清單的搜尋一樣）；沒有符合的（打的是地址）才問伺服器
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q || placeName !== null) {
      setDrop(false);
      input.blur();
      return;
    }
    filterNow();
    if (h.matches(0).total > 0 || !h.canPlace()) {
      setDrop(false);
      input.blur();
      return;
    }
    searchPlace(q);
  });
  syncFind();
}
