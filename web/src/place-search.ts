/**
 * 填地點的搜尋框（2026-12-23 景點雷達手動新增：規劃的每一站、單獨一個景點共用）：打字就列網頁裡就有的地標（台灣、清邁，不連網）、
 * 雷達上已經有的景點；按 Enter 或「查」才問伺服器（Nominatim 的使用規範不能邊打邊查）。畫面在國外時伺服器先查畫面附近的。
 * 也可以貼 Google 地圖的連結、座標（map-link.ts，2026-12-24）：貼了就列出那個地點
 */
import { fetchMapLink, searchPlaces } from './api';
import { fold, loadLocal, localMatches, mergeHits, type FoundPlace } from './find';
import { haversineKm, type LatLng } from './geo';
import { findMapLink, isShortLink, readCoords, readMapUrl, type MapSpot } from './map-link';

export interface PickedPlace {
  name: string;
  /** 地區或地址（「泰國 清邁」「臺北市信義區」） */
  place: string;
  lat: number;
  lng: number;
  kind: string;
  /** 雷達上的景點：它的類型 */
  type?: string;
}
export interface PlaceSearchOptions {
  input: HTMLInputElement;
  /** 結果列在這裡 */
  list: HTMLUListElement;
  near: () => LatLng;
  /** 雷達上符合的景點（最多幾筆） */
  sights?: (q: string, max: number) => PickedPlace[];
  pick: (p: PickedPlace) => void;
  /** 現在要不要列（美食雷達手動新增用同一個欄位，不列） */
  on?: () => boolean;
}

/** 清邁的地標旁邊只寫「泰國」：寫成「泰國 清邁」比較看得懂，伺服器也看得出是哪一國 */
const areaText = (h: FoundPlace): string => (h.area === '泰國' && h.name !== '清邁' ? '泰國 清邁' : h.area);
const picked = (h: FoundPlace): PickedPlace => ({ name: h.name, place: areaText(h), lat: h.lat, lng: h.lng, kind: h.kind });

/** 連結只有大概位置時，名稱一樣的要在這麼近才算同一個（代碼算的位置，大景點差過 2 公里多） */
const SAME_SPOT_KM = 3;
/** 名稱對不對得上：一樣，或一個包含另一個（「Baannalin Hometel」和「Baannalin Hometel Chiang Mai」） */
const sameName = (a: string, b: string): boolean => {
  const [x, y] = [fold(a), fold(b)];
  return x.length > 1 && y.length > 1 && (x.includes(y) || y.includes(x));
};
/** 名稱在網頁的地標、地圖資料裡，附近對得上的那幾個（最多 3 個） */
export async function sameNear(name: string, at: LatLng): Promise<FoundPlace[]> {
  const local = localMatches(name, await loadLocal(), at, 5);
  const near = (list: FoundPlace[]): FoundPlace[] => list.filter((h) => haversineKm(h, at) < SAME_SPOT_KM && sameName(h.name, name)).slice(0, 3);
  if (near(local).length > 0) return near(local);
  const r = await searchPlaces(name, at);
  return r.ok ? near(r.data) : [];
}

