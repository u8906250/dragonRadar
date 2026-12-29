/**
 * 汪星的作品（2026-12-16 使用者說要讓 Claude 理解汪星 3D 的世界、有能力自己建構；只能蓋在國館外面）：
 * 建造者用的工具——查一塊地（inspectLand）、蓋（addBuild）、改（updateBuild）、拆（removeBuild）、還原成以前的樣子（restoreBuild）、公開（setBuildPublic）。
 * 作品是資料不是程式，格式和檢查在 web/src/woof-build.ts、土地在 web/src/woof-land.ts（跟畫 3D 的同一份）。
 * 用管理 token（Claude Code 當建造者）或 3D 裡的建造小幫手（woofBuilder.ts）蓋；新蓋的先只有管理者（和請小幫手蓋的那個人）看得到，公開要管理者另外按
 */
import { CIVIC_LIMITS, CIVIC_SITES } from '../../web/src/civic-sites';
import { EarthLand, type EarthLandData } from '../../web/src/earth-land';
import { BUILD_LIMITS, BUILD_MATS, BUILD_SHAPES, BuildSolids, craftOf, expandParts, floating, freeFor, parseBuild, pieceBox, pilotBlocked, trisOf, worldFootprint, type BuildInput, type BuildPart, type Piece, type WoofBuild } from '../../web/src/woof-build';
import { creatureNotes, skeletonOf, tourOf } from '../../web/src/woof-creature';
import { boxOf, inRing, ringDist, toEN, toLL, WoofLand, type LandCell, type LandWorld, type Pt } from '../../web/src/woof-land';
import { ZHONGSHAN_PARK } from '../../web/src/zhongshan';
import type { Env } from './env';

/** 汪星的 3D 資料（網站上的靜態檔）；地球的信義區（市政小幫手，2026-12-22）是 earth3d/xinyi.json，路徑寫 earth:xinyi.json */
const SITE = 'https://current-radar.pages.dev';
const WORLD_BASE = `${SITE}/woof3d`;
export type World = 'woof' | 'earth';
/** 離國館的外框至少幾公尺（原本 5，2026-12-21 使用者說只要不在國館裡面）；兩個作品之間至少幾公尺 */
export const PARK_GAP_M = 1;
const BUILD_GAP_M = 1;
/** 最多幾個作品（防呆） */
export const BUILD_MAX = 300;
/** 查一塊地最多看多遠 */
const INSPECT_MAX_M = 400;

