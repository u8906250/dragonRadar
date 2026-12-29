import { describe, expect, it, vi } from 'vitest';
import { decodeStreets, decodeTile, laneLabel, laneNames, onDrawnLines, onTaiwan, ringArea, STREET_TIERS, streetTiles, tileOf, type RoadName, type StreetLine, houseLabel } from '../src/streets';

/** 組一張只有 transportation 圖層的小圖磚（protobuf） */
function varint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}
const field = (no: number, bytes: number[]): number[] => [...varint((no << 3) | 2), ...varint(bytes.length), ...bytes];
const str = (no: number, s: string): number[] => field(no, [...new TextEncoder().encode(s)]);
const packed = (no: number, nums: number[]): number[] => field(no, nums.flatMap(varint));
const zz = (n: number): number => (n << 1) ^ (n >> 31);

function tile(features: Array<{ tags: number[]; type: number; geom: number[] }>, name = 'transportation'): Uint8Array {
  const layer = [
    ...str(1, name),
    ...features.flatMap((f) => field(2, [...packed(2, f.tags), ...varint((3 << 3) | 0), ...varint(f.type), ...packed(4, f.geom)])),
    ...str(3, 'class'),
    ...str(3, 'brunnel'),
    ...str(3, 'service'),
    ...str(3, 'indoor'),
    ...field(4, str(1, 'primary')),
    ...field(4, str(1, 'minor')),
    ...field(4, str(1, 'tunnel')),
    ...field(4, str(1, 'path')),
    ...field(4, str(1, 'service')),
    ...field(4, str(1, 'alley')),
    ...field(4, str(1, 'parking_aisle')),
    // 整數的值（indoor=1）
    ...field(4, [...varint((5 << 3) | 0), ...varint(1)]),
    ...varint((5 << 3) | 0),
    ...varint(4096),
  ];
  return new Uint8Array(field(3, layer));
}

describe('decodeStreets', () => {
  it('reads road lines from the transportation layer', () => {
    // 0/0/0 這張：從左上角畫到右上角、再往下到正中間
    const line = [(1 << 3) | 1, zz(0), zz(0), (2 << 3) | 2, zz(4096), zz(0), zz(-2048), zz(2048)];
    const out = decodeStreets(
      tile([
        { tags: [0, 0], type: 2, geom: line },
        // 小路
        { tags: [0, 1], type: 2, geom: [(1 << 3) | 1, zz(2048), zz(2048), (1 << 3) | 2, zz(10), zz(0)] },
        // 隧道不畫
        { tags: [0, 0, 1, 2], type: 2, geom: line },
        // 步道（v1.781 起 2 km 內畫）；室內的不畫
        { tags: [0, 3], type: 2, geom: line },
        { tags: [0, 3, 3, 7], type: 2, geom: line },
        // 巷弄：標成 alley 的、沒寫用途的服務道路（頭城和平街）都畫，停車場車道不畫
        { tags: [0, 4, 2, 5], type: 2, geom: line },
        { tags: [0, 4, 2, 6], type: 2, geom: line },
        { tags: [0, 4], type: 2, geom: line },
      ]),
      0,
      0,
      0,
    );
    expect(out.map((l) => l.cls)).toEqual(['major', 'minor', 'path', 'lane', 'lane']);
    // 巷弄、步道只有 2 km 內那一級畫
    expect(STREET_TIERS.slice(1).every((t) => !Object.values(t.classes).some((c) => c === 'lane' || c === 'path'))).toBe(true);
    const [lat0, lng0, lat1, lng1, lat2, lng2] = out[0].pts;
    expect(lng0).toBeCloseTo(-180);
    expect(lat0).toBeCloseTo(85.0511, 3);
    expect(lng1).toBeCloseTo(180);
    expect(lat1).toBeCloseTo(85.0511, 3);
    expect(lng2).toBeCloseTo(0);
    expect(lat2).toBeCloseTo(0);
    expect(out[0].box).toEqual([lat2, lng0, lat0, lng1]);
  });
  it('ignores other layers', () => {
    expect(decodeStreets(tile([{ tags: [0, 0], type: 2, geom: [(1 << 3) | 1, 0, 0, (1 << 3) | 2, 2, 2] }], 'water'), 0, 0, 0)).toEqual([]);
  });
});

