/**
 * 汪星的作品（2026-12-16 使用者說要讓 Claude 理解汪星 3D 的世界、有能力自己建構；只能蓋在國館外面）：
 * 建造者用的工具——查一塊地（inspectLand）、蓋（addBuild）、改（updateBuild）、拆（removeBuild）、還原成以前的樣子（restoreBuild）、公開（setBuildPublic）。
 * 作品是資料不是程式，格式和檢查在 web/src/woof-build.ts、土地在 web/src/woof-land.ts（跟畫 3D 的同一份）。
 * 用管理 token（Claude Code 當建造者）或 3D 裡的建造小幫手（woofBuilder.ts）蓋；新蓋的先只有管理者（和請小幫手蓋的那個人）看得到，公開要管理者另外按
 */
import { BUILD_LIMITS, BUILD_MATS, BUILD_SHAPES, BuildSolids, expandParts, floating, freeFor, parseBuild, trisOf, worldFootprint, type BuildInput, type BuildPart, type Piece, type WoofBuild } from '../../web/src/woof-build';
import { creatureNotes, skeletonOf, tourOf } from '../../web/src/woof-creature';
import { boxOf, inRing, ringDist, toEN, toLL, WoofLand, type LandCell, type LandWorld, type Pt } from '../../web/src/woof-land';
import { ZHONGSHAN_PARK } from '../../web/src/zhongshan';
import type { Env } from './env';

/** 汪星的 3D 資料（網站上的靜態檔） */
const WORLD_BASE = 'https://current-radar.pages.dev/woof3d';
/** 離國館的外框至少幾公尺；兩個作品之間至少幾公尺 */
export const PARK_GAP_M = 5;
const BUILD_GAP_M = 1;
/** 佔的地高低差超過幾公尺就不收（作品是平的，斜坡上會一邊埋進去、一邊浮起來） */
const SLOPE_MAX_M = 3;
/** 最多幾個作品（防呆） */
export const BUILD_MAX = 300;
/** 查一塊地最多看多遠 */
const INSPECT_MAX_M = 400;