const PARK: Pt[] = ZHONGSHAN_PARK.outline.map(([lat, lng]) => toEN(lat, lng));
let world: LandWorld | null = null;
export type FetchJson = (path: string) => Promise<unknown>;
const fetchWorld: FetchJson = async (path) => {
  const url = path.startsWith('earth:') ? `${SITE}/earth3d/${path.slice(6)}` : `${WORLD_BASE}/${path}`;
  const r = await fetch(url, { cf: { cacheTtl: 86_400, cacheEverything: true } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};
let earth: EarthLand | null = null;
/** 地球的信義區（整塊一次載入，三百多 KB） */
export async function loadEarthLand(get: FetchJson = fetchWorld): Promise<EarthLand> {
  earth ??= new EarthLand((await get('earth:xinyi.json')) as EarthLandData, PARK);
  return earth;
}
/** 載入一個範圍（公尺）的土地 */
async function loadLand(c: Pt, r: number, get: FetchJson): Promise<WoofLand> {
  world ??= (await get('index.json')) as LandWorld;
  const land = new WoofLand(world, PARK);
  const keys = WoofLand.cellsIn(world, [c[0] - r, c[1] - r, c[0] + r, c[1] + r]);
  const cells = await Promise.all(keys.map((k) => get(`c/${k}.json`)));
  keys.forEach((k, i) => land.add(k, cells[i] as LandCell));
  return land;
}

interface Row {
  id: number;
  name: string;
  note: string;
  lat: number;
  lng: number;
  heading: number;
  parts: string;
  version: number;
  public: number;
  world: World;
  issue_id: number | null;
  decision: string | null;
  replaces: number;
}
/** 誰在用：null 是管理者，其他人是裝置代碼的雜湊（登入的是帳號 id） */
export type Who = string | null;
const COLS = 'id, name, note, lat, lng, heading, parts, version, public, world, issue_id, decision, replaces';
export { COLS as BUILD_COLS };
export type BuildRow = Row;
/** 地球的市政提案多帶哪一則問題、管理員的決定、要不要換掉現在的 */
export const toBuild = ({ world, issue_id, decision, replaces, ...r }: Row): WoofBuild => ({
  ...r,
  parts: JSON.parse(r.parts) as BuildPart[],
  public: r.public === 1,
  // 市政提案一律取代那裡現在的東西（2026-12-22 使用者說「提案不能畫在旁邊 要直接取代原本的東西」；replaces 欄位是之前可選的，留著不用）
  ...(world === 'earth' ? { issue: issue_id ?? 0, decision: decision === 'adopted' || decision === 'rejected' ? decision : null, replaces: true } : {}),
});
const worldOf = (b: WoofBuild): World => (b.issue !== undefined ? 'earth' : 'woof');
/** 還在的作品，連誰請小幫手蓋的（只在伺服器裡用，不送出去） */
async function allBuilds(env: Env, world: World = 'woof'): Promise<Array<WoofBuild & { mine: boolean; device: Who }>> {
  const { results } = await env.DB.prepare(`SELECT ${COLS}, recipe IS NOT NULL AS mine, device_id FROM woof_builds WHERE removed = 0 AND world = ? ORDER BY id`).bind(world).all<Row & { mine: number; device_id: Who }>();
  return (results ?? []).map(({ device_id, mine, ...r }) => ({ ...toBuild(r), mine: mine === 1, device: device_id }));
}
/** 汪星還在的作品（all：管理者看的，連還沒公開的，asked 是別人用順幣請小幫手蓋的）；不是管理者的看得到公開的、自己請他蓋的（mine）。地球的市政提案在 civicProposals.ts */
export async function listBuilds(env: Env, all: boolean, device: Who = null): Promise<WoofBuild[]> {
  if (all) return (await allBuilds(env)).map(({ device: d, ...b }) => ({ ...b, asked: d !== null }));
  const { results } = await env.DB.prepare(`SELECT ${COLS}, device_id = ? AS own FROM woof_builds WHERE removed = 0 AND world = 'woof' AND (public = 1 OR device_id = ?) ORDER BY id`).bind(device, device).all<Row & { own: number | null }>();
  return (results ?? []).map(({ own, ...r }) => ({ ...toBuild(r), ...(own === 1 ? { mine: true } : {}) }));
}
/** 這個作品是不是他的（管理者都可以） */
export async function ownsBuild(env: Env, id: number, who: Who): Promise<boolean> {
  return who === null || !!(await env.DB.prepare('SELECT 1 AS n FROM woof_builds WHERE id = ? AND removed = 0 AND device_id = ?').bind(id, who).first());
}
/** 給 who 看的名字：別人還沒公開的不說是什麼 */
const nameFor = (b: { name: string; public: boolean; device: Who }, who: Who): string => (who === null || b.public || b.device === who ? b.name : '別人還沒公開的作品');
export const getBuild = async (env: Env, id: number): Promise<WoofBuild | null> => {
  const r = await env.DB.prepare(`SELECT ${COLS} FROM woof_builds WHERE id = ? AND removed = 0`).bind(id).first<Row>();
  return r ? toBuild(r) : null;
};
/** 作品佔的地（汪星的公尺座標） */
const ringOf = (b: BuildInput): Pt[] => worldFootprint(b, toEN(b.lat, b.lng), expandParts(b.parts));

/** 位置怎麼寫（預設經緯度；建造小幫手用離他站的地方幾公尺） */
const sayLL = (p: Pt): string => toLL(p[0], p[1]).map((v) => v.toFixed(6)).join(', ');

/**
 * 這裡蓋得下嗎：佔的地每一公尺看一次，碰到國館、別的作品、汪星外面（沒有地）都不行；回傳哪裡不行（空的是可以）。
 * 2026-12-21 使用者說除了不能在國館裡面、不能蓋掉別人作品、不能做人，其他不需要限制：馬路、河湖、海、房子上、斜坡都可以蓋了
 */
export function placeProblems(land: WoofLand, ring: Pt[], others: Array<{ id: number; name: string; ring: Pt[] }>, say: (p: Pt) => string = sayLL): string[] {
  if (ring.length < 3) return ['footprint is empty'];
  const box = boxOf(ring);
  const bad = new Map<string, { n: number; at: Pt }>();
  // 只看附近的作品（佔的地很大的時候每一公尺都比全部太慢）
  const near = others.filter((o) => {
    const b = boxOf(o.ring);
    return b[0] - BUILD_GAP_M <= box[2] && b[2] + BUILD_GAP_M >= box[0] && b[1] - BUILD_GAP_M <= box[3] && b[3] + BUILD_GAP_M >= box[1];
  });
  const look = (p: Pt): void => {
    const note = (k: string): void => {
      const b = bad.get(k);
      if (b) b.n++;
      else bad.set(k, { n: 1, at: p });
    };
    const k = land.kindAt(p);
    if (k === 'park' || land.parkDist(p) < PARK_GAP_M) note('park');
    else if (k === 'unknown') note(k);
    for (const o of near) if (ringDist(p, o.ring) < BUILD_GAP_M) note(`build #${o.id} ${o.name}`);
  };
  for (let x = Math.floor(box[0]); x <= box[2]; x++) for (let y = Math.floor(box[1]); y <= box[3]; y++) if (inRing([x, y], ring)) look([x, y]);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k < n; k++) look([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const WHY: Record<string, string> = {
    park: `國館裡面（和外框 ${PARK_GAP_M} 公尺內）不能蓋，只能蓋在國館外面`,
    unknown: '這裡在汪星外面（沒有地）',
  };
  return [...bad].map(([k, v]) => `${WHY[k] ?? `跟作品重疊：${k}`}（約 ${v.n} 平方公尺，例如 ${say(v.at)}）`);
}

/** 佔的地每一公尺看一次（裡面一格一格、外框一段一段） */
function eachMetre(ring: Pt[], look: (p: Pt) => void): void {
  const box = boxOf(ring);
  for (let x = Math.floor(box[0]); x <= box[2]; x++) for (let y = Math.floor(box[1]); y <= box[3]; y++) if (inRing([x, y], ring)) look([x, y]);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k < n; k++) look([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
}

/** 市政提案解決哪一則：問題的位置（3D 裡圖示的地方）；提案一律取代那裡現在的東西，可以蓋在它上面 */
export interface CivicCtx {
  issue: number;
  at: Pt;
}
/** 市政問題在 3D 裡的位置：有畫模型的照模型，其他照雷達上的位置；找不到（下架、合併、沒位置）是 null */
export async function issueSpot(env: Env, issue: number): Promise<Pt | null> {
  if (CIVIC_SITES[issue]) return CIVIC_SITES[issue].pin;
  const r = await env.DB.prepare('SELECT lat, lng FROM events WHERE id = ? AND lat IS NOT NULL AND merged_into IS NULL').bind(issue).first<{ lat: number; lng: number }>();
  return r ? toEN(r.lat, r.lng) : null;
}
/**
 * 地球的市政提案蓋得下嗎（2026-12-22 使用者說只能是地球做得到的）：不能有生物、不能浮在半空、不能太大太高；佔的地不能在國館裡、走得到的那一塊外面、
 * 真的房子裡，要在問題的位置 CIVIC_LIMITS.reach 公尺內；不能蓋到別的問題的提案（同一則的提案是互相替換的方案，可以重疊）；現在那裡的東西看提案時不畫，可以蓋在上面
 */
export function earthProblems(land: EarthLand, c: Pt, ring: Pt[], pieces: Piece[], civic: CivicCtx, others: Array<{ id: number; name: string; ring: Pt[] }>, say: (p: Pt) => string = sayLL): string[] {
  if (ring.length < 3) return ['footprint is empty'];
  const out: string[] = [];
  if (pieces.some((p) => p.life)) out.push('No creatures: a proposal on Earth must be something a city can really build.');
  if (pieces.some((p) => p.pilot)) out.push('No pilot seat: nothing on Earth can be flown.');
  const float = floating(pieces);
  if (float.length) out.push(`On Earth everything must rest on the ground or on another part, but these float: ${float.slice(0, 20).map((i) => `parts[${i}]`).join(', ')}`);
  const far = Math.max(...ring.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1])));
  if (far > CIVIC_LIMITS.radius) out.push(`Too big: it reaches ${Math.round(far)} m from its centre, at most ${CIVIC_LIMITS.radius} m.`);
  const top = Math.max(0, ...pieces.map((p) => pieceBox(p)[1][2]));
  if (top > CIVIC_LIMITS.up) out.push(`Too tall: ${Math.round(top)} m, at most ${CIVIC_LIMITS.up} m.`);
  const box = boxOf(ring);
  const near = others.filter((o) => {
    const b = boxOf(o.ring);
    return b[0] - BUILD_GAP_M <= box[2] && b[2] + BUILD_GAP_M >= box[0] && b[1] - BUILD_GAP_M <= box[3] && b[3] + BUILD_GAP_M >= box[1];
  });
  const bad = new Map<string, { n: number; at: Pt }>();
  eachMetre(ring, (p) => {
    const note = (k: string): void => {
      const b = bad.get(k);
      if (b) b.n++;
      else bad.set(k, { n: 1, at: p });
    };
    const k = land.kindAt(p);
    if (k === 'park' || k === 'unknown' || k === 'building') note(k);
    if (Math.hypot(p[0] - civic.at[0], p[1] - civic.at[1]) > CIVIC_LIMITS.reach) note('far');
    for (const o of near) if (ringDist(p, o.ring) < BUILD_GAP_M) note(`build #${o.id} ${o.name}`);
  });
  const WHY: Record<string, string> = {
    park: 'inside the Sun Yat-sen Memorial Hall park, which is not part of this problem',
    unknown: 'outside the part of the 3D world people can walk in (the hall to Taipei 101)',
    building: 'inside a real building',
    far: `more than ${CIVIC_LIMITS.reach} m from the problem's spot [0, 0]`,
  };
  return [...out, ...[...bad].map(([k, v]) => `${WHY[k] ?? `overlaps a proposal for another problem: ${k}`} (about ${v.n} m², e.g. ${say(v.at)})`)];
}

export interface SaveResult {
  build: WoofBuild;
  /** 給建造者看的：幾個零件、畫出來多少三角形、浮在半空的零件（不擋，要浮著也可以）、佔的地最低最高比中心低多少高多少、生物的提醒 */
  report: { parts: number; pieces: number; tris: number; floating: number[]; ground: [number, number]; notes: string[]; craft?: CraftReport };
}
/** 可以駕駛的：飛起來的部分多大（寬、長、高）、坐在駕駛座往前看有沒有被擋住 */
export interface CraftReport {
  size: [number, number, number];
  blocked: { part: number; m: number } | null;
}
function craftReport(pieces: Piece[]): CraftReport | undefined {
  const c = craftOf(pieces);
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  return c ? { size: [r1(c.box[2] - c.box[0]), r1(c.box[3] - c.box[1]), r1(c.hi - c.lo)], blocked: pilotBlocked(pieces) } : undefined;
}
/** 存的時候另外帶的：配方（建造小幫手寫的，之後改才看得懂）、位置怎麼寫 */
export interface SaveMore {
  recipe?: string | null;
  say?: (p: Pt) => string;
  /** 誰請他蓋的（沒寫是管理者） */
  who?: Who;
  /** 地球的市政提案（新蓋的要給；改的照原本那一則） */
  issue?: number;
}
export type SaveError = { errors: string[] };
/** 生物的提醒：身上長的東西有沒有離開皮、地盤裡走不走得動 */
function lifeNotes(pieces: Piece[], id: number): string[] {
  const p = pieces.find((q) => q.life);
  if (!p?.life) return [];
  const notes = creatureNotes(p.life);
  if ((p.life.roam ?? 0) >= 0.5 && !tourOf(p.life, skeletonOf(p.life), id, freeFor(p, new BuildSolids(pieces))).length)
    notes.push('it found no way to walk in its territory (too small for it, or too many solid parts, water and edges), so it stays in one place');
  return notes;
}
async function check(env: Env, raw: unknown, id: number | null, get: FetchJson, { say, who = null }: SaveMore, civic?: CivicCtx): Promise<{ build: BuildInput; report: SaveResult['report'] } | SaveError> {
  const r = parseBuild(raw);
  if ('errors' in r) return r;
  const b = r.build;
  const pieces = expandParts(b.parts);
  const c = toEN(b.lat, b.lng);
  const tris = pieces.reduce((a, p) => a + trisOf(p), 0);
  if (civic) {
    const others = (await allBuilds(env, 'earth')).filter((o) => o.id !== id && o.issue !== civic.issue).map((o) => ({ id: o.id, name: nameFor(o, who), ring: ringOf(o) }));
    const errors = earthProblems(await loadEarthLand(get), c, worldFootprint(b, c, pieces), pieces, civic, others, say);
    return errors.length ? { errors } : { build: b, report: { parts: b.parts.length, pieces: pieces.length, tris, floating: [], ground: [0, 0], notes: [] } };
  }
  const land = await loadLand(c, BUILD_LIMITS.radius + 10, get);
  const others = (await allBuilds(env)).filter((o) => o.id !== id).map((o) => ({ id: o.id, name: nameFor(o, who), ring: ringOf(o) }));
  const ring = worldFootprint(b, c, pieces);
  const errors = placeProblems(land, ring, others, say);
  if (errors.length) return { errors };
  const hs = ring.map((p) => Math.round((land.heightAt(p) - land.heightAt(c)) * 100) / 100);
  const craft = craftReport(pieces);
  return { build: b, report: { ...(craft ? { craft } : {}), parts: b.parts.length, pieces: pieces.length, tris, floating: floating(pieces), ground: [Math.min(0, ...hs), Math.max(0, ...hs)], notes: lifeNotes(pieces, id ?? 1) } };
}

/** 蓋一個新的（先只有管理者看得到） */
export async function addBuild(env: Env, raw: unknown, now: number, get: FetchJson = fetchWorld, more: SaveMore = {}): Promise<SaveResult | SaveError> {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM woof_builds WHERE removed = 0').first<{ n: number }>();
  if ((n?.n ?? 0) >= BUILD_MAX) return { errors: [`too many builds: max ${BUILD_MAX}`] };
  const civic = more.issue === undefined ? undefined : await civicOf(env, more.issue);
  if (civic === null) return { errors: [`problem #${more.issue} is not on the radar any more`] };
  const r = await check(env, raw, null, get, more, civic);
  if ('errors' in r) return r;
  const b = r.build;
  const row = await env.DB.prepare(
    `INSERT INTO woof_builds (name, note, lat, lng, heading, parts, recipe, device_id, world, issue_id, replaces, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${COLS}`,
  )
    .bind(b.name, b.note, b.lat, b.lng, b.heading, JSON.stringify(b.parts), more.recipe ?? null, more.who ?? null, civic ? 'earth' : 'woof', civic?.issue ?? null, civic ? 1 : 0, now, now)
    .first<Row>();
  if (!row) return { errors: ['insert failed'] };
  return { build: toBuild(row), report: r.report };
}
/** 解決哪一則、問題在哪裡；問題已經不在雷達上是 null */
async function civicOf(env: Env, issue: number): Promise<CivicCtx | null> {
  const at = await issueSpot(env, issue);
  return at ? { issue, at } : null;
}
/** 改之前的樣子留一份、換成新的（版本加一）；recipe 是新的配方，undefined 是照舊（零件沒換）；replaces 只有市政提案有 */
async function swap(env: Env, old: WoofBuild, b: BuildInput, recipe: string | null | undefined, now: number, replaces?: boolean): Promise<WoofBuild | null> {
  const [, res] = await env.DB.batch<Row>([
    env.DB.prepare(
      'INSERT OR REPLACE INTO woof_build_versions (build_id, version, name, note, lat, lng, heading, parts, recipe, replaces, created_at) SELECT id, version, name, note, lat, lng, heading, parts, recipe, replaces, ? FROM woof_builds WHERE id = ? AND version = ?',
    ).bind(now, old.id, old.version),
    env.DB.prepare(
      `UPDATE woof_builds SET name = ?, note = ?, lat = ?, lng = ?, heading = ?, parts = ?${recipe === undefined ? '' : ', recipe = ?'}${replaces === undefined ? '' : ', replaces = ?'}, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND removed = 0 RETURNING ${COLS}`,
    ).bind(
      b.name,
      b.note,
      b.lat,
      b.lng,
      b.heading,
      JSON.stringify(b.parts),
      ...(recipe === undefined ? [] : [recipe]),
      ...(replaces === undefined ? [] : [replaces ? 1 : 0]),
      now,
      old.id,
      old.version,
    ),
  ]);
  const row = res.results?.[0];
  return row ? toBuild(row) : null;
}
/** 改一個作品：沒給的欄位照舊（只移位置、只換零件都可以）；找不到回傳 null */
export async function updateBuild(env: Env, id: number, raw: unknown, now: number, get: FetchJson = fetchWorld, more: SaveMore = {}): Promise<SaveResult | SaveError | null> {
  const old = await getBuild(env, id);
  if (!old) return null;
  const { name, note, lat, lng, heading, parts } = old;
  const civic = old.issue === undefined ? undefined : await civicOf(env, old.issue);
  if (civic === null) return { errors: [`problem #${old.issue} is not on the radar any more`] };
  const r = await check(env, { name, note, lat, lng, heading, parts, ...((raw ?? {}) as object) }, id, get, more, civic);
  if ('errors' in r) return r;
  // 換了零件、沒給配方的：舊的配方對不上了，拿掉
  const newParts = (raw as { parts?: unknown } | null)?.parts !== undefined;
  const build = await swap(env, old, r.build, more.recipe !== undefined ? more.recipe : newParts ? null : undefined, now, civic ? true : undefined);
  return build ? { build, report: r.report } : { errors: ['someone changed it at the same time, read it again'] };
}
/** 有哪幾版可以還原（新的在前） */
export async function buildVersions(env: Env, id: number): Promise<Array<{ version: number; name: string; created_at: number }>> {
  const { results } = await env.DB.prepare('SELECT version, name, created_at FROM woof_build_versions WHERE build_id = ? ORDER BY version DESC LIMIT 50').bind(id).all<{ version: number; name: string; created_at: number }>();
  return results ?? [];
}
/** 還原成以前的某一版（現在的樣子也留一份；位置照樣檢查，旁邊後來蓋了別的會說） */
export async function restoreBuild(env: Env, id: number, version: number, now: number, get: FetchJson = fetchWorld, who: Who = null): Promise<SaveResult | SaveError | null> {
  const v = await env.DB.prepare('SELECT name, note, lat, lng, heading, parts, recipe, replaces FROM woof_build_versions WHERE build_id = ? AND version = ?')
    .bind(id, version)
    .first<Pick<Row, 'name' | 'note' | 'lat' | 'lng' | 'heading' | 'parts' | 'replaces'> & { recipe: string | null }>();
  if (!v) return null;
  const { recipe, replaces: _r, ...b } = v;
  return updateBuild(env, id, { ...b, parts: JSON.parse(b.parts) }, now, get, { recipe, who });
}
/** 拆掉（資料留著） */
export async function removeBuild(env: Env, id: number, now: number): Promise<boolean> {
  const r = await env.DB.prepare('UPDATE woof_builds SET removed = 1, public = 0, updated_at = ? WHERE id = ? AND removed = 0').bind(now, id).run();
  return (r.meta?.changes ?? 0) > 0;
}
/** 請他蓋的人自己拆掉、還原上一版：只有自己的、還沒公開的；回傳哪裡不行（null 是好了） */
export async function ownBuildAct(env: Env, id: number, act: 'remove' | 'undo', who: string, now: number, get: FetchJson = fetchWorld): Promise<string | null> {
  const b = (await ownsBuild(env, id, who)) ? await getBuild(env, id) : null;
  if (!b) return '找不到這個作品';
  // 市政提案做好就公開（大家評分），管理員決定了才不能改
  if (worldOf(b) === 'earth' ? b.decision : b.public) return worldOf(b) === 'earth' ? '管理員已經決定了，不能再改' : '已經公開了，不能再改';
  if (act === 'remove') return (await removeBuild(env, id, now)) ? null : '找不到這個作品';
  const [last] = await buildVersions(env, id);
  if (!last) return '沒有上一版';
  const r = await restoreBuild(env, id, last.version, now, get, who);
  return !r ? '沒有上一版' : 'errors' in r ? r.errors.join('；') : null;
}
/** 大家都看得到／只有管理者（和請他蓋的人）看得到 */
export async function setBuildPublic(env: Env, id: number, on: boolean, now: number): Promise<boolean> {
  const r = await env.DB.prepare('UPDATE woof_builds SET public = ?, updated_at = ? WHERE id = ? AND removed = 0').bind(on ? 1 : 0, now, id).run();
  return (r.meta?.changes ?? 0) > 0;
}

/**
 * 一塊地的樣子（給建造者理解這個世界用的）：中間多高、這裡是什麼、離國館多遠、一張字元地圖、附近的房子、空地、已經有的作品。
 * 給了 from 的，位置、地面高度都從那裡算；沒給的位置從查的地方算、高度是國館 0。who 看不到的作品只說佔了哪裡
 */
export async function landReport(env: Env, c: Pt, radius: number, get: FetchJson = fetchWorld, from?: Pt, who: Who = null) {
  const o = from ?? c;
  const r = Math.max(20, Math.min(INSPECT_MAX_M, radius));
  const land = await loadLand(c, r + 40, get);
  // 從別的地方算高度的，那裡的地也要載入
  const zero = from ? (await loadLand(from, 1, get)).heightAt(from) : 0;
  const builds = (await allBuilds(env)).map((b) => ({ b, c: toEN(b.lat, b.lng), ring: ringOf(b) }));
  const near = builds.filter((x) => Math.hypot(x.c[0] - c[0], x.c[1] - c[1]) < r + BUILD_LIMITS.radius);
  const step = Math.max(2, Math.ceil(r / 30));
  const d1 = (v: number): number => Math.round(v * 10) / 10;
  const [de, dn] = [c[0] - o[0], c[1] - o[1]];
  const n = Math.round(r / step);
  return {
    at: { e: d1(de), n: d1(dn), kind: land.kindAt(c), height: d1(land.heightAt(c) - zero), parkDistance: Math.round(land.parkDist(c)) },
    map: {
      legend: '上北左西；# 房子 = 馬路 ~ 水 ^ 海 P 國館 B 別的作品 , 綠地 . 空地 + 查的地方',
      step,
      west: d1(de - n * step),
      north: d1(dn + n * step),
      rows: land.asciiMap(c, r, step, near.map((x) => x.ring)),
    },
    /** 五乘五點的地面高度，跟地圖一樣的範圍、上北左西 */
    heights: [-1, -0.5, 0, 0.5, 1].map((y) => [-1, -0.5, 0, 0.5, 1].map((x) => d1(land.heightAt([c[0] + x * r, c[1] - y * r]) - zero))),
    buildings: land.buildingsNear(c, r).slice(0, 40).map((b) => ({ ...b, e: Math.round(b.e + de), n: Math.round(b.n + dn) })),
    openSites: land
      .openSites(c, r, 5, 12, near.map((x) => x.ring))
      .filter((s) => land.parkDist([c[0] + s.e, c[1] + s.n]) >= s.r + PARK_GAP_M)
      .map((s) => ({ ...s, e: Math.round(s.e + de), n: Math.round(s.n + dn) })),
    /** r：從中心最遠佔到幾公尺 */
    builds: near.map(({ b, c: p, ring }) => ({
      id: b.id,
      name: nameFor(b, who),
      note: nameFor(b, who) === b.name ? b.note : '',
      e: Math.round(p[0] - o[0]),
      n: Math.round(p[1] - o[1]),
      r: Math.ceil(Math.max(0, ...ring.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])))),
      parts: b.parts.length,
      public: b.public,
    })),
  };
}
/**
 * 地球的信義區一塊地（給市政小幫手看的）：這裡是什麼、一張字元地圖、附近的房子、行道樹、空地、提案。位置從 from（問題的位置）算。
 * who 看得到的提案才說是什麼（別人的草稿只說佔了哪裡）；管理員沒採用的不列
 */