/** 回傳：把結果清掉 */
export function wirePlaceSearch(o: PlaceSearchOptions): () => void {
  let seq = 0;
  let timer = 0;
  let server: { q: string; hits: FoundPlace[] } | null = null;
  const row = (title: string, sub: string, onPick: () => void, cls = ''): HTMLLIElement => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `place-hit${cls}`;
    const name = document.createElement('b');
    name.textContent = title;
    b.append(name);
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      b.append(s);
    }
    b.addEventListener('click', onPick);
    li.append(b);
    return li;
  };
  const note = (text: string): HTMLLIElement => {
    const li = document.createElement('li');
    li.className = 'place-note';
    li.textContent = text;
    return li;
  };
  const clear = (): void => {
    seq++;
    window.clearTimeout(timer);
    server = null;
    o.list.replaceChildren();
    o.list.hidden = true;
  };
  const choose = (p: PickedPlace): void => {
    clear();
    o.pick(p);
  };
  /** 貼了 Google 地圖的連結、座標：列那一個地點。不是的回 false */
  const drawSpot = (q: string): boolean => {
    const at = readCoords(q);
    const link = at ? null : findMapLink(q);
    if (!at && !link) return false;
    window.clearTimeout(timer);
    const my = ++seq;
    const show = (...rows: HTMLLIElement[]): void => {
      if (my !== seq) return;
      o.list.replaceChildren(...rows);
      o.list.hidden = false;
    };
    if (at) {
      show(row('用這個座標', `${at.lat}, ${at.lng}`, () => choose({ name: '', place: '', kind: '', ...at })));
      return true;
    }
    show(note('讀取 Google 地圖的連結…'));
    void (async () => {
      const { url, name } = link!;
      let spot: MapSpot | null = null;
      if (isShortLink(url)) {
        const r = await fetchMapLink(q);
        if (!r.ok) return show(note(r.message));
        spot = r.data;
      } else spot = readMapUrl(url);
      if (!spot) return show(note('這個連結讀不到地點：在 Google 地圖點開那個地方，再按「分享」複製連結'));
      const s = { ...spot, name: spot.name || name };
      const place = s.place;
      if (s.at && !s.rough) return show(row(s.name || '這個位置', place || 'Google 地圖的位置', () => choose({ name: s.name, place, kind: '', ...s.at! })));
      // 只有大概的位置：先用名稱找準的
      const hits = s.name ? await sameNear(s.name, s.at ?? o.near()) : [];
      const rows = hits.map((h) => row(s.name, [h.kind, areaText(h)].filter(Boolean).join('・'), () => choose({ ...picked(h), name: s.name })));
      if (s.at && rows.length === 0) rows.push(row(s.name || '這個位置', '大概的位置，加了再按「改位置」拖準', () => choose({ name: s.name, place, kind: '', ...s.at! })));
      show(...(rows.length > 0 ? rows : [note('這個連結沒有寫位置。在 Google 地圖上長按那個地方，把出現的座標複製過來貼上')]));
    })();
    return true;
  };
  const draw = async (status = ''): Promise<void> => {
    const q = o.input.value.trim();
    if (!q) return clear();
    if (drawSpot(q)) return;
    const my = ++seq;
    const data = await loadLocal();
    if (my !== seq) return;
    const local = localMatches(q, data, o.near(), 5).filter((h) => h.kind !== '縣市' && h.kind !== '鄉鎮市區');
    const places = server?.q === q ? mergeHits(local, server.hits) : local;
    const rows: HTMLLIElement[] = [];
    for (const s of o.sights?.(q, 3) ?? []) rows.push(row(s.name, `雷達上的景點${s.place ? `・${s.place}` : ''}`, () => choose(s)));
    for (const h of places) rows.push(row(h.name, [h.kind, areaText(h)].filter(Boolean).join('・'), () => choose(picked(h))));
    if (status) rows.push(note(status));
    else if (server?.q !== q) rows.push(row(`查「${q}」`, '地址、店名、更多地點', () => void ask(), ' more'));
    o.list.replaceChildren(...rows);
    o.list.hidden = false;
  };
  const ask = async (): Promise<void> => {
    const q = o.input.value.trim();
    if (!q || drawSpot(q)) return;
    window.clearTimeout(timer);
    void draw('搜尋中…');
    const r = await searchPlaces(q, o.near());
    // 查的時候字改了：不用這次的
    if (o.input.value.trim() !== q || o.list.hidden) return;
    server = { q, hits: r.ok ? r.data : [] };
    const none = r.ok && r.data.length === 0 ? '找不到更多地點。國外的店名用英文比較找得到；也可以貼 Google 地圖的連結，或按「在雷達上點位置」' : '';
    void draw(r.ok ? none : r.message);
  };
  o.input.addEventListener('input', () => {
    if (o.on && !o.on()) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void draw(), 150);
  });
  o.input.addEventListener('keydown', (e) => {
    // 選字中的 Enter 不算
    if (e.key !== 'Enter' || e.isComposing || (o.on && !o.on())) return;
    e.preventDefault();
    void ask();
  });
  return clear;
}
