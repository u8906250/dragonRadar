"""
產生 web/src/thailand.ts、web/src/th-land.ts 的資料（泰國拉遠時的海岸線、湖岸、府界、國界、地名、陸地範圍；2026-12-23 使用者說「幫我支援泰國的地圖」）。
方框包住整個泰國，裡面緬甸、寮國、柬埔寨、馬來西亞的海岸也用這份 1:10m 的（邊上接世界海岸線）；北邊到北緯 20.6 度，碰不到中國。
用法：在 ne/ 放 world-atlas@2 的 land-10m.json、countries-10m.json 和 Natural Earth 的 GeoJSON
（ne_10m_lakes.geojson、ne_10m_admin_1_states_provinces.geojson、ne_10m_populated_places.geojson，
github.com/nvkelso/natural-earth-vector 的 geojson/），裝 shapely（pip install --target geo-lib shapely），
然後 python3 gen-thailand.py：印出檢查結果，寫出 thailand.ts、th-land.ts（整個檔案，複製到 web/src/）
"""
import json, sys
sys.path.insert(0, 'geo-lib')
from shapely.geometry import Polygon, LineString, Point, box, shape
from shapely.ops import unary_union, linemerge, polylabel
from shapely.validation import make_valid
from shapely.affinity import translate

def topo(path):
    d = json.load(open(path))
    sx, sy = d['transform']['scale']; tx, ty = d['transform']['translate']
    arcs = []
    for a in d['arcs']:
        x = y = 0; pts = []
        for dx, dy in a:
            x += dx; y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)
    def ring(idx):
        out = []
        for i in idx:
            pts = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.extend(pts if not out else pts[1:])
        return out
    # 跨過換日線的攤平再切回 -180～180（gen-usa.py 的說明）
    def unwrap(r):
        out = []; off = 0
        for i, (x, y) in enumerate(r):
            d = x - r[i - 1][0] if i else 0
            if d > 180: off -= 360
            elif d < -180: off += 360
            out.append((x + off, y))
        return out, off
    def geom(g):
        if g['type'] == 'Polygon': polys = [g['arcs']]
        elif g['type'] == 'MultiPolygon': polys = g['arcs']
        else: return None
        ps = []
        for p in polys:
            rs = [ring(r) for r in p]
            if len(rs[0]) < 4: continue
            un = [unwrap(r) for r in rs]
            if any(off for _, off in un):
                ps.append(Polygon(rs[0], [r for r in rs[1:] if len(r) >= 4]).buffer(0))
                continue
            poly = Polygon(un[0][0], [r for r, _ in un[1:] if len(r) >= 4]).buffer(0)
            if poly.bounds[0] < -180 or poly.bounds[2] > 180:
                poly = unary_union([poly.intersection(box(-180, -90, 180, 90)), translate(poly.intersection(box(180, -90, 540, 90)), -360), translate(poly.intersection(box(-540, -90, -180, 90)), 360)])
            ps.append(poly)
        return unary_union(ps)
    return d, geom

def parts(g):
    return list(g.geoms) if hasattr(g, 'geoms') else [g]

def merged(g):
    if g.is_empty: return []
    ls = [l for l in parts(g) if l.geom_type in ('LineString', 'MultiLineString')]
    u = unary_union(ls)
    return parts(u if u.geom_type == 'LineString' else linemerge(u))

# 方框（s, w, n, e），跟 main.ts 的 REGION_SLOTS 一樣
S, W, N, E = BOX = (5.5, 97.2, 20.6, 105.8)
ALL = box(W, S, E, N)

dc, gc = topo('ne/countries-10m.json')
by_id = {}
for g in dc['objects']['countries']['geometries']:
    if g.get('id') in ('764', '104', '418', '116', '458'): by_id.setdefault(g['id'], []).append(gc(g))
th = unary_union(by_id['764'])
neighbors = unary_union([g for k, v in by_id.items() if k != '764' for g in v])
dl, gl = topo('ne/land-10m.json')
land = unary_union([gl(g) for g in dl['objects']['land']['geometries']]).intersection(box(94, 2, 110, 24))

# 湖：約 15 km² 以上的扣掉才畫得出湖岸（洞里薩湖、水庫）；碰到方框邊的不扣（會切一半）
lakes = []
for f in json.load(open('ne/ne_10m_lakes.geojson'))['features']:
    g = shape(f['geometry']).buffer(0)
    if g.area < 0.0013 or not ALL.contains(g): continue
    lakes.append(g)
    print('lake', f['properties'].get('name'), round(g.area * 111 * 108), 'km2')
