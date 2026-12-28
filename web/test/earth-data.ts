import { EarthGround } from '../src/earth-ground';
import type { EarthCell, EarthIndex } from '../src/earth-city3d';
import { TaxiRoads, type TaxiRoad } from '../src/taxi-road';
import { boxOf, decodeQ, Grid, inRing, type Pt } from '../src/woof-land';

/** 測試用：大安區、信義區、中山區的地球 3D 資料（public/earth3d），跟 earth-city3d.ts 一樣的讀法 */
const files = <T,>(m: Record<string, unknown>): Map<string, T> => new Map(Object.entries(m).map(([f, v]) => [/([^/]+)\.json$/.exec(f)![1], v as T]));
export const index = files<EarthIndex>(import.meta.glob('../public/earth3d/index.json', { eager: true, import: 'default' })).get('index')!;
export const ground = new EarthGround(index);
export const roadList: TaxiRoad[] = index.r.split(';').map((s) => {
  const i = s.indexOf(':');
  const [cls, w, , two, no, mid] = s.slice(0, i).split(',');
  return { cls, w: Number(w), two: two === '1', pts: decodeQ(s.slice(i + 1), index.q), ...(no ? { no: no.split('.').map(Number) } : {}), ...(mid ? { mid: mid.split('.').map(Number) } : {}) };
});
export const roads = new TaxiRoads(roadList);
export const cells = files<EarthCell>(import.meta.glob('../public/earth3d/c/*.json', { eager: true, import: 'default' }));
/** 房子：外圈、高、底離地 */
export const houses = [...cells.values()].flatMap((c) =>
  (c.b ? c.b.split(';') : []).map((b) => {
    const i = b.indexOf(':');
    const [h, mh, style] = b.slice(0, i).split(',');
    return { ring: decodeQ(b.slice(i + 1).split('/')[0], index.q), h: Number(h), mh: Number(mh), style };
  }),
);
const grid = new Grid<Pt[]>(20);
for (const b of houses) if (b.mh < 2.2 && b.style !== 'D') grid.add(boxOf(b.ring), b.ring);
export const inHouse = (p: Pt): boolean => grid.at(p).some((r) => inRing(p, r));
