/**
 * 填地點的搜尋框（2026-12-23 景點雷達手動新增：規劃的每一站、單獨一個景點共用）：打字就列網頁裡就有的地標（台灣、清邁，不連網）、
 * 雷達上已經有的景點；按 Enter 或「查」才問伺服器（Nominatim 的使用規範不能邊打邊查）。畫面在國外時伺服器先查畫面附近的
 */
import { searchPlaces } from './api';
import { loadLocal, localMatches, mergeHits, type FoundPlace } from './find';
import type { LatLng } from './geo';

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
  const draw = async (status = ''): Promise<void> => {
    const q = o.input.value.trim();
    if (!q) return clear();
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
    if (!q) return;
    window.clearTimeout(timer);
    void draw('搜尋中…');
    const r = await searchPlaces(q, o.near());
    // 查的時候字改了：不用這次的
    if (o.input.value.trim() !== q || o.list.hidden) return;
    server = { q, hits: r.ok ? r.data : [] };
    const none = r.ok && r.data.length === 0 ? '找不到更多地點。國外的店名用英文比較找得到；也可以按「在雷達上點位置」' : '';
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