wet = unary_union(lakes)
dry = land.difference(wet)
# 簡化到約 400 m；約 1 km² 以下的小島不畫
tidy = [make_valid(p.simplify(0.0036, preserve_topology=False)) for p in parts(dry) if p.area >= 1e-4 and p.intersects(ALL)]

# 府界（陸地上的）、跟鄰國的國界；簡化到約 500 m。府界用兩個府共用的邊（點一模一樣）
prov = [(f['properties']['name'], shape(f['geometry']).buffer(0)) for f in json.load(open('ne/ne_10m_admin_1_states_provinces.geojson'))['features'] if f['properties'].get('adm0_a3') == 'THA']
inner = unary_union([a.boundary.intersection(b.boundary) for i, (_, a) in enumerate(prov) for _, b in prov[i + 1:] if a.intersects(b)])
border = th.boundary.intersection(neighbors.buffer(0.01))
onland = dry.buffer(-0.002)
lines = []
for g in (inner, border):
    for l in merged(g.intersection(onland)):
        if not isinstance(l, LineString) or l.length < 0.03: continue
        lines.append([(y, x) for (x, y) in l.simplify(0.005).coords])
print('provinces', len(prov), 'lines', len(lines), 'points', sum(len(l) for l in lines))

# 府名：Natural Earth 的繁體中文名，台灣有更常用的寫法就改（太長的用簡稱：呵叻、洛坤）
PROV_ZH = {
    'Bangkok Metropolis': '曼谷', 'Krabi': '喀比府', 'Chanthaburi': '尖竹汶府', 'Nakhon Ratchasima': '呵叻府', 'Nakhon Si Thammarat': '洛坤府', 'Nan': '楠府', 'Phayao': '帕夭府',
    'Prachin Buri': '巴真武里府', 'Sakon Nakhon': '色軍府', 'Samut Prakan': '北欖府', 'Samut Sakhon': '龍仔厝府', 'Samut Songkhram': '夜功府', 'Suphan Buri': '素攀武里府',
    'Surat Thani': '素叻他尼府', 'Udon Thani': '烏隆他尼府', 'Nong Bua Lam Phu': '廊磨喃蒲府',
}
PROV_NE = {f['properties']['name']: f['properties']['name_zht'] for f in json.load(open('ne/ne_10m_admin_1_states_provinces.geojson'))['features'] if f['properties'].get('adm0_a3') == 'THA'}
# 城市名：跟府名的寫法一樣（不加「市」），簡體、少見的寫法改掉
CITY_ZH = {
    'Mae Hong Son': '夜豐頌', 'Krabi': '喀比', 'Supham Buri': '素攀武里', 'Ang Thong': '紅統', 'Chainat': '猜納', 'Nakhon Pathom': '佛統', 'Prachuap Khiri Khan': '巴蜀', 'Samut Sakhon': '龍仔厝',
    'Samut Songkhram': '夜功', 'Chachoengsao': '差春騷', 'Trat': '達叻', 'Pattani': '北大年', 'Chumphon': '春蓬', 'Yala': '也拉', 'Lampang': '南邦', 'Nan': '楠府', 'Phrae': '帕府', 'Tak': '達府',
    'Mae Sot': '湄索', 'Ayutthaya': '大城', 'Phetchaburi': '佛丕', 'Ratchaburi': '叻武里', 'Samut Prakan': '北欖', 'Chon Buri': '春武里', 'Chanthaburi': '尖竹汶', 'Rayong': '羅勇', 'Loei': '黎府',
    'Nong Khai': '廊開', 'Udon Thani': '烏隆他尼', 'Phuket': '普吉', 'Nakhon Si Thammarat': '洛坤', 'Ubon Ratchathani': '烏汶', 'Nakhon Ratchasima': '呵叻', 'Si Racha': '是拉差',
}
# 沒什麼人知道的小地方不寫
SKIP_CITY = {'Bua Yai', 'Thung Song'}
# 台灣人常去、Natural Earth 沒有的（OpenStreetMap 的位置；蘇梅島、象島寫在島的中間）
EXTRA_CITY = [('芭達雅', 12.9366, 100.8865), ('蘇梅島', 9.5014, 99.9956), ('帕岸島', 9.735, 100.0305), ('龜島', 10.0921, 99.8395), ('象島', 12.0546, 102.3373), ('沙美島', 12.5523, 101.4482),
              ('皮皮島', 7.7522, 98.7767), ('麗貝島', 6.4876, 99.3025), ('拜縣', 19.3581, 98.4406), ('拷叻', 8.6125, 98.2419), ('考艾', 14.3259, 101.5762), ('安帕瓦', 13.425, 99.9553)]

