/**
 * 中山公園的標記：管理者在 3D 公園裡標的路燈、長椅、垃圾桶等真的位置（只有管理 token 能讀寫，之後畫進雷達、3D 公園）
 */
import type { Env } from './env';

export const PARK_MARK_KINDS = {
  lamp: '路燈',
  bench: '長椅',
  // v1.803 使用者給照片說加這個椅子：平的石板座面、兩塊石板腳，沒有椅背
  slab: '石板凳',
  // 2026-12-03 使用者說加長一點的石板凳：兩倍長、兩塊腳
  slablong: '長石板凳',
  // v1.805 使用者給照片說標記放販賣機
  vending: '販賣機',
  bin: '垃圾桶',
  stele: '石碑',
  // 2026-12-08 使用者說加草地、地板（一塊長方形，可以拉大小、轉方向）和樹（補航照沒判讀到的、把樹移到正確的位置）
  grass: '草地',
  // 2026-12-08 使用者說標記那邊叫「灰色石板」（之後映池前面那種地板另外加）
  floor: '灰色石板',
  // 2026-12-08 使用者給截圖說標記內要映池前面那種地板：跟公園的地面（廣場）一樣的素色地面
  ground: '地板',
  tree: '樹',
  other: '其他',
} as const;
export type ParkMarkKind = keyof typeof PARK_MARK_KINDS;

/** 中山公園附近（公園外框再往外約 100 公尺）：標在這外面的不收 */
export const PARK_BOX = { south: 25.0368, north: 25.0420, west: 121.5567, east: 121.5625 } as const;
const NOTE_MAX = 60;
/** 草地、地板：一塊長方形（w 寬、l 長，公尺；長的那邊朝 heading） */
export const PARK_AREA_KINDS: readonly ParkMarkKind[] = ['grass', 'floor', 'ground'];
export const AREA_MIN_M = 0.5;
export const AREA_MAX_M = 150;
/** 樹：樹冠多寬（公尺），沒給用 TREE_W_DEFAULT */
export const TREE_W_MIN = 1;
export const TREE_W_MAX = 30;
export const TREE_W_DEFAULT = 6;
/** 最多存幾個（防呆） */
export const PARK_MARK_MAX = 3000;

export interface ParkMarkInput {
  kind: ParkMarkKind;
  lat: number;
  lng: number;
  heading: number;
  note: string | null;
  /** 草地、地板的寬、長（公尺）；樹的 w 是樹冠多寬；其他是 null */
  w: number | null;
  l: number | null;
  /** 樹：從航照判讀的哪一棵移過來（那一棵原本的位置），新補的是 null */
  src_lat: number | null;
  src_lng: number | null;
}
export interface ParkMark extends ParkMarkInput {
  id: number;
  created_at: number;
  updated_at: number;
}

const isKind = (v: unknown): v is ParkMarkKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PARK_MARK_KINDS, v);
const inPark = (lat: number, lng: number): boolean => lat >= PARK_BOX.south && lat <= PARK_BOX.north && lng >= PARK_BOX.west && lng <= PARK_BOX.east;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r7 = (v: number): number => Math.round(v * 1e7) / 1e7;
const r1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * 檢查送來的標記：種類、在公園附近的經緯度、面向（0～360，沒給是 0）、備註（最多 60 字，空的是 null）；
 * 草地、地板要有寬 w、長 l（0.5～150 公尺）；樹可以給樹冠寬 w（1～30 公尺，沒給 6）、從哪一棵移過來（src_lat、src_lng，也要在公園附近）；
 * 其他種類的 w、l、src 都不存。不對回傳錯誤訊息
 */
