#!/usr/bin/env python3
"""
地球 3D 國館外面的信義區（2026-12-21 使用者說「幫我把台北市議會 台北市政府 101畫出來 並把附近的路畫出來 可以從國館走過去」；
其他大樓照 OSM 畫、走得到「國館到 101 這一塊」：這兩個是使用者選的）。產生 web/public/earth3d/xinyi.json，3D 國館在地球才讀（earth-city3d.ts）。

來源：OpenStreetMap（© OpenStreetMap contributors，ODbL）。Overpass 的鏡像太忙，用官方 API 的 map（AREA 切 4×4 塊，每 1.5 秒一塊）
抓到 web/scripts/.earth3d/map/（重抓就刪掉那個資料夾）。收：
- 房子：building 的外框（multipolygon 有洞）；有畫 building:part 的照分段畫（分段蓋到外框一半以上就不畫外框，OSM 的 3D 房子慣例）。
  高度照 height、min_height，沒有就照 building:levels × 一層樓高（LEVEL_H，估的），都沒有照大小估（estimate_h，估的）。
  101 的塔（101 中心 45 公尺內、100 公尺以上的那幾段）不收，taipei101.ts 畫；外觀的類型（style）照 OSM 的用途、高度、材質分，
  顏色照 building:colour，沒寫的 earth-city3d.ts 照類型挑
- 市政府（way 142113976）、市議會（way 229737339）、101 購物中心（way 64566862，「台北101」外框 way 1159328965 裡塔以外的分段也算）裡面的分段另外標類型（照片對照外觀，earth-city3d.ts 畫）
- 馬路：highway 的車道（隧道、地下的不收），寬度照 width，沒寫照 lanes × 3.25，都沒有照種類估（ROAD_W）；路口記下來（標線在路口斷開）；
  步道（人行道、穿越道以外的，草地上看得到）
- 斑馬線：footway=crossing 的線（沒畫線、只有點的照那條路的寬度橫過去；crossing=unmarked、no 不畫），號誌化的兩頭放行人號誌
- 樹：natural=tree 的點、tree_row 每 7 公尺一棵（樹冠照 diameter_crown，沒寫的估）；草地、花台、樹林；水池、噴水池；路燈（street_lamp）
國館（zhongshan.ts 的外框）裡面的都不收（國館照原本的畫）。
座標：跟 park3d.ts 一樣的原點，往東、往北的公尺 ×Q 取整數，第一點寫實際值、之後寫跟前一點的差。
用法：python3 web/scripts/gen-earth3d.py
"""
import glob
import json
import math
import os
import re
import subprocess
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.earth3d', 'map')
OUT = os.path.join(HERE, '..', 'public', 'earth3d', 'xinyi.json')
O = (25.0394, 121.5596)
MY = 110574
MX = 111320 * math.cos(math.radians(O[0]))
Q = 4
# 抓、畫的範圍（看得到的）和走得到的範圍（公尺：西、南、東、北）：走得到的是國館到 101（光復南路、忠孝東路、松智路、信義路）
AREA = (-550, -1050, 1000, 550)
WALK = (-215, -730, 640, 215)
TOWER_101 = (525.4, -633.8)
CITY_HALL = 142113976
# 市政府東門花崗岩入口前面那段 3 層的門廊（門、直的招牌貼在它外面）
HALL_EAST_PORCH = 1339509873
COUNCIL = 229737339
COUNCIL_DRUM = 1334991484
MALL_101 = 64566862
# 「台北101」整個外框：裡面塔以外的分段（5 層的裙樓、往圓頂一階階升高的屋頂）都是購物中心的外觀
OUTLINE_101 = 1159328965
# 空橋：沒寫寬度的寬幾公尺；屋頂離地（底、頂）
SKY_W = 4.0
SKY_ROOF = (8.6, 9.0)
# 一層樓幾公尺（估的）：照用途；市政府、市議會是辦公大樓
LEVEL_H = {'residential': 3.1, 'apartments': 3.1, 'house': 3.1, 'dormitory': 3.1, 'office': 3.6, 'commercial': 3.6, 'government': 3.8, 'public': 3.8, 'retail': 4.2, 'hotel': 3.3}
SPECIAL_LEVEL_H = 3.9
# 馬路寬（公尺，估的；沒寫 width、lanes 才用）：雙向、單向（分開畫的大路一邊）
ROAD_W = {'p': (16, 10.5), 's': (12, 8), 't': (9, 6.5), 'm': (6, 4.5), 'v': (4, 3.5), 'b': (7, 3.5)}
ROAD_CLS = {
    'motorway': 'p', 'trunk': 'p', 'primary': 'p', 'motorway_link': 'p', 'trunk_link': 'p', 'primary_link': 'p',
    'secondary': 's', 'secondary_link': 's', 'tertiary': 't', 'tertiary_link': 't',
    'unclassified': 'm', 'residential': 'm', 'living_street': 'm', 'road': 'm', 'service': 'v', 'busway': 'b',
}
PATHS = {'footway': 2.5, 'path': 2.5, 'cycleway': 2.5, 'steps': 2.5, 'pedestrian': 5}
GREEN = [('landuse', {'grass', 'meadow', 'flowerbed', 'village_green', 'forest'}), ('natural', {'grassland', 'scrub', 'wood', 'heath'}), ('leisure', {'garden'})]
COLOURS = {'white': '#f2f2ee', 'grey': '#9a9a96', 'gray': '#9a9a96', 'lightgrey': '#c8c8c4', 'darkgrey': '#5e5e5c', 'black': '#2b2b2b', 'brown': '#8a6a52', 'beige': '#e5d8bd', 'red': '#a5473b', 'blue': '#6d87a3', 'yellow': '#e3cf8a', 'tan': '#d2b48c', 'silver': '#c0c4c8', 'wheat': '#f5deb3'}