export async function earthLandReport(env: Env, c: Pt, radius: number, get: FetchJson = fetchWorld, from?: Pt, who: Who = null, issue?: number) {
  const o = from ?? c;
  const r = Math.max(20, Math.min(150, radius));
  const land = await loadEarthLand(get);
  const builds = (await allBuilds(env, 'earth')).filter((b) => b.decision !== 'rejected').map((b) => ({ b, c: toEN(b.lat, b.lng), ring: ringOf(b) }));
  const near = builds.filter((x) => Math.hypot(x.c[0] - c[0], x.c[1] - c[1]) < r + CIVIC_LIMITS.radius);
  const step = Math.max(2, Math.ceil(r / 30));
  const d1 = (v: number): number => Math.round(v * 10) / 10;
  const [de, dn] = [c[0] - o[0], c[1] - o[1]];
  const n = Math.round(r / step);
  const shift = <T extends { e: number; n: number }>(x: T): T => ({ ...x, e: Math.round(x.e + de), n: Math.round(x.n + dn) });
  return {
    at: { e: d1(de), n: d1(dn), kind: land.kindAt(c) },
    map: {
      legend: '上北左西；# 房子 = 馬路（車道） ~ 水 , 綠地 . 人行道、廣場、空地 P 國館 ? 走不到的地方 B 別的問題的提案 + 查的地方',
      step,
      west: d1(de - n * step),
      north: d1(dn + n * step),
      rows: land.asciiMap(
        c,
        r,
        step,
        near.filter((x) => x.b.issue !== issue).map((x) => x.ring),
      ),
    },
    buildings: land.buildingsNear(c, r).slice(0, 30).map(shift),
    trees: land.treesNear(c, r).slice(0, 40).map(shift),
    openSites: land.openSites(c, r, 3, 10).map(shift),
    /** 提案（同一則問題的是別人想的其他方案，可以重疊；r：從中心最遠佔到幾公尺） */
    proposals: near.map(({ b, c: p, ring }) => ({
      id: b.id,
      name: nameFor(b, who),
      note: nameFor(b, who) === b.name ? b.note : '',
      sameProblem: b.issue === issue,
      e: Math.round(p[0] - o[0]),
      n: Math.round(p[1] - o[1]),
      r: Math.ceil(Math.max(0, ...ring.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])))),
    })),
  };
}
/** 查一塊地（Claude Code 當建造者時用的）：加上能用的形狀、材質、限制 */
export async function inspectLand(env: Env, lat: number, lng: number, radius: number, get: FetchJson = fetchWorld): Promise<unknown> {
  const r = await landReport(env, toEN(lat, lng), radius, get);
  return { ...r, at: { lat, lng, ...r.at }, rules: { limits: BUILD_LIMITS, parkGap: PARK_GAP_M, shapes: BUILD_SHAPES, mats: BUILD_MATS } };
}