describe('decodeTile coast', () => {
  /** 一張只有 water 圖層的圖磚：tags [0, 0] 是 class=ocean，[0, 1] 是 class=lake */
  function waterTile(features: Array<{ tags: number[]; geom: number[] }>): Uint8Array {
    const layer = [
      ...str(1, 'water'),
      ...features.flatMap((f) => field(2, [...packed(2, f.tags), ...varint((3 << 3) | 0), ...varint(3), ...packed(4, f.geom)])),
      ...str(3, 'class'),
      ...field(4, str(1, 'ocean')),
      ...field(4, str(1, 'lake')),
      ...varint((5 << 3) | 0),
      ...varint(4096),
    ];
    return new Uint8Array(field(3, layer));
  }
  /** 多邊形一圈（絕對座標）→ 幾何指令 */
  const ringGeom = (pts: Array<[number, number]>): number[] => {
    const out = [(1 << 3) | 1, zz(pts[0][0]), zz(pts[0][1]), ((pts.length - 1) << 3) | 2];
    for (let i = 1; i < pts.length; i++) out.push(zz(pts[i][0] - pts[i - 1][0]), zz(pts[i][1] - pts[i - 1][1]));
    out.push((1 << 3) | 7);
    return out;
  };
  it('keeps the shore of the ocean and drops the edges cut by the tile', () => {
    // 海在左半邊：圖磚外的緩衝區（-64）→ 往下 → 海岸（x = 2048，從上到下）→ 回到外面
    const sea = ringGeom([[-64, -64], [2048, -64], [2048, 4160], [-64, 4160]]);
    const { coast } = decodeTile(waterTile([{ tags: [0, 0], geom: sea }, { tags: [0, 1], geom: ringGeom([[100, 100], [200, 100], [200, 200]]) }]), 0, 0, 0, STREET_TIERS[0].classes, true);
    // 只剩海岸那一段（從上緣外面到下緣外面，經度 0），湖不算
    expect(coast).toHaveLength(1);
    const lngs = [...coast[0].pts].filter((_, i) => i % 2 === 1);
    for (const lng of lngs) expect(lng).toBeCloseTo(0, 6);
  });
  it('gives no coast unless asked (tiers above 16 km use the coarse outline)', () => {
    const sea = ringGeom([[-64, -64], [2048, -64], [2048, 4160], [-64, 4160]]);
    expect(decodeTile(waterTile([{ tags: [0, 0], geom: sea }]), 0, 0, 0, STREET_TIERS[0].classes, false).coast).toEqual([]);
    expect(STREET_TIERS.filter((t) => t.coast).map((t) => t.maxKm)).toEqual([2, 16]);
  });
});

describe('STREET_TIERS', () => {
  it('draws only Taiwan (and Netherlands) roads beyond 65 km, with z7 tiles', () => {
    const last = STREET_TIERS[STREET_TIERS.length - 1];
    expect(last).toMatchObject({ maxKm: Infinity, zoom: 7, regional: true });
    expect(last.classes).toMatchObject({ motorway: 'major', trunk: 'major', primary: 'minor' });
  });
  it('draws tertiary roads within 16 km, like secondary ones (other cities tag their arterials tertiary)', () => {
    const t = STREET_TIERS.find((t) => t.maxKm === 16)!;
    expect(t.zoom).toBe(11);
    expect(t.classes).toMatchObject({ secondary: 'minor', tertiary: 'minor' });
  });
  it('fits the radar in at most 2 x 2 tiles (3 x 3 within 16 km)', () => {
    // 圖磚寬度（緯度 25 度）要大於畫面直徑（16 km 那一級是直徑的一半）
    for (const t of STREET_TIERS.filter((t) => t.maxKm !== Infinity)) {
      const per = t.maxKm === 16 ? 2 : 1;
      expect(((40075 * Math.cos((25 * Math.PI) / 180)) / 2 ** t.zoom) * per).toBeGreaterThan(t.maxKm * 2 * 1.05);
    }
  });
});

