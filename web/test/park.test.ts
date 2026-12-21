import { afterEach, describe, expect, it, vi } from 'vitest';
import { RADAR_GEOM } from '../src/radar';
import { parkPlaceName, personOk, ARRIVE_MS, arriveRocket, DEPART_MS, departRocket, EARTH, earthParkSvg, HATCH_CENTER, nearPark, PARK_DOGS, PARK_YARD, PARK_MIN_KM, parkAreas, parkYard, setSniffMarks, XIAOFA_AVOID, XIAOFA_NATURE, XIAOFA_RARE, parkGeom, parkTexture, resetRocket, rocketNow, STOW_MS, stowRocket, SUMMON_MS, summonRocket } from '../src/park';
import { ZHONGSHAN_PARK } from '../src/zhongshan';
import { bodyBearing, spaceMarkup, toWoof } from '../src/space';
import { dogHeight, MALTESE } from '../src/dog';
import { Dog, NATURE, type DogNature, type DogSeg, PEE_GAP_MS } from '../src/dogs';

const { c: C, inner: INNER } = RADAR_GEOM;
/** 白天（中午 12 點）：不受跑測試是幾點影響 */
const noon = (): number => 12;
/** 固定的亂數：每次跑測試結果一樣 */
const seeded = (seed: number) => (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const hall: [number, number] = [25.0400096, 121.5602923];
const lawn: [number, number] = [25.0383215, 121.5608674];
const pond: [number, number] = [25.039066, 121.56026];
const lake: [number, number] = [25.0384268, 121.5593159];
const island: [number, number] = [25.0383369, 121.558924];
const at = (km: number, [lat, lng]: [number, number]): string => earthParkSvg({ lat, lng }, km);
/** 這個 class 的每一條 path 加起來有幾個 M（幾塊） */
const countAll = (m: string, cls: string): number =>
  [...m.matchAll(new RegExp(`class="${cls}"[^>]* d="([^"]*)"`, 'g'))].reduce((n, x) => n + (x[1].match(/M/g) ?? []).length, 0);
/** 點在不在一圈裡面（射線法） */
const ringHas = (r: Array<[number, number]>, y: number, x: number): boolean =>
  r.reduce((on, [yi, xi], i) => {
    const [yj, xj] = r[(i + r.length - 1) % r.length];
    return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi ? !on : on;
  }, false);
const count = (m: string, cls: string): number => (new RegExp(`class="${cls}"[^>]* d="([^"]*)"`).exec(m)?.[1].match(/M/g) ?? []).length;
/** 地球的雷達上的畫法（北在上，跟 earthParkSvg 一樣） */
const earthCanvas = (km: number, [lat, lng]: [number, number]) => {
  const ppm = INNER / (km * 1000);
  return { ppm, center: { lat, lng }, rx: C, ry: C, at: (a: number, b: number): [number, number] => [C + (b - lng) * EARTH.mx(lat) * ppm, C - (a - lat) * EARTH.my * ppm] };
};

describe('地球的雷達上的中山公園（跟汪星共用一份）', () => {
  // 火箭是 park.ts 裡的狀態：每個測試完都收掉（中途失敗也不會影響下一個）
  afterEach(() => {
    vi.unstubAllGlobals();
    resetRocket();
  });

  it('lets the radar zoom in to 0.5 m only around the park', () => {
    expect(nearPark(...hall)).toBe(true);
    expect(nearPark(...lake)).toBe(true);
    // 台北車站
    expect(nearPark(25.0478, 121.517)).toBe(false);
    expect(PARK_MIN_KM * 1000).toBeLessThan(1);
  });

  it('draws the same layers as on 汪星 at the same zoom', () => {
    // 汪星外圈 1 km 跟地球外圈 1 km 一樣每公尺 0.164 像素
    const [la, ln] = toWoof(hall);
    const woof = spaceMarkup({ center: { lat: 25.04, lng: 121.52 }, land: [], when: new Date('2026-10-28T08:00:00Z'), scaleKm: 1, rg: 164, view: { focus: 'woof', yaw: (-ln * Math.PI) / 180, pitch: (la * Math.PI) / 180 } });
    const layers = (m: string): string[] => [...m.matchAll(/class="(park-[^"]*)"/g)].map((x) => x[1]);
    expect(layers(at(1, hall))).toEqual(layers(woof));
    const roof = /^park-(roof|ridge|tile)/;
    expect(layers(at(1, hall)).filter((x) => !roof.test(x))).toEqual(['park-area', 'park-edge', 'park-lawn', 'park-pond', 'park-green', 'park-water', 'park-rim-edge', 'park-rim', 'park-rim-outer', 'park-path street-minor', 'park-flag-base', 'park-bridge-edge', 'park-bridge-rail', 'park-bridge', 'park-tree', 'park-building']);
    // 樹（照正射影像的樹冠範圍排的）：外圈 1 km 每一棵都是一個圓點；拉近（外圈 40 公尺）樹冠有影子、亮的一塊和一叢叢葉子
    expect(countAll(at(1, hall), 'park-tree')).toBe(ZHONGSHAN_PARK.trees.length);
    expect(ZHONGSHAN_PARK.trees.length).toBeGreaterThan(500);
    const grove: [number, number] = [25.0388, 121.5609];
    expect(layers(at(0.04, grove))).toEqual(expect.arrayContaining(['park-tree-shade', 'park-tree', 'park-tree-lit', 'park-tree-clump']));
    // 樹都在公園裡
    for (const [lat, lng] of ZHONGSHAN_PARK.trees) expect(ringHas(ZHONGSHAN_PARK.outline, lat, lng)).toBe(true);
    // 旗台：旗桿正中間約 6 公尺見方（照正射影像量的）
    const fb = ZHONGSHAN_PARK.flagBase.map(([lat, lng]) => [(lng - 121.5602) * EARTH.mx(25.0385), (lat - 25.0385) * EARTH.my]);
    for (let k = 0; k < 4; k++) expect(Math.hypot(fb[(k + 1) % 4][0] - fb[k][0], fb[(k + 1) % 4][1] - fb[k][1])).toBeCloseTo(6, 0);
    // 映池旁邊那一圈可以坐的石頭邊：拉近（外圈 20 公尺）有一塊塊石頭的接縫
    const pool: [number, number] = [25.039066, 121.56026];
    expect(layers(at(0.02, pool))).toEqual(expect.arrayContaining(['park-rim-edge', 'park-rim', 'park-rim-joint']));
    // 翠湖的曲橋（照使用者給的照片）：淺色的邊、紅色欄杆、灰色橋面，拉近到橋上（外圈 20 公尺）有白色石柱；整片水泥沒有石板
    const bridge: [number, number] = [25.0385, 121.55899];
    expect(layers(at(0.02, bridge))).toEqual(expect.arrayContaining(['park-bridge-edge', 'park-bridge-rail', 'park-bridge', 'park-bridge-post']));
    expect(layers(at(0.02, bridge))).not.toContain('park-bridge-slab');
    // 屋頂（照正射影像的顏色、樣子）：國父紀念館是黃色琉璃瓦、有屋脊，其他照屋頂的顏色填（同一個顏色合成一條），整棟被樹蓋住的不畫；外圈 1 km 還沒有瓦溝
    const roofs = layers(at(1, hall)).filter((x) => roof.test(x));
    expect(roofs.filter((x) => x === 'park-roof hall')).toHaveLength(1);
    expect(roofs.filter((x) => x === 'park-roof').length).toBeGreaterThan(5);
    // 國父紀念館中間紅褐色的平頂（照正射影像）
    expect(roofs).toContain('park-roof-flat');
    const under = ZHONGSHAN_PARK.roofStyle.filter(([, st]) => st === 'under').length;
    expect(countAll(at(1, hall), 'park-roof')).toBe(ZHONGSHAN_PARK.buildings.length - 1 - under);
    expect(roofs).toContain('park-ridge hall');
    expect(roofs.some((x) => x.startsWith('park-tile'))).toBe(false);
    // 拉近到國父紀念館上面（外圈 20 公尺）：正中間是平頂的分格和天窗，旁邊斜的黃色琉璃瓦有一條條瓦溝
    expect(layers(at(0.02, hall))).toEqual(expect.arrayContaining(['park-roof-flat', 'park-roof-grid', 'park-roof-sky']));
    expect(count(at(0.02, [hall[0], hall[1] - 0.0004]), 'park-tile hall')).toBeGreaterThan(50);
    // 拉近到銅像旁邊（25 公尺）：兩邊都有草和整座銅像
    const statue: [number, number] = [25.040048, 121.5594];
    const [sa, sn] = toWoof(statue);
    const near = spaceMarkup({ center: { lat: 25.04, lng: 121.52 }, land: [], when: new Date('2026-10-28T08:00:00Z'), scaleKm: 0.025, rg: 164, view: { focus: 'woof', yaw: (-sn * Math.PI) / 180, pitch: (sa * Math.PI) / 180 } });
    // 國父紀念館的屋頂剛好在畫面邊上（兩邊裁的方法不一樣），屋頂另外比
    expect(layers(at(0.025, statue)).filter((x) => !roof.test(x))).toEqual(layers(near).filter((x) => !roof.test(x)));
    expect(layers(near)).toContain('park-grass');
    expect(near).toContain('class="statue-stone-front"');
  });

  it('shows the park only when it is on the radar', () => {
    expect(at(1, [25.0478, 121.517])).toBe('');
    // 18 km 內畫範圍，1.8 km 內才畫裡面的東西
    expect(at(18, hall)).toContain('class="park-area"');
    expect(at(18, hall)).not.toContain('park-building');
    expect(at(30, hall)).toBe('');
    for (const cls of ['park-edge', 'park-green', 'park-water', 'park-path street-minor', 'park-building']) expect(at(1, hall)).toMatch(new RegExp(`class="${cls}" d="M`));
  });

  it('draws 孫中山銅像 sitting just east of the middle lawn in the square plaza, level with its middle', () => {
    const statue: [number, number] = [25.040048, 121.5594];
    /** 銅像站的地方（畫面上）和放大幾倍（每公尺幾像素） */
    const place = (m: string): number[] => /class="park-statue" data-at="([-\d.]+) ([-\d.]+)"><circle class="statue-hit"[^>]*\/><g transform="translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)"/.exec(m)!.slice(1).map(Number);
    // 照真的大小：拉遠到約 500 公尺外看不到，再近一點是一個點，拉近到約 28 公尺內才畫出整座銅像（每公尺幾像素就放大幾倍）
    expect(at(1, statue)).not.toContain('park-statue');
    expect(at(0.3, statue)).toMatch(/class="park-statue" data-at="200.0 200.0"><circle class="statue-dot" cx="200.0" cy="200.0" r="1.2" \/>/);
    expect(at(0.03, statue)).toMatch(/class="statue-dot"[^>]* r="4.0"/);
    const [ax, ay, x, y, k] = place(at(0.025, statue));
    expect([ax, ay, x, y]).toEqual([C, C, C, C]);
    expect(k).toBeCloseTo(INNER / 25, 2);
    expect(place(at(0.005, statue))[4]).toBeCloseTo(INNER / 5, 0);
    // 立體的人形：石頭台座三面、坐在椅子上的銅像；整座畫出來才點得到
    expect(at(0.03, statue)).not.toContain('statue-hit');
    for (const cls of ['statue-stone-front', 'statue-stone-top', 'statue-stone-side', 'statue-chair', 'statue-body', 'statue-arm', 'statue-hit']) expect(at(0.025, statue)).toContain(`class="${cls}`);
    // 廣場中間那塊草皮（約 8 公尺見方）的東邊外面 3 公尺內、南北對齊草皮的中間
    const g = parkGeom(EARTH);
    const mid = g.lawns.find((r) => r.length === 4 && r.some((p) => Math.abs(p[0] - statue[0]) < 0.0001 && Math.abs(p[1] - statue[1]) < 0.0001))!;
    const east = Math.max(...mid.map((p) => p[1]));
    const mx = EARTH.mx(statue[0]);
    expect((statue[1] - east) * mx).toBeGreaterThan(1);
    expect((statue[1] - east) * mx).toBeLessThan(3);
    expect(Math.abs(statue[0] - mid.reduce((s, p) => s + p[0], 0) / 4) * EARTH.my).toBeLessThan(0.5);
    // 拉近到別的地方、看不到就不畫
    expect(at(0.01, hall)).not.toContain('park-statue');
    expect(at(2, hall)).not.toContain('park-statue');
  });

  it('puts the dogs somewhere on a lawn, only on 汪星', () => {
    /** 汪星正中間轉到台北的這個地方、外圈 km 公里 */
    const woofAt = (km: number, p: [number, number]): string => {
      const [la, ln] = toWoof(p);
      return spaceMarkup({ center: { lat: 25.04, lng: 121.52 }, land: [], when: new Date('2026-10-28T08:00:00Z'), scaleKm: km, rg: 164, view: { focus: 'woof', yaw: (-ln * Math.PI) / 180, pitch: (la * Math.PI) / 180 } });
    };
    const inRing = ([y, x]: [number, number], r: Array<[number, number]>): boolean => r.reduce((on, [yi, xi], i) => {
      const [yj, xj] = r[(i + r.length - 1) % r.length];
      return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi ? !on : on;
    }, false);
    // 每次抽到的地方：草皮的在那一塊草皮裡面，步道、旗台的在公園裡（下面再看走不走得到），不在發射口（約 8 公尺見方）和銅像旁邊，散在很多塊地方上
    let seed = 7;
    const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const lawns = ZHONGSHAN_PARK.green.length;
    const spots = Array.from({ length: 200 }, () => PARK_YARD.anywhere(rand)!);
    for (const { ring, at } of spots) {
      expect(ring < lawns ? inRing(at, ZHONGSHAN_PARK.green[ring]) : inRing(at, ZHONGSHAN_PARK.outline)).toBe(true);
      expect(Math.hypot((at[0] - HATCH_CENTER[0]) * EARTH.my, (at[1] - HATCH_CENTER[1]) * EARTH.mx(at[0]))).toBeGreaterThan(6);
    }
    expect(new Set(spots.map((s) => s.ring)).size).toBeGreaterThan(15);
    // 步道跟草皮一樣會待（照面積，約兩成）
    /** 這一點狗走得到嗎：在翠湖的曲橋上；或不在建築、水裡（橋接到的小島不算水），在草皮裡或在步道上 */
    const m = (p: [number, number]): [number, number] => [(p[1] - 121.5596) * EARTH.mx(25.0394), (p[0] - 25.0394) * EARTH.my];
    /** 離這些線（公尺）多近 */
    const near = (p: [number, number], lines: Array<Array<[number, number]>>, d: number): boolean => {
      const [x, y] = m(p);
      return lines.some((l) => l.some((q, i) => {
        if (!i) return false;
        const [ax, ay] = m(l[i - 1]);
        const [bx, by] = m(q);
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
        return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) <= d;
      }));
    };
    // 步道兩邊 1.2 公尺（每 0.5 公尺看一次，草皮和步道之間不到半公尺的縫多留一點）；橋面中線兩邊 0.7 公尺
    const nearPath = (p: [number, number]): boolean => near(p, ZHONGSHAN_PARK.paths, 1.5);
    const onBridge = (p: [number, number]): boolean => near(p, ZHONGSHAN_PARK.bridges, 0.75);
    const linked = (island: Array<[number, number]>): boolean =>
      ZHONGSHAN_PARK.bridges.some((l) => [l[0], l[l.length - 1]].some((q) => inRing(q, island) || near(q, [[...island, island[0]]], 1.5)));
    const inWater = (p: [number, number]): boolean => ZHONGSHAN_PARK.water.some(([outer, ...islands]) => inRing(p, outer) && !islands.some((r) => linked(r) && inRing(p, r)));
    // 旗台上去得了，旗桿的底座（離旗桿 1.5 公尺內）上不去
    const onPole = (p: [number, number]): boolean => Math.hypot(...([0, 1] as const).map((k) => m(p)[k] - m(ZHONGSHAN_PARK.flagpole)[k]) as [number, number]) < 1.45;
    // 碑林的花台不進去；碑林的平台石板地走得到（銅像旁邊 1.3 公尺內不行）
    const inBed = (p: [number, number]): boolean => ZHONGSHAN_PARK.flowerBeds.some((i) => inRing(p, ZHONGSHAN_PARK.green[i]));
    const onPlaza = (p: [number, number]): boolean => inRing(p, ZHONGSHAN_PARK.statuePlaza) && Math.hypot(m(p)[0] - m(ZHONGSHAN_PARK.statue)[0], m(p)[1] - m(ZHONGSHAN_PARK.statue)[1]) >= 1.3;
    const walkable = (p: [number, number]): boolean =>
      !onPole(p) &&
      (onBridge(p) ||
        (!ZHONGSHAN_PARK.buildings.some((r) => inRing(p, r)) && !inWater(p) && !inBed(p) && (ZHONGSHAN_PARK.green.some((r) => inRing(p, r)) || inRing(p, ZHONGSHAN_PARK.flagBase) || onPlaza(p) || nearPath(p))));
    /** 照轉折點走過去，每 0.5 公尺都走得到 */
    const walkedOk = (from: [number, number], path: Array<[number, number]>): boolean =>
      path.every((to, i) => {
        const a = i ? path[i - 1] : from;
        const n = Math.max(1, Math.ceil(Math.hypot(m(to)[0] - m(a)[0], m(to)[1] - m(a)[1]) / 0.5));
        return Array.from({ length: n + 1 }, (_, k) => [a[0] + ((to[0] - a[0]) * k) / n, a[1] + ((to[1] - a[1]) * k) / n] as [number, number]).every(walkable);
      });
    const routeLen = (from: [number, number], path: Array<[number, number]>): number => path.reduce((s, p, i) => s + Math.hypot(m(p)[0] - m(i ? path[i - 1] : from)[0], m(p)[1] - m(i ? path[i - 1] : from)[1]), 0);
    for (const { at } of spots) expect(walkable(at)).toBe(true);
    // 直直走：穿過紀念館（建築）、橫越廣場走不到；同一塊草皮裡走得到
    expect(PARK_YARD.canWalk!([25.0402, 121.5597], [25.0402, 121.5606])).toBe(false);
    expect(PARK_YARD.canWalk!([25.0391, 121.5594], [25.0391, 121.5609])).toBe(false);
    // 翠湖的曲橋：橋上（水上）走得到，旁邊的水裡走不到；從北岸過橋、走過小島、再過另一座橋到南岸
    const [north, south] = ZHONGSHAN_PARK.bridges;
    for (const l of ZHONGSHAN_PARK.bridges) l.forEach((q, i) => i && expect(PARK_YARD.canWalk!(l[i - 1], q)).toBe(true));
    expect(PARK_YARD.canWalk!(north[1], [north[1][0], north[1][1] + 0.00004])).toBe(false);
    const shore = north[north.length - 1];
    const across = PARK_YARD.route!(shore, south[south.length - 1], 80);
    expect(across).not.toBeNull();
    expect(walkedOk(shore, across!)).toBe(true);
    // 照步道走到附近另一塊草皮（最多 32 公尺）：每 0.5 公尺都在草地或步道上，不穿過建築、水池、廣場
    let crossed = 0;
    for (const { ring, at } of spots.slice(0, 80)) {
      const o = PARK_YARD.elsewhere(ring, at, rand);
      if (!o) continue;
      crossed++;
      const to = o.path[o.path.length - 1];
      expect(o.ring).not.toBe(ring);
      expect(o.ring < lawns ? inRing(to, ZHONGSHAN_PARK.green[o.ring]) : walkable(to)).toBe(true);
      expect(routeLen(at, o.path)).toBeLessThanOrEqual(32.5);
      expect(walkedOk(at, o.path)).toBe(true);
    }
    expect(crossed).toBeGreaterThan(20);
    // 照步道走到附近的湖邊喝水：站在岸上（草地或步道上，離水不到半公尺），面向水裡
    let drank = 0;
    for (const { at } of spots) {
      const w = PARK_YARD.water!(at, rand);
      if (!w) continue;
      drank++;
      const shore = w.path[w.path.length - 1];
      expect(ZHONGSHAN_PARK.water.find((p) => inRing(w.face, p[0]))).toBeDefined();
      expect(Math.hypot((w.face[0] - shore[0]) * EARTH.my, (w.face[1] - shore[1]) * EARTH.mx(at[0]))).toBeLessThan(0.8);
      expect(walkedOk(at, w.path)).toBe(true);
    }
    expect(drank).toBeGreaterThan(2);
    // 小法兩小時：每一段走過的路都在草地或步道上（不進建築、不下水、不橫越廣場），也不去公園最右上那一區
    const xiaofa = new Dog({ id: 'xiaofa-sim', name: '小法', look: MALTESE, yard: PARK_DOGS[0].yard, hour: noon });
    xiaofa.place(rand, 0);
    const segs = new Map<number, NonNullable<Dog['seg']>>();
    for (let t = 0; t <= 2 * 3_600_000; t += 500) {
      const d = xiaofa.now(t, rand);
      segs.set(d.seg.start, d.seg);
    }
    const legs = [...segs.values()];
    expect(legs.filter((x) => x.cross).length).toBeGreaterThan(3);
    for (const x of legs) {
      expect(walkedOk(x.from, [x.to])).toBe(true);
      expect(inRing(x.from, XIAOFA_AVOID) || inRing(x.to, XIAOFA_AVOID)).toBe(false);
    }
    // 一般的公園（沒有不去的地方）抽得到那一區
    expect(Array.from({ length: 400 }, () => PARK_YARD.anywhere(rand)!).some(({ at }) => inRing(at, XIAOFA_AVOID))).toBe(true);
    expect(Array.from({ length: 400 }, () => PARK_DOGS[0].yard.anywhere(rand)!).some(({ at }) => inRing(at, XIAOFA_AVOID))).toBe(false);
    // 小法不太會去國父紀念館後面：比一般的狗少很多，但不是完全不去
    const behind = (yard: typeof PARK_YARD): number => Array.from({ length: 3000 }, () => yard.anywhere(rand)!).filter(({ at }) => inRing(at, XIAOFA_RARE)).length;
    const [plain, xiaofaBehind] = [behind(PARK_YARD), behind(PARK_DOGS[0].yard)];
    expect(plain).toBeGreaterThan(40);
    expect(xiaofaBehind).toBeGreaterThan(0);
    expect(xiaofaBehind).toBeLessThan(plain * 0.3);
    // 小法常出現在碑林（銅像廣場的平台）：一開始放在哪抽到碑林的比一般的狗多很多
    const atPlaza = (yard: typeof PARK_YARD): number => Array.from({ length: 600 }, () => yard.anywhere(rand)!).filter(({ at }) => inRing(at, ZHONGSHAN_PARK.statuePlaza)).length;
    const [plainPlaza, xiaofaPlaza] = [atPlaza(PARK_YARD), atPlaza(PARK_DOGS[0].yard)];
    expect(xiaofaPlaza).toBeGreaterThan(40);
    expect(xiaofaPlaza).toBeGreaterThan(plainPlaza * 5);
    // 樹下少停：公園大半在樹冠底下，抽要待在哪的大多是空地（樹下只留約 15%），但不是完全不去
    const shaded = ([lat, lng]: [number, number]): boolean => ZHONGSHAN_PARK.trees.some(([y, x, r]) => Math.hypot((lng - x) * 111_320 * Math.cos((25.0394 * Math.PI) / 180), (lat - y) * 110_574) < r);
    const stops = Array.from({ length: 1000 }, () => PARK_YARD.anywhere(rand)!);
    const shadeShare = stops.filter(({ at }) => shaded(at)).length / stops.length;
    expect(shadeShare).toBeGreaterThan(0.01);
    expect(shadeShare).toBeLessThan(0.2);
    // 待在步道、旗台上的：抽得到、走得到，旗台上的不在旗桿底座上
    const kinds = parkAreas().map((x) => x.kind);
    const many = Array.from({ length: 2000 }, () => PARK_YARD.anywhere(rand)!);
    const onPaths = many.filter(({ ring }) => kinds[ring] === 'path');
    expect(onPaths.length / many.length).toBeGreaterThan(0.1);
    expect(onPaths.length / many.length).toBeLessThan(0.35);
    for (const { at } of onPaths.slice(0, 100)) expect(walkable(at)).toBe(true);
    const deck = kinds.indexOf('deck');
    const decks = Array.from({ length: 50 }, () => PARK_YARD.within(deck, rand)!);
    for (const at of decks) {
      expect(inRing(at, ZHONGSHAN_PARK.flagBase)).toBe(true);
      expect(onPole(at)).toBe(false);
    }
    // 在步道上走來走去：在現在這裡附近（前後 15 公尺）抽
    const [pathRing, pathAt] = [onPaths[0].ring, onPaths[0].at];
    for (let i = 0; i < 20; i++) {
      const to = PARK_YARD.within(pathRing, rand, pathAt);
      if (to) expect(Math.hypot(m(to)[0] - m(pathAt)[0], m(to)[1] - m(pathAt)[1])).toBeLessThan(17);
    }
    // 小法跑兩小時也會在步道上待著（停下來休息）
    expect(legs.some((x) => kinds[x.ring] === 'path' && x.do !== 'walk' && x.do !== 'run')).toBe(true);
    void parkYard;
    // 現在是使用者的馬爾濟斯小法，約 0.38 公尺高（坐著的銅像腳的一半高）
    expect(PARK_DOGS.map((d) => [d.name, d.look.name])).toEqual([['小法', '馬爾濟斯']]);
    expect(dogHeight(PARK_DOGS[0].look)).toBeCloseTo(0.38, 2);
    const dog = PARK_DOGS[0].place(rand).from;
    // 地球的雷達上沒有
    expect(at(0.005, dog)).not.toContain('woof-dog');
    // 汪星：拉遠到約 500 公尺外看不到，再近是一個點（外圈 0.5 km 內雷達掃到時亮一下，再遠不亮），拉近到約 30 公尺內畫出整隻 3D 的狗、點得到（名字不顯示）
    expect(woofAt(1, dog)).not.toContain('woof-dog');
    expect(woofAt(0.52, dog)).not.toContain('woof-dog');
    expect(woofAt(0.49, dog)).toMatch(/<circle class="dog-dot sweep-lit" data-glint="strong"/);
    expect(woofAt(0.3, dog)).toMatch(/class="woof-dog stand" data-dog="xiaofa" style="--t:-?\d+ms;--ms:\d+ms"><g class="dog-go"><circle class="dog-dot sweep-lit"/);
    expect(woofAt(0.04, dog)).toContain('dog-dot');
    // 點跟銅像的點一樣大
    const dotR = (svg: string, cls: string): number => Number(new RegExp(`class="${cls}"[^>]*? cx="[\\d.]+" cy="[\\d.]+" r="([\\d.]+)"`).exec(svg)![1]);
    expect(dotR(woofAt(0.3, dog), 'dog-dot sweep-lit')).toBe(dotR(woofAt(0.3, [25.040048, 121.5594]), 'statue-dot'));
    expect(woofAt(0.028, dog)).toContain('woof-dog full');
    const full = woofAt(0.005, dog);
    expect(full).not.toContain('小法');
    expect(full).toMatch(/<g data-glint="strong" class="sweep-lit woof-dog full stand" data-dog="xiaofa" data-path="[-\d. ]+" data-at="[\d.]+ [\d.]+" data-flip="no"><circle class="dog-hit"/);
    for (const part of ['body', 'head', 'muzzle', 'nose', 'ear1', 'ear-1', 'tail0', 'legfl', 'leghrpaw']) expect(full).toContain(`data-part="${part}"`);
    // 狗畫在樹的下面（走到樹下被樹冠蓋住）、橋的上面
    const wide = woofAt(0.3, dog);
    expect(wide.indexOf('woof-dog')).toBeLessThan(wide.indexOf('park-tree'));
    expect(wide.indexOf('woof-dog')).toBeGreaterThan(wide.indexOf('park-bridge'));
    const [ax, ay] = /data-at="([\d.]+) ([\d.]+)"/.exec(full)!.slice(1).map(Number);
    expect(Math.hypot(ax - C, ay - C)).toBeLessThan(2);
    // 在畫面外面就不畫
    expect(woofAt(0.005, hall)).not.toContain('woof-dog');
    // 雷達掃到時明顯地亮一下：空地上、走到樹下（被樹冠蓋住）都是，點、整隻都是
    expect(woofAt(0.3, dog)).toMatch(/<circle class="dog-dot sweep-lit" data-glint="strong"/);
    const keep = PARK_DOGS[0].seg;
    const tree: [number, number] = [25.03992, 121.559261];
    PARK_DOGS[0].seg = { ...keep!, from: tree, to: tree };
    expect(woofAt(0.3, tree)).toMatch(/<circle class="dog-dot sweep-lit" data-glint="strong"/);
    expect(woofAt(0.005, tree)).toContain('<g data-glint="strong" class="sweep-lit woof-dog full ');
    PARK_DOGS[0].seg = keep;
  });

  it('小法 walks to a lamp, bench or tree and stops there to sniff, then walks on (no sniffing while walking)', () => {
    expect(PARK_DOGS[0].nature).toBe(XIAOFA_NATURE);
    expect(XIAOFA_NATURE.nose).toBe(0);
    expect(XIAOFA_NATURE.spot).toBeGreaterThan(0.5);
    expect(NATURE.spot).toBe(0);
    for (const k of ['speed', 'reach', 'again', 'run', 'cross', 'crossRun', 'drink', 'afterRun', 'glance', 'sleep', 'night', 'nap'] as const) expect(XIAOFA_NATURE[k]).toEqual(NATURE[k]);
    // 不在空地上停下來聞：一般的狗停下來聞的那一半改成接著走，其他停下來做的事比例不變
    expect(XIAOFA_NATURE.stays.sniff).toBe(0);
    for (const k of ['stand', 'idle', 'sit', 'lie', 'stretch'] as const) expect(XIAOFA_NATURE.stays[k]).toBe(NATURE.stays[k]);
    expect(XIAOFA_NATURE.stop).toBeCloseTo(NATURE.stop / 2, 6);
    // 白天偶爾暴衝繞圈（影片前五秒）
    expect(XIAOFA_NATURE.zoomies).toBeGreaterThan(0);
    // 中午走三小時
    const rand = seeded(5);
    const dog = new Dog({ id: 'sniff-spots', name: '測試', look: MALTESE, yard: PARK_DOGS[0].yard, nature: XIAOFA_NATURE, hour: noon });
    dog.place(rand, 0);
    const byStart = new Map<number, DogSeg>();
    for (let t = 0; t <= 3 * 3_600_000; t += 500) {
      const d = dog.now(t, rand);
      byStart.set(d.seg.start, d.seg);
    }
    const segs = [...byStart.values()].sort((a, b) => a.start - b.start);
    const m = (a: [number, number], b: [number, number]): number => dog.yard.metres(a, b);
    // 不邊走邊聞
    expect(segs.some((x) => x.nose)).toBe(false);
    // 走到樹旁邊（樹幹 0.1～0.4 公尺粗，站在離樹幹 0.32 公尺）、轉向它停下來聞，每次 6～12 秒（聞久一點）
    const spots = segs.map((x, i) => [x, i] as const).filter(([x]) => x.do === 'sniff' && x.goal === 'sniff');
    expect(spots.length).toBeGreaterThan(20);
    const trees = ZHONGSHAN_PARK.trees.map(([lat, lng]): [number, number] => [lat, lng]);
    for (const [x, i] of spots) {
      expect(trees.some((t) => m(t, x.face!) < 0.01)).toBe(true);
      expect(m(x.from, x.face!)).toBeGreaterThan(0.4);
      expect(m(x.from, x.face!)).toBeLessThan(0.75);
      expect(x.ms).toBeGreaterThanOrEqual(6000);
      // 前一段是走過去的
      expect(segs[i - 1]).toMatchObject({ goal: 'sniff', face: x.face });
      expect(['walk', 'trot', 'run']).toContain(segs[i - 1].do);
    }
    // 聞完就走（不在樹下坐、趴、睡；有時候先抬腳尿尿再走），同一棵不會連著去兩次
    const after = spots.map(([, i]) => (segs[i + 1]?.do === 'pee' ? segs[i + 2] : segs[i + 1])).filter(Boolean);
    expect(after.filter((x) => x.do === 'walk').length / after.length).toBeGreaterThan(0.9);
    // 抬腳尿尿（2026-12-21 使用者說的）：只在聞完樹之後（這裡只有樹），約兩成多（剛尿過的不尿），轉身讓樹在身體旁邊、靠近樹的那隻後腳抬起來
    const pees = segs.map((x, i) => [x, i] as const).filter(([x]) => x.do === 'pee');
    expect(pees.length).toBeGreaterThan(2);
    expect(pees.length / spots.length).toBeGreaterThan(0.08);
    expect(pees.length / spots.length).toBeLessThan(0.3);
    for (const [x, i] of pees) {
      const before = segs[i - 1];
      expect(before).toMatchObject({ do: 'sniff', goal: 'sniff', spot: { kind: 'tree' } });
      const tree = before.face!;
      // 樹在身體中間的旁邊（往前 u、往左 v，公尺），抬的是靠近樹那一邊的腳
      const [my, mx] = [m(x.to, [x.to[0] + 1e-4, x.to[1]]) / 1e-4, m(x.to, [x.to[0], x.to[1] + 1e-4]) / 1e-4];
      const d: [number, number] = [(tree[0] - x.to[0]) * my, (tree[1] - x.to[1]) * mx];
      const f0 = [x.dir[0] * my, x.dir[1] * mx];
      const fn = Math.hypot(f0[0], f0[1]);
      const fwd = [f0[0] / fn, f0[1] / fn];
      const u = d[0] * fwd[0] + d[1] * fwd[1];
      // [北, 東] 座標：面向北的話左邊是西
      const v = d[0] * fwd[1] - d[1] * fwd[0];
      expect(Math.abs(u)).toBeLessThan(0.3);
      expect(Math.sign(v)).toBe(x.pee);
      expect(Math.abs(v)).toBeGreaterThan(0.25);
      expect(Math.abs(v)).toBeLessThan(0.75);
    }
    for (let k = 1; k < pees.length; k++) expect(pees[k][0].start - pees[k - 1][0].start).toBeGreaterThanOrEqual(PEE_GAP_MS);
    for (let k = 1; k < spots.length; k++) expect(m(spots[k][0].face!, spots[k - 1][0].face!)).toBeGreaterThan(0.5);
    // 只在路燈、樹…旁邊聞：不在空地上聞，不會聞一下、抬頭、又聞一下（兩段聞的中間一定走開過）
    for (const [x, i] of segs.map((x, i) => [x, i] as const)) {
      if (x.do !== 'sniff') continue;
      expect(x.goal).toBe('sniff');
      expect(segs[i - 1]?.do).not.toBe('sniff');
    }
    // 不會卡住：一直站在走得到的地方（轉身往前挪不會挪到步道外面），找不到地方走、原地站一下再找的很少（以前一成以上，會卡在原地一直聞）
    for (const x of segs) expect(dog.yard.canWalk!(x.to, x.to)).toBe(true);
    const stuck = segs.filter((x) => x.ms === 2500 && !x.goal && x.do === 'stand' && x.from === x.to);
    expect(stuck.length).toBeLessThan(segs.length * 0.01);
    // 坐、趴、睡、站著、發呆大多還是在空地（樹下少停）
    const shaded = ([lat, lng]: [number, number]): boolean => ZHONGSHAN_PARK.trees.some(([y, x, r]) => Math.hypot((lng - x) * 111_320 * Math.cos((25.0394 * Math.PI) / 180), (lat - y) * 110_574) < r);
    const rests = segs.filter((x) => ['stand', 'idle', 'sit', 'lie', 'sleep'].includes(x.do));
    const restMs = rests.reduce((a, x) => a + x.ms, 0);
    expect(rests.filter((x) => shaded(x.to)).reduce((a, x) => a + x.ms, 0) / restMs).toBeLessThan(0.2);
  }, 30_000);

  it('小法 can step back from just outside the walkable ground (a position saved before the fix)', () => {
    const rand = seeded(17);
    const yard = PARK_DOGS[0].yard;
    let found = 0;
    for (let k = 0; k < 40 && found < 5; k++) {
      const { at } = yard.anywhere(rand)!;
      // 往東一點一點走，走到剛好走不到的地方（0.2～0.8 公尺外）
      const step = 0.1 / (111_320 * Math.cos((25.0394 * Math.PI) / 180));
      let p: [number, number] = at;
      let last: [number, number] = at;
      for (let i = 0; i < 400 && yard.canWalk!(p, p); i++) [last, p] = [p, [p[0], p[1] + step]];
      if (yard.canWalk!(p, p)) continue;
      const out: [number, number] = [p[0], p[1] + 3 * step];
      if (yard.canWalk!(out, out)) continue;
      found++;
      // 站在外面：可以直直走回剛剛那一點，也走得到附近的地方
      expect(yard.canWalk!(out, last)).toBe(true);
      expect(Array.from({ length: 24 }, () => yard.within(yard.anywhere(rand)!.ring, rand, out)).length).toBeGreaterThan(0);
    }
    expect(found).toBeGreaterThan(0);
  }, 30_000);

  it('小法 also walks to the lamps and benches marked in 3D 國館 (in front of or behind a bench)', () => {
    const rand = seeded(11);
    const yard = PARK_DOGS[0].yard;
    const { at } = yard.anywhere(rand)!;
    const east = (p: [number, number], mE: number, mN = 0): [number, number] => [p[0] + mN / 110_574, p[1] + mE / (111_320 * Math.cos((25.0394 * Math.PI) / 180))];
    // 台北的公尺（yard.metres 是照汪星算的，差一點點）
    const tm = (a: [number, number], b: [number, number]): number => Math.hypot((a[1] - b[1]) * 111_320 * Math.cos((25.0394 * Math.PI) / 180), (a[0] - b[0]) * 110_574);
    // 草皮裡、旁邊 4 公尺的地方放一盞路燈：會挑到它
    const lamp = east(at, 4);
    setSniffMarks([{ id: 1, kind: 'lamp', lat: lamp[0], lng: lamp[1], heading: 0, note: null, created_at: 0, updated_at: 0 }]);
    const picks = Array.from({ length: 120 }, () => yard.sniff!(at, rand)).filter((x) => x && yard.metres(x.face, lamp) < 0.01);
    expect(picks.length).toBeGreaterThan(0);
    for (const x of picks) expect(tm(x!.path[x!.path.length - 1], lamp)).toBeCloseTo(0.12 + 0.32, 2);
    // 上次聞過的那一盞不再去
    expect(Array.from({ length: 120 }, () => yard.sniff!(at, rand, lamp)).some((x) => x && yard.metres(x.face, lamp) < 0.01)).toBe(false);
    // 長椅面向東：站在東邊或西邊（前面、後面），不站在兩頭
    setSniffMarks([{ id: 2, kind: 'bench', lat: lamp[0], lng: lamp[1], heading: 90, note: null, created_at: 0, updated_at: 0 }]);
    const benches = Array.from({ length: 160 }, () => yard.sniff!(at, rand)).filter((x) => x && yard.metres(x.face, lamp) < 0.01);
    expect(benches.length).toBeGreaterThan(0);
    for (const x of benches) {
      const end = x!.path[x!.path.length - 1];
      expect(Math.abs(end[0] - lamp[0]) * 110_574).toBeLessThan(0.02);
      expect(tm(end, lamp)).toBeCloseTo(0.3 + 0.32, 2);
    }
    setSniffMarks([]);
  }, 30_000);

  it('draws the flagpole in front of (south of) 映池: a dot from afar, then the stone base and the pole', () => {
    const fp = ZHONGSHAN_PARK.flagpole;
    expect(fp[0]).toBeLessThan(25.039066);
    expect(at(0.4, fp)).toContain('class="flag-dot"');
    const close = at(0.1, fp);
    for (const cls of ['flag-stone-top', 'flag-stone-front', 'flag-pole', 'flag-ball', 'flag-rope']) expect(close).toContain(`class="${cls}"`);
    // 遠的看不到
    expect(at(1, fp)).not.toContain('park-flagpole');
  });

  it('summons the rocket stored under the middle lawn, parks it, flies it to 汪星 and stores it there', () => {
    const statue: [number, number] = [25.040048, 121.5594];
    const now = performance.now();
    // 一開始收在地球的發射口底下：看不到；汪星的銅像叫不出來
    expect(rocketNow()).toMatchObject({ world: 'earth', phase: 'stored' });
    expect(at(0.025, statue)).not.toContain('park-launch');
    expect(summonRocket('woof', now)).toBe(false);
    // 點地球的銅像：發射口打開（兩片門帶著草滑開）、火箭升上來；播完前再點不算
    expect(summonRocket('earth', now - 1000)).toBe(true);
    expect(summonRocket('earth', now)).toBe(false);
    const m = at(0.025, statue);
    const t = Number(/class="park-launch summon" style="--t:(-\d+)ms"/.exec(m)![1]);
    // 已經過了 1 秒多（測試跑得慢也還在播：門要 5 秒才關上）
    expect(t).toBeLessThanOrEqual(-1000);
    expect(t).toBeGreaterThan(-1000 - SUMMON_MS / 2);
    for (const cls of ['launch-shaft', 'launch-door', 'door-top', 'park-rocket', 'rocket-rise']) expect(m).toContain(`class="${cls}"`);
    expect(m).not.toContain('rocket-hit');
    // 門上的草：跟草地上同一叢一叢（只長發射口那一塊），兩片門各一份
    const tufts = (d: string): string[] => d.match(/M-?\d+ -?\d+/g) ?? [];
    const lawnGrass = tufts(/class="park-grass"[^>]* d="([^"]*)"/.exec(m)![1]);
    const doors = [...m.matchAll(/class="launch-door"[\s\S]*?class="park-grass"[^>]* d="([^"]*)"/g)].map((x) => tufts(x[1]));
    expect(doors).toHaveLength(2);
    expect(doors[0].length).toBeGreaterThan(3);
    expect(doors[0].every((p) => lawnGrass.includes(p))).toBe(true);
    // 火箭站在發射口的正中間（銅像西邊約 5 公尺）
    const [rx] = /class="park-rocket" data-at="([-\d.]+) ([-\d.]+)"/.exec(m)!.slice(1).map(Number);
    expect((C - rx) / (INNER / 25)).toBeGreaterThan(3.5);
    expect((C - rx) / (INNER / 25)).toBeLessThan(6.5);
    // 門關上後停著：點得到火箭，沒有井和門
    expect(rocketNow(now - 1000 + SUMMON_MS + 1).phase).toBe('parked');
    resetRocket();
    summonRocket('earth', now - SUMMON_MS - 1);
    const parked = at(0.025, statue);
    expect(parked).toContain('class="park-launch parked"');
    expect(parked).toContain('class="rocket-hit"');
    expect(parked).not.toContain('launch-shaft');
    // 停著時再點銅像：門打開、火箭降回井裡、門關上（汪星那邊的銅像沒反應）
    expect(stowRocket('woof', now)).toBe(false);
    const ts = performance.now();
    expect(stowRocket('earth', ts)).toBe(true);
    const stowing = at(0.025, statue);
    for (const cls of ['park-launch stow', 'launch-shaft', 'launch-door', 'rocket-rise']) expect(stowing).toContain(`class="${cls}"`);
    expect(stowing).not.toContain('rocket-hit');
    expect(rocketNow(ts + STOW_MS + 1).phase).toBe('stored');
    // 再叫出來、停好
    resetRocket();
    summonRocket('earth', now - SUMMON_MS - 1);
    // 飛走：點火、飛出畫面，之後不畫（每一段都用當下的時間：測試跑得慢也還在播；播完的時間多 1 毫秒，小數相減差一點點）
    const t1 = performance.now();
    expect(departRocket(t1)).toBe('woof');
    expect(departRocket(t1)).toBe(null);
    expect(at(0.025, statue)).toContain('class="park-launch depart"');
    expect(rocketNow(t1 + DEPART_MS + 1).phase).toBe('away');
    // 汪星上同一個地方：門打開、降進井裡、門關上，收在汪星；地球上沒有、地球的銅像叫不出來
    const t2 = performance.now();
    arriveRocket('woof', t2);
    expect(at(0.025, statue)).not.toContain('park-rocket');
    const [la, ln] = toWoof(HATCH_CENTER);
    const woof = (): string => spaceMarkup({ center: { lat: 25.04, lng: 121.52 }, land: [], when: new Date('2026-10-28T08:00:00Z'), scaleKm: 0.025, rg: 164, view: { focus: 'woof', yaw: (-ln * Math.PI) / 180, pitch: (la * Math.PI) / 180 } });
    const arriving = woof();
    expect(arriving).toContain('class="park-launch arrive"');
    expect(arriving).toContain('class="launch-door"');
    expect(/class="park-rocket" data-at="([-\d.]+) ([-\d.]+)"/.exec(arriving)!.slice(1).map(Number)).toEqual([C, C]);
    expect(rocketNow(t2 + ARRIVE_MS + 1)).toMatchObject({ world: 'woof', phase: 'stored' });
    expect(summonRocket('earth', t2 + ARRIVE_MS + 1)).toBe(false);
    expect(summonRocket('woof', t2 + ARRIVE_MS + 1)).toBe(true);
  });

  it('remembers which side the rocket is on (and whether it is out) across reloads', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    resetRocket();
    expect(rocketNow()).toMatchObject({ world: 'earth', phase: 'stored' });
    const now = performance.now();
    summonRocket('earth', now - SUMMON_MS - 1);
    expect(JSON.parse(store.get('dr.rocket')!)).toEqual({ world: 'earth', parked: true });
    // 重新整理：停在地球的草皮上
    resetRocket();
    expect(rocketNow()).toMatchObject({ world: 'earth', phase: 'parked' });
    // 一起飛就記成收在汪星（飛到一半重新整理，火箭就在汪星）
    departRocket(now);
    resetRocket();
    expect(rocketNow()).toMatchObject({ world: 'woof', phase: 'stored' });
    // 存的東西壞掉：從地球開始
    store.set('dr.rocket', '{oops');
    resetRocket();
    expect(rocketNow()).toMatchObject({ world: 'earth', phase: 'stored' });
  });

  it('moves the camera from Earth to 汪星 while the rocket flies (no jump at either end)', () => {
    const when = new Date('2026-10-28T08:00:00Z');
    const far = (view: { focus: string | null; yaw: number; pitch: number; toward?: string; u?: number }): string => spaceMarkup({ center: { lat: 25.04, lng: 121.52 }, land: [], when, scaleKm: 4e8, rg: 164, view });
    /** 這顆星球在畫面上的位置（點的那一圈的圓心） */
    const body = (m: string, key: string): number[] => {
      const r = new RegExp(`data-body="${key}"><circle class="hit" cx="([-\\d.]+)" cy="([-\\d.]+)"`).exec(m);
      return r ? r.slice(1).map(Number) : [];
    };
    // 中心是地球（地球不畫成可以點的星球）：汪星、火星在哪
    const start = far({ focus: null, yaw: 0, pitch: 0 });
    const [wx, wy] = body(start, 'woof');
    const mars = body(start, 'mars');
    expect(Math.hypot(wx - C, wy - C)).toBeGreaterThan(10);
    // 火箭的頭朝汪星（畫面上汪星的方向，順時針、0 是上）
    const a = (Math.atan2(wx - C, C - wy) * 180) / Math.PI;
    expect(Math.abs(((a - bodyBearing('earth', 'woof', when) + 540) % 360) - 180)).toBeLessThan(1);
    // 鏡頭移到一半：汪星離中心剩一半；移到底跟中心換成汪星一樣
    const half = body(far({ focus: null, yaw: 0, pitch: 0, toward: 'woof', u: 0.5 }), 'woof');
    expect(half[0] - C).toBeCloseTo((wx - C) / 2, 0);
    expect(half[1] - C).toBeCloseTo((wy - C) / 2, 0);
    const end = far({ focus: null, yaw: 0, pitch: 0, toward: 'woof', u: 1 });
    expect(body(end, 'woof')).toEqual([C, C]);
    expect(body(end, 'mars')).toEqual(body(far({ focus: 'woof', yaw: 0, pitch: 0 }), 'mars'));
    // 回地球：從汪星往地球移到底，跟中心是地球一樣
    const back = far({ focus: 'woof', yaw: 0, pitch: 0, toward: 'earth', u: 1 });
    expect(body(back, 'woof')).toEqual([wx, wy]);
    expect(body(back, 'mars')).toEqual(mars);
  });

  it('grows grass on the lawns and ripples on 映池 and 翠湖 (not on the islands)', () => {
    expect(count(at(1, lawn), 'park-grass')).toBe(0);
    for (const km of [0.3, 0.03, 0.003, PARK_MIN_KM]) {
      expect(count(at(km, lawn), 'park-grass')).toBeGreaterThan(40);
      expect(count(at(km, lawn), 'park-grass')).toBeLessThan(2500);
      expect(count(at(km, pond), 'park-ripple')).toBeGreaterThan(km === 0.3 ? 0 : 10);
    }
    expect(count(at(0.003, hall), 'park-grass')).toBe(0);
    expect(count(at(0.003, lake), 'park-ripple')).toBeGreaterThan(10);
    expect(count(at(0.003, island), 'park-ripple')).toBe(0);
    // 映池一圈、翠湖外框和 6 個小島
    expect(/class="park-pond" d="([^"]*)"/.exec(at(1, lake))![1].match(/M/g)).toHaveLength(8);
    expect(at(0.003, lawn)).toBe(at(0.003, lawn));
  });

  it('keeps lines inside the picture when zoomed in a lot', () => {
    const m = at(PARK_MIN_KM, [25.0400096, 121.5595]);
    for (const d of m.matchAll(/class="park-(?:edge|green|water|path street-minor|building)" d="([^"]*)"/g)) {
      for (const n of d[1].matchAll(/-?\d+\.\d/g)) expect(Math.abs(Number(n[0]))).toBeLessThan(500);
    }
    expect(m.length).toBeLessThan(60_000);
    expect(at(PARK_MIN_KM, lawn).length).toBeLessThan(100_000);
  });

  it('keeps every tuft in place while zooming in (only adds more)', () => {
    const g = parkGeom(EARTH);
    /** 草的根（離中心幾公尺，跟放大多少無關） */
    const roots = (km: number): Array<[number, number]> => {
      const c = earthCanvas(km, lawn);
      return [...parkTexture(g, 'grass', c)!.d.matchAll(/M(-?\d+) (-?\d+)/g)].map((m) => [(Number(m[1]) / 10 - C) / c.ppm, (C - Number(m[2]) / 10) / c.ppm]);
    };
    const far = roots(0.03);
    const near = roots(0.02);
    // 拉近後還在畫面裡的（離中心不到外圈的 0.6 倍）都還在原來的地方（同一叢的草根左右差一點點）
    const kept = far.filter(([x, y]) => Math.hypot(x, y) < 0.6 * 20);
    expect(kept.length).toBeGreaterThan(100);
    const tol = 3 / earthCanvas(0.03, lawn).ppm;
    expect(kept.filter(([x, y]) => near.some(([u, v]) => Math.abs(u - x) < tol && Math.abs(v - y) < tol))).toHaveLength(kept.length);
    expect(near.length).toBeGreaterThan(far.length * 0.9);
    // 水波跟草用不同的亂數：位置不會跟草一樣
    const c = earthCanvas(0.03, pond);
    expect(parkTexture(g, 'ripple', c)!.d.slice(0, 40)).not.toBe(parkTexture(g, 'grass', c)?.d.slice(0, 40));
  });
});