en_ = lambda lat, lng: ((lng - O[1]) * MX, (lat - O[0]) * MY)


def fetch():
    """AREA 切 4×4 塊，官方 API 的 map（一塊約 390×400 公尺，不會超過 5 萬個點）"""
    S, N = O[0] + AREA[1] / MY, O[0] + AREA[3] / MY
    W, E = O[1] + AREA[0] / MX, O[1] + AREA[2] / MX
    os.makedirs(CACHE, exist_ok=True)
    for i in range(4):
        for j in range(4):
            f = os.path.join(CACHE, f'{i}_{j}.json')
            if os.path.exists(f) and os.path.getsize(f) > 1000:
                continue
            s, n = S + (N - S) * i / 4, S + (N - S) * (i + 1) / 4
            w, e = W + (E - W) * j / 4, W + (E - W) * (j + 1) / 4
            url = f'https://api.openstreetmap.org/api/0.6/map.json?bbox={w:.5f},{s:.5f},{e:.5f},{n:.5f}'
            subprocess.run(['curl', '-s', '-m', '120', '-A', 'dragon-radar-gen/1.0', '-o', f, url], check=True)
            time.sleep(1.5)


def num(s):
    m = re.match(r'\s*(-?\d+(?:\.\d+)?)', s or '')
    return float(m.group(1)) if m else None


def area(r):
    return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2


def centroid(r):
    return (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r))


def in_ring(p, r):
    c = False
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i], r[i - 1]
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < x1 + (p[1] - y1) * (x2 - x1) / (y2 - y1):
            c = not c
    return c


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)


def hash01(x, y, k=0):
    v = math.sin(round(x * 4) * 12.9898 + round(y * 4) * 78.233 + k * 37.719) * 43758.5453
    return v - math.floor(v)


def enc(pts):
    """×Q 取整數，第一點實際值、之後跟前一點的差"""
    out, px, py = [], 0, 0
    for x, y in pts:
        qx, qy = round(x * Q), round(y * Q)
        out += [qx - px, qy - py]
        px, py = qx, qy
    return ','.join(map(str, out))