describe('onTaiwan', () => {
  const line = (...pts: Array<[number, number]>): StreetLine => ({ cls: 'major', pts: Float64Array.from(pts.flat()), box: [0, 0, 0, 0] });
  it('keeps roads on Taiwan and its islands', () => {
    expect(onTaiwan(line([25.0478, 121.517], [25.05, 121.52]))).toBe(true); // 台北車站
    expect(onTaiwan(line([22.98, 121.15], [22.75, 121.14]))).toBe(true); // 台東的台 11 線
    expect(onTaiwan(line([23.57, 119.58], [23.56, 119.6]))).toBe(true); // 澎湖馬公
    expect(onTaiwan(line([24.44, 118.27], [24.44, 118.31]))).toBe(true); // 金門大橋
    expect(onTaiwan(line([26.16, 119.94], [26.15, 119.95]))).toBe(true); // 馬祖南竿
  });
  it('drops roads across the strait', () => {
    expect(onTaiwan(line([24.48, 118.09], [24.5, 118.15]))).toBe(false); // 廈門
    expect(onTaiwan(line([26.07, 119.3], [26.1, 119.28]))).toBe(false); // 福州
    expect(onTaiwan(line([25.5, 119.78], [25.52, 119.8]))).toBe(false); // 平潭
  });
});