describe('3D 公園的人走得到哪裡', () => {
  it('walks on plazas, lawns, paths and bridges, not into buildings, water or the flagpole', () => {
    expect(personOk([25.03838, 121.56024])).toBe(true); // 旗台南邊的廣場
    expect(personOk(lawn)).toBe(true);
    expect(personOk(hall)).toBe(false); // 國父紀念館裡面
    expect(personOk(pond)).toBe(false); // 映池
    expect(personOk(lake)).toBe(false); // 翠湖
    expect(personOk(ZHONGSHAN_PARK.flagpole)).toBe(false);
    expect(personOk([25.0478, 121.517])).toBe(false); // 公園外面
    // 曲橋上（橋的中線上每一點）
    for (const l of ZHONGSHAN_PARK.bridges) for (let i = 1; i < l.length; i++) expect(personOk([(l[i - 1][0] + l[i][0]) / 2, (l[i - 1][1] + l[i][1]) / 2])).toBe(true);
  });
});

describe('parkPlaceName', () => {
  it('names where in the park a spot is (for the card)', () => {
    const P = ZHONGSHAN_PARK;
    expect(parkPlaceName(P.statue)).toBe('碑林');
    expect(parkPlaceName(P.water[1][0][0])).toBe('翠湖');
    expect(parkPlaceName(P.water[0][0][0])).toBe('映池');
    expect(parkPlaceName([25.0400355, 121.5602386])).toBe('國父紀念館');
    expect(P.paths[P.sakuraLane].map(parkPlaceName)).toContain('櫻花步道');
    expect(parkPlaceName([25.0412, 121.5615])).toBe('中山公園');
  });
});