def label_of(g):
    top = max(p.area for p in parts(g))
    big = min((p for p in parts(g) if p.area > top * 0.2), key=lambda p: p.distance(g.centroid))
    return polylabel(big, tolerance=0.005)
rlabels = []
for name, g in prov:
    pt = label_of(g.difference(wet))
    rlabels.append((PROV_ZH.get(name, PROV_NE[name]), round(pt.y, 4), round(pt.x, 4)))
cities = [(CITY_ZH.get(p['NAME'], p['NAME_ZHT']), round(p['LATITUDE'], 4), round(p['LONGITUDE'], 4)) for f in json.load(open('ne/ne_10m_populated_places.geojson'))['features'] for p in [f['properties']]
          if p.get('ADM0_A3') == 'THA' and p['NAME'] not in SKIP_CITY] + EXTRA_CITY
rlabels.sort(key=lambda r: -r[1]); cities.sort(key=lambda r: -r[1])
print([n for n, _, _ in rlabels]); print([n for n, _, _ in cities])

def enc(rings):
    out = []
    for r in rings:
        ints = [(round(a * 1000), round(b * 1000)) for a, b in r]
        v = [ints[0][0], ints[0][1]]
        for i in range(1, len(ints)):
            v += [ints[i][0] - ints[i - 1][0], ints[i][1] - ints[i - 1][1]]
        out.append(','.join(map(str, v)))
    return ';'.join(out)
fmt = lambda rows: ',\n'.join(f"  ['{n}', {a}, {b}]" for n, a, b in rows)

coast = []
for p in tidy:
    for poly in parts(p.intersection(ALL)):
        if poly.geom_type != 'Polygon' or poly.is_empty: continue
        for r in [poly.exterior, *poly.interiors]: coast.append([(y, x) for (x, y) in r.coords])
print('coast', len(coast), 'points', sum(len(r) for r in coast))

HEAD = '資料：Natural Earth 1:10m（公有領域），web/scripts/gen-thailand.py 產生；格式跟 eastasia.ts 一樣（decodeRings）'
open('thailand.ts', 'w').write(
    "/**\n * 泰國拉遠（16 km 以上）的地圖：海岸、湖岸、府界、國界、77 個府（含曼谷）和城市的名稱，雷達附近碰到這一塊才載入\n"
    " * （main.ts 的 REGION_SLOTS；2026-12-23 使用者說「幫我支援泰國的地圖」）。常去的小島、芭達雅、拜縣…的位置：© OpenStreetMap contributors。\n"
    f" * {HEAD}\n */\nimport {{ decodeRings, type RegionMap }} from './geo';\n\n"
    f"const TH_COAST = '{enc(coast)}';\nconst TH_LINES = '{enc(lines)}';\n"
    f"const TH_PROVINCES: Array<[string, number, number]> = [\n{fmt(rlabels)},\n];\nconst TH_CITIES: Array<[string, number, number]> = [\n{fmt(cities)},\n];\n"
    "\n/** 雷達加畫的（main.ts 的 REGION_SLOTS） */\nexport const REGION_MAP: RegionMap = { coast: decodeRings(TH_COAST), lines: decodeRings(TH_LINES), far: TH_PROVINCES, near: TH_CITIES, nearKm: 80 };\n")

# 陸地範圍（拉遠時只畫泰國的路、綠地、河湖用；每個人都會載入，要小）：約 20 km² 以上的島，國界外推約 1.5 km，簡化到約 2 km
mask = unary_union([p for p in parts(th) if p.area > 0.0016]).buffer(0.015).simplify(0.02)
mrings = [[(round(y, 3), round(x, 3)) for (x, y) in p.exterior.coords] for p in parts(mask)]
print('land rings', len(mrings), 'points', sum(len(r) for r in mrings))
open('th-land.ts', 'w').write(
    "/**\n * 泰國的陸地範圍（約 20 km² 以上的島，國界外推約 1.5 km，沿海的路、橋才算得進來；簡化到約 2 km）：\n"
    " * 拉遠（65 km 以上）的道路、綠地、河湖只畫泰國的（streets.ts 的 REGIONS）。\n"
    f" * {HEAD}\n */\nimport {{ decodeRings }} from './geo';\n\nexport const TH_LAND_CODE = '{enc(mrings)}';\nexport const TH_LAND: Array<Array<[number, number]>> = decodeRings(TH_LAND_CODE);\n")
