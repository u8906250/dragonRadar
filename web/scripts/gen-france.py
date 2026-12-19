"""
產生 web/src/france*.ts、web/src/fr-land.ts 的資料（法國本土和科西嘉拉遠時的海岸線、湖岸、大區界、國界、地名、陸地範圍）。
荷蘭那一塊（netherlands.ts）的範圍包到里耳附近，兩塊的陸地不能重疊（塗海用 evenodd，疊在一起會變成洞），所以分成幾塊方框：
本土（北緯 49.9 度以南）、北邊兩塊（皮卡第；加萊，到東經 2.9 度接荷蘭那一塊）、科西嘉。方框避開英國（康瓦爾、肯特照舊用世界海岸線，不會切一半）。
海外的省（瓜地洛普、留尼旺…）不畫。
用法：在 ne/ 放 world-atlas@2 的 land-10m.json、countries-10m.json 和 Natural Earth 的 GeoJSON
（ne_10m_lakes.geojson、ne_10m_lakes_europe.geojson、ne_10m_admin_1_states_provinces.geojson、ne_10m_populated_places.geojson，
github.com/nvkelso/natural-earth-vector 的 geojson/），裝 shapely（pip install --target geo-lib shapely），
然後 python3 gen-france.py：印出檢查結果，寫出 france.ts、france-north.ts、france-corsica.ts、fr-land.ts（整個檔案，複製到 web/src/）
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

# 幾塊（s, w, n, e）
BLOCKS = {
    'main': (42.2, -5.3, 49.9, 8.26),
    'picardy': (49.9, 0.3, 50.6, 5.0),
    'calais': (50.6, 1.45, 51.3, 2.9),
    'corsica': (41.32, 8.4, 43.1, 9.7),
}
ALL = unary_union([box(W, S, E, N) for S, W, N, E in BLOCKS.values()])

dc, gc = topo('ne/countries-10m.json')
by_id = {}
for g in dc['objects']['countries']['geometries']:
    if g.get('id') in ('250', '056', '442', '276', '756', '380', '724', '020', '492'): by_id.setdefault(g['id'], []).append(gc(g))
# 法國本土、科西嘉（海外的省不算）
fr = unary_union(by_id['250']).intersection(box(-6, 41, 10, 52))
neighbors = unary_union([g for k, v in by_id.items() if k != '250' for g in v])
dl, gl = topo('ne/land-10m.json')
land = unary_union([gl(g) for g in dl['objects']['land']['geometries']]).intersection(box(-8, 39, 12, 53))

# 湖：約 10 km² 以上的扣掉才畫得出湖岸（日內瓦湖、納沙泰爾湖、朗德的潟湖…），兩個檔重複的合起來；碰到方框邊的不扣（會切一半）
lakes = []
for fn in ('ne/ne_10m_lakes.geojson', 'ne/ne_10m_lakes_europe.geojson'):
    for f in json.load(open(fn))['features']:
        g = shape(f['geometry']).buffer(0)
        if g.area < 0.0013 or not any(box(W, S, E, N).contains(g) for S, W, N, E in BLOCKS.values()): continue
        lakes.append(g)
        print('lake', f['properties'].get('name'), round(g.area * 111 * 78, 1), 'km2')
dry = land.difference(unary_union(lakes))
# 先整片簡化（約 400 m）再切成幾塊：兩塊接在一起的地方才剛好一樣；約 1 km² 以下的小島不畫
tidy = [make_valid(p.simplify(0.0036, preserve_topology=False)) for p in parts(dry) if p.area >= 1e-4 and p.intersects(ALL)]

# 大區界（陸地上的）、跟鄰國的國界；簡化到約 500 m
deps = [f for f in json.load(open('ne/ne_10m_admin_1_states_provinces.geojson'))['features'] if f['properties'].get('adm0_a3') == 'FRA' and f['properties'].get('type_en') == 'Metropolitan department']
dep = [(f['properties']['region'], shape(f['geometry']).buffer(0)) for f in deps]
regions = {k: unary_union([g for r, g in dep if r == k]).buffer(0.0005).buffer(-0.0005) for k in dict.fromkeys(r for r, _ in dep)}
# 大區界：不同大區的兩個省共用的邊（省界的點一模一樣，直接取重疊的線；用合併過的大區算會斷成很多小段）
inner = unary_union([a.boundary.intersection(b.boundary) for i, (ra, a) in enumerate(dep) for rb, b in dep[i + 1:] if ra != rb and a.intersects(b)])
border = fr.boundary.intersection(neighbors.buffer(0.01))
onland = dry.buffer(-0.002)
lines = []
for g in (inner, border):
    for l in merged(g.intersection(onland)):
        if not isinstance(l, LineString) or l.length < 0.03: continue
        lines.append([(y, x) for (x, y) in l.simplify(0.005).coords])
print('lines', len(lines), 'points', sum(len(l) for l in lines))

# 大區名（台灣常用的寫法；普羅旺斯-阿爾卑斯-蔚藍海岸太長，中間那段不寫）
REGION_ZH = {
    'Hauts-de-France': '上法蘭西', 'Grand Est': '大東部', "Provence-Alpes-Côte-d'Azur": '普羅旺斯-蔚藍海岸', 'Auvergne-Rhône-Alpes': '奧弗涅-隆-阿爾卑斯',
    'Nouvelle-Aquitaine': '新亞奎丹', 'Occitanie': '奧克西塔尼', 'Bourgogne-Franche-Comté': '勃艮第-法蘭琪-康堤', 'Pays de la Loire': '羅亞爾河地區',
    'Bretagne': '布列塔尼', 'Normandie': '諾曼第', 'Corse': '科西嘉', 'Centre-Val de Loire': '中央-羅亞爾河谷', 'Île-de-France': '法蘭西島',
}
# 城市名：Natural Earth 的繁體中文名改成台灣常用的
CITY_ZH = {
    'Annecy': '安錫', 'Roanne': '羅安', 'St.-Brieuc': '聖布里厄', 'Poitier': '普瓦捷', 'Angers': '昂傑', 'Biarritz': '比亞里茨', 'Aix-en-Provence': '艾克斯', 'Perpignan': '佩皮尼昂',
    'Clermont-Ferrand': '克萊蒙費朗', 'Saint-Étienne': '聖艾蒂安', 'Grenoble': '格勒諾勃', 'Cherbourg': '瑟堡', 'Caen': '康城', 'Le Mans': '利曼', 'Ajaccio': '阿雅克肖', 'Montpellier': '蒙佩利爾',
    'Vichy': '維琪', 'Brive': '布里夫', 'Troyes': '特魯瓦', 'Reims': '漢斯', 'Metz': '梅斯', 'Tours': '圖爾', 'Rouen': '盧昂', 'Lille': '里爾', 'Toulouse': '土魯斯', 'Le Havre': '勒阿弗爾',
    'Dijon': '第戎', 'Auxerre': '歐塞爾', 'Besançon': '貝桑松', 'Béziers': '貝濟耶', 'Tarbes': '塔布', 'Brest': '布雷斯特',
}
# 太靠近大城市、沒什麼人知道的不寫
SKIP_CITY = {'Melun'}
# 台灣人常去、Natural Earth 沒有的（OpenStreetMap 的市中心）
EXTRA_CITY = [('坎城', 43.5515, 7.0174), ('亞維儂', 43.9493, 4.8055), ('亞爾', 43.6767, 4.6278), ('科爾馬', 48.0794, 7.3585), ('霞慕尼', 45.9237, 6.8694), ('敦克爾克', 51.0344, 2.3768), ('聖馬洛', 48.6493, -2.0257)]

def label_of(g):
    top = max(p.area for p in parts(g))
    big = min((p for p in parts(g) if p.area > top * 0.2), key=lambda p: p.distance(g.centroid))
    return polylabel(big, tolerance=0.005)
rlabels = []
for name, g in regions.items():
    pt = label_of(g.difference(unary_union(lakes)))
    rlabels.append((REGION_ZH[name], round(pt.y, 4), round(pt.x, 4)))
cities = [(CITY_ZH.get(p['NAME'], p['NAME_ZHT']), round(p['LATITUDE'], 4), round(p['LONGITUDE'], 4)) for f in json.load(open('ne/ne_10m_populated_places.geojson'))['features'] for p in [f['properties']]
          if p.get('ADM0_A3') == 'FRA' and p['LATITUDE'] > 41 and p['NAME'] not in SKIP_CITY] + EXTRA_CITY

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

def coast_of(key):
    S, W, N, E = BLOCKS[key]
    out = []
    for p in tidy:
        for poly in parts(p.intersection(box(W, S, E, N))):
            if poly.geom_type != 'Polygon' or poly.is_empty: continue
            for r in [poly.exterior, *poly.interiors]: out.append([(y, x) for (x, y) in r.coords])
    print(key, 'coast', len(out), 'points', sum(len(r) for r in out))
    return out

# 地名、界線放哪一塊：科西嘉、加萊那一塊（靠近時本土不一定載入）放自己的，其他（含里耳，在荷蘭那一塊的範圍裡）都放本土
def home(la, ln):
    for key in ('corsica', 'calais'):
        S, W, N, E = BLOCKS[key]
        if S <= la <= N and W <= ln <= E: return key
    return 'main'
far = {k: sorted([r for r in rlabels if home(r[1], r[2]) == k], key=lambda r: -r[1]) for k in BLOCKS}
near = {k: sorted([r for r in cities if home(r[1], r[2]) == k], key=lambda r: -r[1]) for k in BLOCKS}
for k in BLOCKS: print(k, [n for n, _, _ in far[k]], [n for n, _, _ in near[k]])

HEAD = '資料：Natural Earth 1:10m（公有領域），web/scripts/gen-france.py 產生；格式跟 eastasia.ts 一樣（decodeRings）'
# 多近寫城市名：大區約 200 公里寬，33～100 km 的畫面裡常常一個大區名都沒有，所以城市寫到 100 km
NEAR_KM = 100
consts = lambda p, k, ls: (
    f"const {p}_COAST = '{enc(coast_of(k))}';\n" + f"const {p}_LINES = '{enc(ls)}';\n"
    f"const {p}_REGIONS: Array<[string, number, number]> = [\n{fmt(far[k])}{',' if far[k] else ''}\n];\n"
    f"const {p}_CITIES: Array<[string, number, number]> = [\n{fmt(near[k])}{',' if near[k] else ''}\n];\n")
rm = lambda p: f"{{ coast: decodeRings({p}_COAST), lines: decodeRings({p}_LINES), far: {p}_REGIONS, near: {p}_CITIES, nearKm: {NEAR_KM} }}"
imports = "import { decodeRings, type RegionMap } from './geo';\n\n"
open('france.ts', 'w').write(
    "/**\n * 法國拉遠（16 km 以上）的地圖：本土（北緯 49.9 度以南的海岸；大區界、國界、地名是整個本土的），雷達附近碰到這一塊才載入\n"
    " * （main.ts 的 REGION_SLOTS；2026-12-19 使用者說把法國畫出來）。海外的省不畫。\n"
    f" * {HEAD}\n */\n" + imports + consts('FR', 'main', lines) + "\n/** 雷達加畫的（main.ts 的 REGION_SLOTS） */\nexport const REGION_MAP: RegionMap = " + rm('FR') + ";\n")
open('france-north.ts', 'w').write(
    "/**\n * 法國北邊的海岸：皮卡第（北緯 49.9～50.6 度）和加萊、敦克爾克（北緯 50.6 度以北，到東經 2.9 度接荷蘭那一塊 netherlands.ts）。\n"
    " * 兩塊方框（陸地不能跟荷蘭那一塊重疊），大區界、國界在 france.ts。\n"
    f" * {HEAD}\n */\n" + imports + consts('PICARDY', 'picardy', []) + consts('CALAIS', 'calais', [])
    + "\n/** 雷達加畫的（main.ts 的 REGION_SLOTS） */\nexport const PICARDY_MAP: RegionMap = " + rm('PICARDY') + ";\nexport const CALAIS_MAP: RegionMap = " + rm('CALAIS') + ";\n")
open('france-corsica.ts', 'w').write(
    "/**\n * 法國的科西嘉島：雷達附近碰到這一塊才載入（main.ts 的 REGION_SLOTS），其他的在 france.ts。\n"
    f" * {HEAD}\n */\n" + imports + consts('CORSICA', 'corsica', []) + "\n/** 雷達加畫的（main.ts 的 REGION_SLOTS） */\nexport const REGION_MAP: RegionMap = " + rm('CORSICA') + ";\n")

# 陸地範圍（拉遠時只畫法國的路、綠地、河湖用；每個人都會載入，要小）：約 20 km² 以上的島，國界外推約 1.5 km，簡化到約 2 km
mask = unary_union([p for p in parts(fr) if p.area > 0.0025]).buffer(0.02).simplify(0.02)
mrings = [[(round(y, 3), round(x, 3)) for (x, y) in p.exterior.coords] for p in parts(mask)]
print('land rings', len(mrings), 'points', sum(len(r) for r in mrings))
open('fr-land.ts', 'w').write(
    "/**\n * 法國本土和科西嘉的陸地範圍（約 20 km² 以上的島，國界外推約 1.5 km，沿海的路、橋才算得進來；簡化到約 2 km）：\n"
    " * 拉遠（65 km 以上）的道路、綠地、河湖只畫法國的（streets.ts 的 REGIONS）。\n"
    f" * {HEAD}\n */\nimport {{ decodeRings }} from './geo';\n\nexport const FR_LAND_CODE = '{enc(mrings)}';\nexport const FR_LAND: Array<Array<[number, number]>> = decodeRings(FR_LAND_CODE);\n")