describe('streetTiles', () => {
  it('fetches only the Taiwan (Netherlands, Japan, South Korea, US, Australia) tiles when zoomed out', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    try {
      // 台北選「全台」（約 400 km）：z7 只抓台灣那六張，對岸、海上的不抓
      expect(streetTiles(25.0418, 121.5654, 420, 400, () => {}).pending).toBe(6);
      // 荷蘭（阿姆斯特丹 400 km）：z7 荷蘭那六張
      expect(streetTiles(52.37, 4.89, 420, 400, () => {}).pending).toBe(6);
      // 日本（東京 600 km）：200 km 以上用 z6，只抓碰到日本陸地的（全是海的不抓），在圖磚快取的 64 張以內
      expect(streetTiles(35.68, 139.77, 600, 600, () => {}).pending).toBe(12);
      // 南韓（首爾 200 km）：日本的範圍包住南韓，照中心所在的南韓抓；福岡照日本
      expect(streetTiles(37.57, 126.98, 210, 200, () => {}).pending).toBe(4);
      expect(streetTiles(33.59, 130.4, 315, 300, () => {}).pending).toBe(4);
      // 美國（紐約 600 km：400 km 以上用 z5；安克拉治 600 km）
      expect(streetTiles(40.71, -74.0, 630, 600, () => {}).pending).toBe(6);
      expect(streetTiles(61.22, -149.9, 630, 600, () => {}).pending).toBe(12);
      // 沖繩 600 km 碰到台灣、日本：中心在日本，抓日本的（以前抓台灣的）
      expect(streetTiles(26.21, 127.68, 630, 600, () => {}).pending).toBe(5);
      // 澳洲（v1.791，雪梨 600 km：400 km 以上用 z5，只抓碰到澳洲陸地的）
      expect(streetTiles(-33.87, 151.21, 600, 600, () => {}).pending).toBeGreaterThan(0);
      // 沒有拉遠地圖的地方（奧克蘭）：一張都不抓
      expect(streetTiles(-36.85, 174.76, 600, 600, () => {}).pending).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('tileOf', () => {
  it('finds the z13 tile of Taipei Main Station', () => {
    expect(tileOf(25.0478, 121.517, 13)).toEqual({ x: 6861, y: 3506 });
  });
});

describe('decodeTile names', () => {
  /** 一個圖層：keys、字串 values、features（tags 是 key、value 的索引） */
  const layer = (name: string, keys: string[], values: string[], features: Array<{ tags: number[]; type: number; geom: number[] }>): number[] =>
    field(3, [
      ...str(1, name),
      ...features.flatMap((f) => field(2, [...packed(2, f.tags), ...varint((3 << 3) | 0), ...varint(f.type), ...packed(4, f.geom)])),
      ...keys.flatMap((k) => str(3, k)),
      ...values.flatMap((v) => field(4, str(1, v))),
      ...varint((5 << 3) | 0),
      ...varint(4096),
    ]);
  const line = [(1 << 3) | 1, zz(0), zz(0), (1 << 3) | 2, zz(2048), zz(2048)];
  const point = [(1 << 3) | 1, zz(2048), zz(2048)];
  // 照字母排：poi、transportation_name
  const buf = new Uint8Array([
    ...layer('poi', ['name', 'class', 'subclass'], ['西門', 'railway', 'subway', '某某咖啡', 'cafe'], [
      { tags: [0, 0, 1, 1, 2, 2], type: 1, geom: point },
      { tags: [0, 3, 1, 4], type: 1, geom: point },
    ]),
    ...layer('transportation_name', ['name', 'class', 'subclass'], ['忠孝東路一段', 'primary', '忠孝東路出口', 'trunk', 'junction', '小巷', 'minor'], [
      { tags: [0, 0, 1, 1], type: 2, geom: line },
      // 出口（交流道）的名字不寫
      { tags: [0, 2, 1, 3, 2, 4], type: 2, geom: line },
      // 沒列的種類不寫
      { tags: [0, 5, 1, 6], type: 2, geom: line },
    ]),
  ]);
  it('reads named roads and stations when asked', () => {
    const out = decodeTile(buf, 0, 0, 0, STREET_TIERS[0].classes, false, { roads: ['primary', 'trunk'], stations: true });
    expect(out.roads.map((r) => [r.name, r.cls])).toEqual([['忠孝東路一段', 'primary']]);
    expect(out.roads[0].pts.length).toBe(4);
    expect(out.stations.map((s) => s.name)).toEqual(['西門']);
    expect(out.stations[0].lng).toBeCloseTo(0);
    expect(out.stations[0].lat).toBeCloseTo(0);
  });
  it('skips names when not asked', () => {
    const out = decodeTile(buf, 0, 0, 0, STREET_TIERS[0].classes, false);
    expect(out.roads).toEqual([]);
    expect(out.stations).toEqual([]);
  });
});

describe('巷弄的名字（v1.783）', () => {
  const road = (name: string, cls: string): RoadName => ({ name, cls, pts: new Float64Array(4) });
  it('marks 巷 and 弄, keeps streets, drops driveways, ramps and parking exits', () => {
    const out = laneNames([
      road('大安路一段224巷', 'service'),
      road('忠孝東路三段248巷18弄', 'path'),
      road('四維路66巷', 'minor'),
      road('泰順街', 'minor'),
      road('仁愛路四段', 'secondary'),
      road('兒童醫院車道', 'service'),
      road('新生南路自行車道(東側)', 'path'),
      road('竹林路119巷25弄 (雙號)', 'service'),
      road('八德路入口匝道', 'trunk'),
      road('停車場出口', 'minor'),
    ]);
    expect(out.map((r) => [r.name, r.cls])).toEqual([
      ['大安路一段224巷', 'xiang'],
      ['忠孝東路三段248巷18弄', 'nong'],
      ['四維路66巷', 'xiang'],
      ['泰順街', 'minor'],
      ['仁愛路四段', 'secondary'],
    ]);
  });
  it('writes streets and lanes tagged as plain service roads, but not driveways', () => {
    const names = ['和平街', '新興路', '東門路二段', '頂厝巷', '和平街12巷', '交大校園內道路', '客運車專用道', '麥當勞得來速車道'];
    expect(laneNames(names.map((n) => road(n, 'service'))).map((r) => [r.name, r.cls])).toEqual([
      ['和平街', 'jie'],
      ['新興路', 'jie'],
      ['東門路二段', 'jie'],
      ['頂厝巷', 'xiang'],
      ['和平街12巷', 'xiang'],
    ]);
    // 步道叫街名的照舊不寫（跟旁邊的大街重複）
    expect(laneNames([road('和平街', 'path')])).toEqual([]);
  });
  it('keeps lane names only on lanes the radar draws', () => {
    const at = (lat: number, lng: number, name: string, cls: string): RoadName => ({ name, cls, pts: Float64Array.from([lat, lng, lat, lng + 0.001]) });
    const drawn: StreetLine[] = [{ cls: 'lane', pts: Float64Array.from([25.04, 121.5, 25.04, 121.501]), box: [25.04, 121.5, 25.04, 121.501] }];
    const out = onDrawnLines([at(25.04, 121.5, '某路1巷', 'xiang'), at(25.041, 121.5, '某路3巷', 'xiang'), at(25.042, 121.5, '某二街', 'jie'), at(25.05, 121.5, '某街', 'minor')], drawn);
    // 3巷離畫的線約 110 m：不寫；大街不管
    expect(out.map((r) => r.name)).toEqual(['某路1巷', '某街']);
  });
  it('writes just the number of the lane', () => {
    expect(laneLabel('大安路一段224巷')).toBe('224巷');
    expect(laneLabel('忠孝東路三段248巷18弄')).toBe('18弄');
    expect(laneLabel('泰順街')).toBe('泰順街');
  });
});

describe('decodeTile green', () => {
  const layer = (name: string, keys: string[], values: string[], features: Array<{ tags: number[]; type: number; geom: number[] }>): number[] =>
    field(3, [
      ...str(1, name),
      ...features.flatMap((f) => field(2, [...packed(2, f.tags), ...varint((3 << 3) | 0), ...varint(f.type), ...packed(4, f.geom)])),
      ...keys.flatMap((k) => str(3, k)),
      ...values.flatMap((v) => field(4, str(1, v))),
      ...varint((5 << 3) | 0),
      ...varint(4096),
    ]);
  // 正方形外圈（圖磚座標 y 往下，在地圖上順時針；MoveTo、LineTo×3、ClosePath），相對上一個游標位置
  const square = (x: number, y: number, s: number): number[] => [(1 << 3) | 1, zz(x), zz(y), (3 << 3) | 2, zz(s), zz(0), zz(0), zz(s), zz(-s), zz(0), (1 << 3) | 7];
  // 挖空的小方塊（逆時針）
  const hole = (x: number, y: number, s: number): number[] => [(1 << 3) | 1, zz(x), zz(y), (3 << 3) | 2, zz(0), zz(s), zz(s), zz(0), zz(0), zz(-s), (1 << 3) | 7];
  const buf = new Uint8Array(
    layer('landcover', ['class'], ['grass', 'farmland', 'wood'], [
      // 外圈（100,100）～（1100,1100）、挖空（300,300）～（500,500），同一個 feature 再一塊外圈（2100,1300）～（2300,1500）
      { tags: [0, 0], type: 3, geom: [...square(100, 100, 1000), ...hole(200, -800, 200), ...square(1600, 1000, 200)] },
      // 農地不算
      { tags: [0, 1], type: 3, geom: square(2000, 2000, 500) },
      { tags: [0, 2], type: 3, geom: square(3000, 100, 500) },
    ]),
  );
  it('reads park and wood polygons with holes when asked, one outer ring each', () => {
    const out = decodeTile(buf, 0, 0, 0, STREET_TIERS[0].classes, false, { green: true });
    expect(out.green.length).toBe(3);
    expect(out.green[0].rings.length).toBe(2);
    expect(out.green[0].rings[0].length).toBe(8);
    expect(out.green[1].rings.length).toBe(1);
    // 外圈在地圖上順時針、挖空的逆時針
    expect(ringArea(out.green[0].rings[0])).toBeLessThan(0);
    expect(ringArea(out.green[0].rings[1])).toBeGreaterThan(0);
    // 每一塊的外框只算自己的外圈
    expect(out.green[1].box[1]).toBeGreaterThan(out.green[0].box[3]);
  });
  it('skips green when not asked', () => {
    expect(decodeTile(buf, 0, 0, 0, STREET_TIERS[0].classes, false).green).toEqual([]);
  });
});

describe('OSM 寫錯的路名（v1.790）', () => {
  it('fixes 龍水一路 in 鼓山區 and its lanes, nowhere else', async () => {
    const { fixRoadName } = await import('../src/streets');
    expect(fixRoadName('龍水一路', 22.6488, 120.2829)).toBe('龍水一街');
    expect(fixRoadName('龍水一路12巷', 22.6488, 120.2829)).toBe('龍水一街12巷');
    expect(fixRoadName('龍水二路', 22.6498, 120.2834)).toBe('龍水二路');
    expect(fixRoadName('龍水一路', 25.04, 121.55)).toBe('龍水一路');
  });
});

describe('門牌（2026-12-02 使用者說地圖上顯示號）', () => {
  it('writes only the number, dropping 號', () => {
    expect(houseLabel('63號')).toBe('63');
    expect(houseLabel('89之5號')).toBe('89之5');
    expect(houseLabel('171')).toBe('171');
    expect(houseLabel('12-1號')).toBe('12之1');
    // 寫了路名、好幾號的不寫
    expect(houseLabel('信義路四段399號')).toBeNull();
    expect(houseLabel('1、3號')).toBeNull();
    expect(houseLabel('')).toBeNull();
  });
});