export function parseParkMark(body: unknown): ParkMarkInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isKind(b.kind)) return `kind must be one of ${Object.keys(PARK_MARK_KINDS).join(', ')}`;
  const { lat, lng } = b;
  if (!isNum(lat) || !isNum(lng)) return 'lat and lng are required';
  if (!inPark(lat, lng)) return 'not in 中山公園';
  const h = b.heading ?? 0;
  if (!isNum(h)) return 'heading must be a number';
  const note = typeof b.note === 'string' ? [...b.note.replace(/\s+/g, ' ').trim()].slice(0, NOTE_MAX).join('') || null : null;
  const base = { kind: b.kind, lat: r7(lat), lng: r7(lng), heading: Math.round((((h % 360) + 360) % 360) * 10) / 10, note, w: null, l: null, src_lat: null, src_lng: null };
  if (PARK_AREA_KINDS.includes(b.kind)) {
    if (!isNum(b.w) || !isNum(b.l) || b.w < AREA_MIN_M || b.l < AREA_MIN_M || b.w > AREA_MAX_M || b.l > AREA_MAX_M) return `w and l must be ${AREA_MIN_M}～${AREA_MAX_M} m`;
    return { ...base, w: r1(b.w), l: r1(b.l) };
  }
  if (b.kind === 'tree') {
    const w = b.w ?? TREE_W_DEFAULT;
    if (!isNum(w) || w < TREE_W_MIN || w > TREE_W_MAX) return `w must be ${TREE_W_MIN}～${TREE_W_MAX} m`;
    const { src_lat: sLat, src_lng: sLng } = b;
    const moved = sLat !== undefined && sLat !== null;
    if (moved && (!isNum(sLat) || !isNum(sLng) || !inPark(sLat, sLng))) return 'src_lat and src_lng must be in 中山公園';
    return { ...base, w: r1(w), src_lat: moved ? r7(sLat as number) : null, src_lng: moved ? r7(sLng as number) : null };
  }
  return base;
}

type PublicParkMark = Pick<ParkMark, 'id' | 'kind' | 'lat' | 'lng' | 'heading' | 'w' | 'l' | 'src_lat' | 'src_lng'>;
/** 大家都看得到的標記（3D 國館畫出路燈、長椅、草地、地板、樹…）：種類、位置、面向、大小，不給備註 */
export async function listPublicParkMarks(env: Env): Promise<PublicParkMark[]> {
  const { results } = await env.DB.prepare('SELECT id, kind, lat, lng, heading, w, l, src_lat, src_lng FROM park_marks ORDER BY id').all<PublicParkMark>();
  return results ?? [];
}

const ALL_COLS = 'id, kind, lat, lng, heading, note, w, l, src_lat, src_lng, created_at, updated_at';
export async function listParkMarks(env: Env): Promise<ParkMark[]> {
  const { results } = await env.DB.prepare(`SELECT ${ALL_COLS} FROM park_marks ORDER BY id`).all<ParkMark>();
  return results ?? [];
}

export async function addParkMark(env: Env, m: ParkMarkInput, now: number): Promise<ParkMark | null> {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM park_marks').first<{ n: number }>();
  if ((n?.n ?? 0) >= PARK_MARK_MAX) return null;
  const r = await env.DB.prepare('INSERT INTO park_marks (kind, lat, lng, heading, note, w, l, src_lat, src_lng, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(m.kind, m.lat, m.lng, m.heading, m.note, m.w, m.l, m.src_lat, m.src_lng, now, now)
    .first<{ id: number }>();
  return r ? { ...m, id: r.id, created_at: now, updated_at: now } : null;
}

/** 改一個標記（整個換掉：種類、位置、面向、備註、大小、從哪一棵樹移過來）；找不到回傳 null */
export async function updateParkMark(env: Env, id: number, m: ParkMarkInput, now: number): Promise<ParkMark | null> {
  return await env.DB.prepare(`UPDATE park_marks SET kind = ?, lat = ?, lng = ?, heading = ?, note = ?, w = ?, l = ?, src_lat = ?, src_lng = ?, updated_at = ? WHERE id = ? RETURNING ${ALL_COLS}`)
    .bind(m.kind, m.lat, m.lng, m.heading, m.note, m.w, m.l, m.src_lat, m.src_lng, now, id)
    .first<ParkMark>();
}

export async function deleteParkMark(env: Env, id: number): Promise<boolean> {
  const r = await env.DB.prepare('DELETE FROM park_marks WHERE id = ?').bind(id).run();
  return (r.meta?.changes ?? 0) > 0;
}