const PARK: Pt[] = ZHONGSHAN_PARK.outline.map(([lat, lng]) => toEN(lat, lng));
let world: LandWorld | null = null;
export type FetchJson = (path: string) => Promise<unknown>;
const fetchWorld: FetchJson = async (path) => {
  const r = await fetch(`${WORLD_BASE}/${path}`, { cf: { cacheTtl: 86_400, cacheEverything: true } });
  if (!r.ok) throw new Error(`woof3d/${path}: ${r.status}`);
  return r.json();
};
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
}
/** 誰在用：null 是管理者，其他人是裝置代碼的雜湊（登入的是帳號 id） */
export type Who = string | null;
const COLS = 'id, name, note, lat, lng, heading, parts, version, public';
const toBuild = (r: Row): WoofBuild => ({ ...r, parts: JSON.parse(r.parts) as BuildPart[], public: r.public === 1 });
/** 還在的作品，連誰請小幫手蓋的（只在伺服器裡用，不送出去） */
async function allBuilds(env: Env): Promise<Array<WoofBuild & { mine: boolean; device: Who }>> {
  const { results } = await env.DB.prepare(`SELECT ${COLS}, recipe IS NOT NULL AS mine, device_id FROM woof_builds WHERE removed = 0 ORDER BY id`).all<Row & { mine: number; device_id: Who }>();
  return (results ?? []).map(({ device_id, mine, ...r }) => ({ ...toBuild(r), mine: mine === 1, device: device_id }));
}
/** 還在的作品（all：管理者看的，連還沒公開的，asked 是別人用順幣請小幫手蓋的）；不是管理者的看得到公開的、自己請他蓋的（mine） */
export async function listBuilds(env: Env, all: boolean, device: Who = null): Promise<WoofBuild[]> {
  if (all) return (await allBuilds(env)).map(({ device: d, ...b }) => ({ ...b, asked: d !== null }));
  const { results } = await env.DB.prepare(`SELECT ${COLS}, device_id = ? AS own FROM woof_builds WHERE removed = 0 AND (public = 1 OR device_id = ?) ORDER BY id`).bind(device, device).all<Row & { own: number | null }>();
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

/** 這裡蓋得下嗎：佔的地每一公尺看一次，碰到國館、海、水、房子、馬路、別的作品，或太斜都不行；回傳哪裡不行（空的是可以） */
export function placeProblems(land: WoofLand, ring: Pt[], others: Array<{ id: number; name: string; ring: Pt[] }>, say: (p: Pt) => string = sayLL): string[] {
  if (ring.length < 3) return ['footprint is empty'];
  const box = boxOf(ring);
  const bad = new Map<string, { n: number; at: Pt }>();
  let [lo, hi] = [Infinity, -Infinity];
  const look = (p: Pt): void => {
    const note = (k: string): void => {
      const b = bad.get(k);
      if (b) b.n++;
      else bad.set(k, { n: 1, at: p });
    };
    const k = land.kindAt(p);
    if (k === 'park' || land.parkDist(p) < PARK_GAP_M) note('park');
    else if (k !== 'open' && k !== 'green') note(k);
    for (const o of others) if (ringDist(p, o.ring) < BUILD_GAP_M) note(`build #${o.id} ${o.name}`);
    const h = land.heightAt(p);
    [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
  };
  for (let x = Math.floor(box[0]); x <= box[2]; x++) for (let y = Math.floor(box[1]); y <= box[3]; y++) if (inRing([x, y], ring)) look([x, y]);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k < n; k++) look([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const WHY: Record<string, string> = {
    park: `國館裡面（和外框 ${PARK_GAP_M} 公尺內）不能蓋，只能蓋在國館外面`,
    sea: '蓋到海裡了',
    water: '蓋到水裡了',
    building: '跟房子重疊',
    road: '蓋到馬路上了',
    unknown: '這裡不是汪星的陸地',
  };
  const out = [...bad].map(([k, v]) => {
    return `${WHY[k] ?? `跟作品重疊：${k}`}（約 ${v.n} 平方公尺，例如 ${say(v.at)}）`;
  });
  if (hi - lo > SLOPE_MAX_M) out.push(`地太斜：佔的地高低差 ${(hi - lo).toFixed(1)} 公尺，最多 ${SLOPE_MAX_M} 公尺`);
  return out;
}

export interface SaveResult {
  build: WoofBuild;
  /** 給建造者看的：幾個零件、畫出來多少三角形、浮在半空的零件（不擋，要浮著也可以）、佔的地最低最高比中心低多少高多少、生物的提醒 */
  report: { parts: number; pieces: number; tris: number; floating: number[]; ground: [number, number]; notes: string[] };
}
/** 存的時候另外帶的：配方（建造小幫手寫的，之後改才看得懂）、位置怎麼寫 */
export interface SaveMore {
  recipe?: string | null;
  say?: (p: Pt) => string;
  /** 誰請他蓋的（沒寫是管理者） */
  who?: Who;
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
async function check(env: Env, raw: unknown, id: number | null, get: FetchJson, { say, who = null }: SaveMore): Promise<{ build: BuildInput; report: SaveResult['report'] } | SaveError> {
  const r = parseBuild(raw);
  if ('errors' in r) return r;
  const b = r.build;
  const pieces = expandParts(b.parts);
  const c = toEN(b.lat, b.lng);
  const land = await loadLand(c, BUILD_LIMITS.radius + 10, get);
  const others = (await allBuilds(env)).filter((o) => o.id !== id).map((o) => ({ id: o.id, name: nameFor(o, who), ring: ringOf(o) }));
  const ring = worldFootprint(b, c, pieces);
  const errors = placeProblems(land, ring, others, say);
  if (errors.length) return { errors };
  const hs = ring.map((p) => Math.round((land.heightAt(p) - land.heightAt(c)) * 100) / 100);
  return { build: b, report: { parts: b.parts.length, pieces: pieces.length, tris: pieces.reduce((a, p) => a + trisOf(p), 0), floating: floating(pieces), ground: [Math.min(0, ...hs), Math.max(0, ...hs)], notes: lifeNotes(pieces, id ?? 1) } };
}

/** 蓋一個新的（先只有管理者看得到） */
export async function addBuild(env: Env, raw: unknown, now: number, get: FetchJson = fetchWorld, more: SaveMore = {}): Promise<SaveResult | SaveError> {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM woof_builds WHERE removed = 0').first<{ n: number }>();
  if ((n?.n ?? 0) >= BUILD_MAX) return { errors: [`too many builds: max ${BUILD_MAX}`] };
  const r = await check(env, raw, null, get, more);
  if ('errors' in r) return r;
  const b = r.build;
  const row = await env.DB.prepare(`INSERT INTO woof_builds (name, note, lat, lng, heading, parts, recipe, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${COLS}`)
    .bind(b.name, b.note, b.lat, b.lng, b.heading, JSON.stringify(b.parts), more.recipe ?? null, more.who ?? null, now, now)
    .first<Row>();
  if (!row) return { errors: ['insert failed'] };
  return { build: toBuild(row), report: r.report };
}
/** 改之前的樣子留一份、換成新的（版本加一）；recipe 是新的配方，undefined 是照舊（零件沒換） */
async function swap(env: Env, old: WoofBuild, b: BuildInput, recipe: string | null | undefined, now: number): Promise<WoofBuild | null> {
  const [, res] = await env.DB.batch<Row>([
    env.DB.prepare(
      'INSERT OR REPLACE INTO woof_build_versions (build_id, version, name, note, lat, lng, heading, parts, recipe, created_at) SELECT id, version, name, note, lat, lng, heading, parts, recipe, ? FROM woof_builds WHERE id = ? AND version = ?',
    ).bind(now, old.id, old.version),
    env.DB.prepare(
      `UPDATE woof_builds SET name = ?, note = ?, lat = ?, lng = ?, heading = ?, parts = ?${recipe === undefined ? '' : ', recipe = ?'}, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND removed = 0 RETURNING ${COLS}`,
    ).bind(
      b.name,
      b.note,
      b.lat,
      b.lng,
      b.heading,
      JSON.stringify(b.parts),
      ...(recipe === undefined ? [] : [recipe]),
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
  const r = await check(env, { name, note, lat, lng, heading, parts, ...((raw ?? {}) as object) }, id, get, more);
  if ('errors' in r) return r;
  // 換了零件、沒給配方的：舊的配方對不上了，拿掉
  const newParts = (raw as { parts?: unknown } | null)?.parts !== undefined;
  const build = await swap(env, old, r.build, more.recipe !== undefined ? more.recipe : newParts ? null : undefined, now);
  return build ? { build, report: r.report } : { errors: ['someone changed it at the same time, read it again'] };
}
/** 有哪幾版可以還原（新的在前） */
export async function buildVersions(env: Env, id: number): Promise<Array<{ version: number; name: string; created_at: number }>> {
  const { results } = await env.DB.prepare('SELECT version, name, created_at FROM woof_build_versions WHERE build_id = ? ORDER BY version DESC LIMIT 50').bind(id).all<{ version: number; name: string; created_at: number }>();
  return results ?? [];
}
/** 還原成以前的某一版（現在的樣子也留一份；位置照樣檢查，旁邊後來蓋了別的會說） */
export async function restoreBuild(env: Env, id: number, version: number, now: number, get: FetchJson = fetchWorld, who: Who = null): Promise<SaveResult | SaveError | null> {
  const v = await env.DB.prepare('SELECT name, note, lat, lng, heading, parts, recipe FROM woof_build_versions WHERE build_id = ? AND version = ?')
    .bind(id, version)
    .first<Omit<Row, 'id' | 'version' | 'public'> & { recipe: string | null }>();
  if (!v) return null;
  const { recipe, ...b } = v;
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
  if (b.public) return '已經公開了，不能再改';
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
/** 查一塊地（Claude Code 當建造者時用的）：加上能用的形狀、材質、限制 */
export async function inspectLand(env: Env, lat: number, lng: number, radius: number, get: FetchJson = fetchWorld): Promise<unknown> {
  const r = await landReport(env, toEN(lat, lng), radius, get);
  return { ...r, at: { lat, lng, ...r.at }, rules: { limits: BUILD_LIMITS, parkGap: PARK_GAP_M, slopeMax: SLOPE_MAX_M, shapes: BUILD_SHAPES, mats: BUILD_MATS } };
}