def main():
    fetch()
    nodes, ways, rels = {}, {}, {}
    for f in glob.glob(os.path.join(CACHE, '*.json')):
        for e in json.load(open(f))['elements']:
            {'node': nodes, 'way': ways, 'relation': rels}[e['type']][e['id']] = e
    en = lambda i: en_(nodes[i]['lat'], nodes[i]['lon'])
    zs = open(os.path.join(HERE, '..', 'src', 'zhongshan.ts'), encoding='utf8').read()
    park = [en_(a, b) for a, b in json.loads(re.search(r'outline: (\[\[.*?\]\]),', zs).group(1))]
    in_park = lambda p: in_ring(p, park)
    in_area = lambda p, m=0: AREA[0] - m <= p[0] <= AREA[2] + m and AREA[1] - m <= p[1] <= AREA[3] + m

    def way_pts(w):
        return [en(i) for i in w['nodes'] if i in nodes]

    def closed_ring(w):
        if len(w['nodes']) < 4 or w['nodes'][0] != w['nodes'][-1] or any(i not in nodes for i in w['nodes']):
            return None
        return [en(i) for i in w['nodes'][:-1]]

    def rel_rings(r):
        """multipolygon 的外圈、洞（開放的線頭尾接起來）"""
        out = {'outer': [], 'inner': []}
        for role in out:
            segs = [ways[m['ref']]['nodes'] for m in r['members'] if m['type'] == 'way' and m.get('role', 'outer') in ((role,) if role == 'inner' else ('outer', '')) and m['ref'] in ways]
            segs = [s[:] for s in segs if all(i in nodes for i in s)]
            while segs:
                cur = segs.pop()
                while cur[0] != cur[-1]:
                    for k, s in enumerate(segs):
                        if s[0] == cur[-1]:
                            cur += s[1:]
                        elif s[-1] == cur[-1]:
                            cur += s[::-1][1:]
                        elif s[-1] == cur[0]:
                            cur = s + cur[1:]
                        elif s[0] == cur[0]:
                            cur = s[::-1] + cur[1:]
                        else:
                            continue
                        segs.pop(k)
                        break
                    else:
                        break
                if cur[0] == cur[-1] and len(cur) >= 4:
                    out[role].append([en(i) for i in cur[:-1]])
        return out['outer'], out['inner']

    def norm(outer, holes):
        o = outer if area(outer) > 0 else outer[::-1]
        return [o] + [h if area(h) < 0 else h[::-1] for h in holes]

    # ---- 房子
    items = []  # {rings, tags, id, part}
    for w in ways.values():
        t = w.get('tags', {})
        # 地下的（捷運市政府站、國父紀念館站、象山站）不畫：以前畫成房子橫在忠孝東路上
        if ('building' not in t and 'building:part' not in t) or t.get('location') == 'underground':
            continue
        r = closed_ring(w)
        if r and abs(area(r)) >= 4:
            items.append({'rings': norm(r, []), 'tags': t, 'id': w['id'], 'part': 'building:part' in t})
    for r in rels.values():
        t = r.get('tags', {})
        if t.get('type') != 'multipolygon' or ('building' not in t and 'building:part' not in t):
            continue
        outers, inners = rel_rings(r)
        for o in outers:
            holes = [h for h in inners if in_ring(centroid(h), o)]
            if abs(area(o)) >= 4:
                items.append({'rings': norm(o, holes), 'tags': t, 'id': -r['id'], 'part': 'building:part' in t})
    for it in items:
        it['c'] = centroid(it['rings'][0])
        it['a'] = area(it['rings'][0]) + sum(area(h) for h in it['rings'][1:])
    items = [it for it in items if in_area(it['c']) and not in_park(it['c'])]
    parts = [it for it in items if it['part']]
    outlines = {it['id']: it for it in items if not it['part']}
    # 每個分段在哪一棟裡面（市政府、市議會的分段另外標）
    owner = {}
    for p in parts:
        for b in outlines.values():
            if abs(p['c'][0] - b['c'][0]) < 300 and abs(p['c'][1] - b['c'][1]) < 300 and in_ring(p['c'], b['rings'][0]):
                owner[p['id']] = b['id']
                b.setdefault('covered', 0)
                b['covered'] += p['a']
                break
    # 人行空橋（信義區的空中步道）：橋面、兩邊玻璃欄杆、柱子（earth-city3d.ts 畫）；屋頂是 OSM 另外的 building=roof（1 樓以上那幾片）
    sky = []
    for w in ways.values():
        t = w.get('tags', {})
        if t.get('highway') != 'footway' or t.get('bridge') in (None, 'no') or ((num(t.get('layer')) or 0) < 1 and '空橋' not in t.get('name', '')):
            continue
        pts = way_pts(w)
        if len(pts) >= 2 and any(in_area(p) for p in pts) and not all(in_park(p) for p in pts):
            sky.append((num(t.get('width')) or SKY_W, pts))

    def near_sky(p, m):
        return any(seg_dist(p, a, b) < m for _, pts in sky for a, b in zip(pts, pts[1:]))

    sky_roofs = []
    blds = []
    for it in items:
        t = it['tags']
        if not it['part'] and it.get('covered', 0) >= 0.5 * it['a']:
            continue
        kind = t.get('building:part') if it['part'] and t.get('building:part') not in (None, 'yes') else t.get('building', 'yes')
        own = owner.get(it['id'], it['id'])
        special = own in (CITY_HALL, COUNCIL)
        lh = SPECIAL_LEVEL_H if special else LEVEL_H.get(kind, 3.3)
        h, lv = num(t.get('height')), num(t.get('building:levels'))
        if h is None and lv is not None:
            h = (lv + (num(t.get('roof:levels')) or 0)) * lh
        mh = num(t.get('min_height'))
        if mh is None:
            ml = num(t.get('building:min_level'))
            mh = ml * lh if ml is not None else 0
        if kind == 'construction' and h is None:
            continue
        if kind == 'roof' and mh >= 2.5 and near_sky(it['c'], 6):
            # 空橋的屋頂：在橋面上面（SKY_ROOF）
            mh, h = SKY_ROOF
            sky_roofs.append(it['rings'][0])
        elif kind == 'roof':
            # 屋頂棚子（加油站、入口的雨遮）：薄薄一片，人走得過去
            h = h or 4.5
            mh = max(mh, h - 0.6)
        if h is None:
            a, k = it['a'], hash01(*it['c'])
            h = 3 if a < 30 else (2 + math.floor(k * 3)) * 3.2 if a < 120 else (4 + math.floor(k * 3)) * 3.2
        if math.hypot(it['c'][0] - TOWER_101[0], it['c'][1] - TOWER_101[1]) < 45 and h > 100:
            continue  # 101 的塔：taipei101.ts 畫
        if h <= mh + 0.3:
            continue
        mat = (t.get('building:material') or t.get('building:facade:material') or '').lower()
        col = (t.get('building:colour') or '').lower()
        col = col if re.fullmatch(r'#[0-9a-f]{6}', col) else COLOURS.get(col, '')
        if own == CITY_HALL:
            # 市政府：米色磁磚、小方窗；四個入口那幾塊（5 層以下、大的）是深紅褐色花崗岩（照片）
            style = 'K' if ((lv or 99) <= 5 and it['a'] >= 400) or it['id'] == HALL_EAST_PORCH else 'H'
            col = ''
        elif own == COUNCIL:
            style = 'D' if it['id'] == COUNCIL_DRUM else 'C'
        elif it['id'] == MALL_101 or own == OUTLINE_101:
            style = 'M'
        elif kind == 'roof':
            style = 'R'
        elif 'glass' in mat:
            style = 'g'
        elif kind in ('residential', 'apartments', 'house', 'dormitory', 'terrace'):
            style = 'r'
        elif h >= 45:
            style = 'g' if hash01(*it['c'], 3) < 0.6 else 'o'
        elif kind in ('commercial', 'office', 'retail', 'hotel', 'government', 'public', 'school', 'university', 'transportation', 'train_station', 'parking', 'hospital'):
            style = 'o'
        else:
            style = 'r'
        blds.append(f"{h:.1f},{mh:.1f},{style},{col}:" + '/'.join(enc(r) for r in it['rings']))
    print('buildings', len(blds), 'from', len(items))

    # ---- 馬路
    def skip_way(t):
        return (t.get('tunnel') not in (None, 'no')) or (num(t.get('layer')) or 0) < 0 or t.get('covered') == 'yes' or t.get('area') == 'yes' or t.get('indoor') not in (None, 'no')

    roads = []  # (cls, w, lanes, two, node ids)
    for w in ways.values():
        t = w.get('tags', {})
        cls = ROAD_CLS.get(t.get('highway'))
        if not cls or skip_way(t) or t.get('bridge') not in (None, 'no'):
            continue
        ids = [i for i in w['nodes'] if i in nodes]
        if len(ids) < 2:
            continue
        two = t.get('oneway') not in ('yes', '-1', 'true', '1')
        lanes = int(num(t.get('lanes')) or 0)
        wd = num(t.get('width'))
        if not wd or not 2 <= wd <= 60:
            wd = lanes * 3.25 + 0.5 if lanes else ROAD_W[cls][0 if two else 1]
        roads.append((cls, wd, lanes, two, ids))
    # 路口：兩條以上的路共用的點（標線在這裡斷開，斷多遠照接到的路最寬的一半）
    use = {}
    for cls, wd, lanes, two, ids in roads:
        for k, i in enumerate(ids):
            ends = k in (0, len(ids) - 1)
            u = use.setdefault(i, [0, 0])
            u[0] += 1 if ends else 2
            u[1] = max(u[1], wd / 2)
    junctions = {i: u[1] for i, u in use.items() if u[0] >= 3}
    road_out, segs = [], []
    for cls, wd, lanes, two, ids in roads:
        pts = [en(i) for i in ids]
        if not any(in_area(p, 50) for p in pts) or all(in_park(p) for p in pts):
            continue
        road_out.append(f"{cls},{wd:.1f},{lanes},{1 if two else 0}:{enc(pts)}")
        segs += [(pts[k], pts[k + 1], wd / 2) for k in range(len(pts) - 1)]
    junc_out = [(en(i), r + 1.5) for i, r in junctions.items() if in_area(en(i))]
    print('roads', len(road_out), 'junctions', len(junc_out))

    def on_road(p, m=0):
        return any(seg_dist(p, a, b) < hw + m for a, b, hw in segs if abs(p[0] - a[0]) < 80 and abs(p[1] - a[1]) < 80)

    # 步道（人行道、穿越道以外的；草地上看得到）
    paths = []
    for w in ways.values():
        t = w.get('tags', {})
        pw = PATHS.get(t.get('highway'))
        if not pw or skip_way(t) or t.get('bridge') not in (None, 'no') or t.get('footway') in ('sidewalk', 'crossing') or t.get('area') == 'yes':
            continue
        pts = way_pts(w)
        if len(pts) >= 2 and any(in_area(p) for p in pts) and not all(in_park(p) for p in pts):
            paths.append(f"{pw}:{enc(pts)}")

    # ---- 斑馬線、行人號誌
    crossings = []
    on_cross_way = set()

    def add_cross(a, b, sig):
        L = math.dist(a, b)
        if L < 2 or not in_area(a) or in_park(a) or in_park(b):
            return
        crossings.append(f"{a[0]:.1f},{a[1]:.1f},{b[0]:.1f},{b[1]:.1f},{5 if L > 25 else 4},{1 if sig else 0}")

    for w in ways.values():
        t = w.get('tags', {})
        if not (t.get('footway') == 'crossing' or t.get('highway') == 'crossing' or t.get('cycleway') == 'crossing'):
            continue
        if t.get('crossing') in ('unmarked', 'no') or t.get('crossing:markings') == 'no' or skip_way(t):
            continue
        ids = [i for i in w['nodes'] if i in nodes]
        on_cross_way.update(ids)
        sig = t.get('crossing') == 'traffic_signals' or t.get('crossing:signals') == 'yes' or any(nodes[i].get('tags', {}).get('crossing') == 'traffic_signals' for i in ids)
        # OSM 的穿越道常常連人行道一起畫：只畫在馬路上的那幾段（每 0.5 公尺看一次在不在馬路上）
        pts = [en(i) for i in ids]
        run = []
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            for k in range(int(L / 0.5) + 1):
                q = (a[0] + (b[0] - a[0]) * min(1, k * 0.5 / L), a[1] + (b[1] - a[1]) * min(1, k * 0.5 / L)) if L else a
                if on_road(q, 0.2):
                    run.append(q)
                elif run:
                    add_cross(run[0], run[-1], sig)
                    run = []
        if run:
            add_cross(run[0], run[-1], sig)
    road_of = {}
    for cls, wd, lanes, two, ids in roads:
        for k, i in enumerate(ids):
            road_of.setdefault(i, (wd, ids, k))
    for n in nodes.values():
        t = n.get('tags', {})
        if t.get('highway') != 'crossing' or n['id'] in on_cross_way or t.get('crossing') in ('unmarked', 'no') or t.get('crossing:markings') == 'no' or n['id'] not in road_of:
            continue
        wd, ids, k = road_of[n['id']]
        a, b = en(ids[max(0, k - 1)]), en(ids[min(len(ids) - 1, k + 1)])
        d = math.dist(a, b) or 1
        nx, ny = -(b[1] - a[1]) / d, (b[0] - a[0]) / d
        p = en(n['id'])
        half = wd / 2 + 0.3
        add_cross((p[0] - nx * half, p[1] - ny * half), (p[0] + nx * half, p[1] + ny * half), t.get('crossing') == 'traffic_signals')
    print('crossings', len(crossings))

    # ---- 樹、草地、水、路燈
    bld_rings = [it['rings'] for it in items]

    def in_bld(p):
        return any(in_ring(p, r[0]) and not any(in_ring(p, h) for h in r[1:]) for r in bld_rings if abs(r[0][0][0] - p[0]) < 300 and abs(r[0][0][1] - p[1]) < 300)

    trees = []

    def add_tree(p, t, k):
        if not in_area(p) or in_park(p) or on_road(p, -0.5) or in_bld(p):
            return
        r = (num(t.get('diameter_crown')) or 0) / 2 or 2.3 + hash01(*p, k) * 1.2
        h = num(t.get('height')) or 6.5 + hash01(*p, k + 1) * 3.5
        trees.append(f"{p[0]:.1f},{p[1]:.1f},{min(r, 7):.1f},{min(h, 20):.1f}")

    for n in nodes.values():
        t = n.get('tags', {})
        if t.get('natural') == 'tree':
            add_tree(en(n['id']), t, 1)
    for w in ways.values():
        t = w.get('tags', {})
        if t.get('natural') != 'tree_row':
            continue
        pts = way_pts(w)
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            for s in range(int(L // 7) + 1):
                f = min(1, (s * 7 + 3.5) / L) if L else 0
                add_tree((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), t, 5)
    print('trees', len(trees))

    def areas(match):
        out = []
        for w in ways.values():
            t = w.get('tags', {})
            r = closed_ring(w)
            if r and match(t) and 'building' not in t:
                out.append(norm(r, []))
        for rel in rels.values():
            t = rel.get('tags', {})
            if t.get('type') == 'multipolygon' and match(t) and 'building' not in t:
                outers, inners = rel_rings(rel)
                out += [norm(o, [h for h in inners if in_ring(centroid(h), o)]) for o in outers]
        return ['/'.join(enc(r) for r in rings) for rings in out if in_area(centroid(rings[0]), 100) and not in_park(centroid(rings[0])) and not in_bld(centroid(rings[0]))]

    green = areas(lambda t: any(t.get(k) in v for k, v in GREEN))
    water = areas(lambda t: t.get('natural') == 'water' or t.get('amenity') == 'fountain' or t.get('water') in ('pond', 'basin', 'reflecting_pool'))
    lamps = [f"{p[0]:.1f},{p[1]:.1f}" for p in (en(n['id']) for n in nodes.values() if n.get('tags', {}).get('highway') == 'street_lamp') if in_area(p) and not in_park(p)]
    print('green', len(green), 'water', len(water), 'lamps', len(lamps))

    # ---- 路邊的路燈（2026-12-21 使用者說「路上晚上可以開路燈嗎」：OSM 在這一塊只標了 17 支，其他照台北的馬路估的）
    # 大馬路（主要、次要、三級道路）兩邊錯開每 30 公尺一支、10 公尺高、燈臂 2 公尺伸到路上；巷子、一般道路一邊每 25 公尺一支、7 公尺高；
    # 單行道（雙向分開畫的大路）只放右手邊（外側）。路口（別條路上）、房子裡、斑馬線 4 公尺內、樹幹旁、OSM 路燈 10 公尺內、別支 12 公尺內的不放
    cross_segs = []
    for c in crossings:
        x1, y1, x2, y2 = (float(v) for v in c.split(',')[:4])
        cross_segs.append(((x1, y1), (x2, y2)))
    tree_pts = [tuple(float(v) for v in t.split(',')[:2]) for t in trees]
    osm_lamps = [tuple(float(v) for v in l.split(',')) for l in lamps]
    placed = []

    def near(p, pts, r):
        return any(abs(p[0] - q[0]) < r and abs(p[1] - q[1]) < r and math.dist(p, q) < r for q in pts)

    street_lamps = []
    for cls, wd, lanes, two, ids in roads:
        if cls not in ('p', 's', 't', 'm'):
            continue
        pts = [en(i) for i in ids]
        if not any(in_area(p) for p in pts):
            continue
        big = cls in ('p', 's', 't')
        step, h, arm = (30, 10, 2.0) if big else (25, 7, 1.2)
        sides = ([1, -1] if big else [1]) if two else [-1]
        total = 0
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            if L < 0.5:
                continue
            dx, dy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            nx, ny = -dy, dx
            for side in sides:
                # 兩邊錯開半個間隔
                off = (step / 2 if side == -1 and two and big else 0) + step / 2
                k0 = math.ceil((total - off) / step)
                s0 = k0 * step + off - total
                while s0 < L:
                    if s0 >= 0:
                        c = (a[0] + dx * s0, a[1] + dy * s0)
                        q = (c[0] + nx * side * (wd / 2 + 0.7), c[1] + ny * side * (wd / 2 + 0.7))
                        if (in_area(q) and not in_park(q) and not on_road(q, 0.3) and not in_bld(q)
                                and not any(seg_dist(q, u, v) < 4 for u, v in cross_segs if abs(q[0] - u[0]) < 60 and abs(q[1] - u[1]) < 60)
                                and not near(q, tree_pts, 1.4) and not near(q, osm_lamps, 10) and not near(q, placed, 12)):
                            placed.append(q)
                            street_lamps.append(f"{q[0]:.1f},{q[1]:.1f},{-nx * side:.2f},{-ny * side:.2f},{h},{arm}")
                    s0 += step
            total += L
    print('street lamps', len(street_lamps))

    out = {
        'v': 1,
        'q': Q,
        'area': AREA,
        'walk': WALK,
        'b': ';'.join(blds),
        'r': ';'.join(road_out),
        'j': ';'.join(f"{p[0]:.1f},{p[1]:.1f},{r:.1f}" for p, r in junc_out),
        'f': ';'.join(paths),
        'x': ';'.join(crossings),
        't': ';'.join(trees),
        'g': ';'.join(green),
        'w': ';'.join(water),
        'l': ';'.join(lamps),
        's': ';'.join(street_lamps),
    }
    # 空橋：「寬:線:柱子:屋頂的撐桿」。柱子 16 公尺一根（轉角也一根），馬路上、房子裡不放；撐桿在橋面兩邊、有屋頂的地方 6 公尺一根
    sky_out = []
    for wd, pts in sky:
        pil, posts = [], []
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            if L < 0.1:
                continue
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            n = (-d[1], d[0])
            for k in range(int(L // 16) + 1):
                q = (a[0] + d[0] * k * 16, a[1] + d[1] * k * 16)
                if in_area(q) and not in_park(q) and not on_road(q, 0.8) and not in_bld(q) and all(math.dist(q, o) > 8 for o in pil):
                    pil.append(q)
            for k in range(int(L // 6)):
                for side in (-1, 1):
                    q = (a[0] + d[0] * (k * 6 + 3) + n[0] * side * (wd / 2 - 0.1), a[1] + d[1] * (k * 6 + 3) + n[1] * side * (wd / 2 - 0.1))
                    if any(in_ring(q, r) for r in sky_roofs):
                        posts.append(q)
        sky_out.append(f"{wd:.1f}:{enc(pts)}:{enc(pil) if pil else ''}:{enc(posts) if posts else ''}")
    out['k'] = ';'.join(sky_out)
    print('skywalks', len(sky_out), 'roofs', len(sky_roofs))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(OUT, os.path.getsize(OUT))


if __name__ == '__main__':
    main()
